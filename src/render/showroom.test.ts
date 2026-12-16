import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { ClubType } from "../physics/Ballistics";
import { createShowroom } from "./showroom";

// The backdrop GLB is decoration fetched by URL, which node cannot resolve: it would only warn.
vi.mock("./decor", () => ({ loadDecor: () => Promise.resolve(null) }));

describe("showroom dispose", () => {
  // The clubhouse builds a showroom on every visit and disposes it on the way out. A light's shadow
  // map is GPU memory that `scene.clear()` leaves behind, and leaving it cost two textures a visit.
  it("frees the shadow map of every light that casts one", () => {
    const showroom = createShowroom(ClubType.Iron);
    const casters: (THREE.DirectionalLight | THREE.SpotLight | THREE.PointLight)[] = [];
    showroom.scene.traverse((o) => {
      const lit = o instanceof THREE.DirectionalLight || o instanceof THREE.SpotLight || o instanceof THREE.PointLight;
      if (lit && o.castShadow) casters.push(o);
    });
    // The key light casts the cart's shadow onto the podium: with no caster this would pass empty.
    expect(casters.length).toBeGreaterThan(0);

    let freed = 0;
    for (const light of casters) {
      // What WebGLShadowMap gives a caster on its first shadowed render: a render target with a
      // depth texture. The renderer frees both when the target is disposed
      // (WebGLTextures.deallocateRenderTarget), so the target's dispose event is the whole contract.
      const map = new THREE.WebGLRenderTarget(4, 4);
      map.depthTexture = new THREE.DepthTexture(4, 4);
      map.addEventListener("dispose", () => freed++);
      light.shadow.map = map;
    }

    showroom.dispose();
    expect(freed).toBe(casters.length);
  });
});
