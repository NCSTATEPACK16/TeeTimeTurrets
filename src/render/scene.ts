import * as THREE from "three";
import { BallSwarm } from "../entities/BallSwarm";
import { AimArc } from "../entities/AimArc";
import { LeadMarks } from "../entities/LeadMarks";
import type { LeadView } from "./leadView";
import { EffectsLayer } from "./effects";
import { MotionTrails } from "./trails";
import { BattleAmbience } from "./battleAmbience";
import { createAmbientLife } from "./ambientLife";
import { createSprinklers } from "./sprinklers";
import { SandDrift } from "./sandDrift";
import { createGopherRender } from "./gophers";
import type { GopherRender, GopherView } from "./gophers";
import { createRunCritterRender } from "./runCritters";
import type { RunCritterRender } from "./runCritters";
import { createRunCoverRender } from "./runCover";
import type { RunCoverRender } from "./runCover";
import { CRITTER_CAPACITY, LOB_CAPACITY } from "../sim/run/critters";
import type { RunDirector } from "../sim/run/runDirector";
import type { Sprinklers } from "./sprinklers";
import type { AmbientLife } from "./ambientLife";
import { Knockables } from "./knockables";
import { fxRandom } from "./fxRandom";
import { BASE_FOV_DEG, CameraTrauma, fovForSpeed } from "./cameraTrauma";
import { GolfClub, WHEEL_RADIUS, placeCart, wheelSteer } from "../entities/GolfClub";
import { teamOf } from "../sim/matchConfig";
import { TEAM_CANOPY, teamColors } from "./teamColors";
import { botLoadout, slotColorsFor } from "../sim/loadout";
import { createClubhouseKit, type ClubhouseKit } from "./clubhouse";
import { createTeeSigns, type TeeSigns } from "./teeSigns";
import { createPickupView, type PickupView } from "./pickups";
import { createCaptureFlagView, type CaptureFlagView } from "./captureFlags";
import { createMortarRings, type MortarRings } from "./mortarRings";
import { ShieldPlates } from "./shieldPlates";
import type { PickupSite } from "../sim/pickupSites";
import type { Vec2 as GroundVec2 } from "../sim/mapGeometry";
import { CLUB_STATS, ClubType } from "../physics/Ballistics";
import type { Surfaces } from "../sim/surfaces";
import type { CartTransform, Vec3 } from "../sim/world";
import type { CourseTerrain } from "../sim/courseTerrain";
import { PARKLAND_SKY, Sky } from "./sky";
import { createHorizon, type Horizon } from "./horizon";
import type { CartPath } from "../sim/cartPaths";
import { createSunShadows, type SunShadows } from "./shadows";
import { createPostChain, type PostChain } from "./post";
import { QUALITY_PRESETS, type QualityPreset } from "./quality";
import { CHASE_POSITION_LERP, CHASE_TARGET_LERP, chasePose, chaseSmoothing, fitChaseToGround } from "./chaseCamera";
import { CartSuspension } from "./cartSuspension";
import { createZoneStakes, type ZoneStakes } from "./zoneStakes";
import { courseDressingFor } from "./courseDressing";
import type { Treeline } from "./treeline";
import type { SouthBoundary } from "../sim/courseBarrier";
import type { CourseGround } from "./courseGround";
import { createWaterSurface, type WaterSurface } from "./water";
import { clearTreeSightLine, setTreeSightLine, setTreeWindTime } from "./Trees";
import { placeCattails } from "./cattailPlacement";
import { createCattails, type Cattails } from "./cattails";
import { createGrassCarpet, type GrassCarpet } from "./grassCarpet";
import { createCourseTuftQuery } from "./grassCells";

/** Linear sun intensity under ACES; the sky's environment adds the rest. */
const SUN_INTENSITY = 3.1;
/** FogExp2 density times the course's diagonal: the far holes are haze, the near ones are clear. */
const FOG_DENSITY_X_FIELD = 0.75;

/**
 * The renderer has no per-bot club, charge or loaded-round state to draw from -- `Sim` doesn't
 * publish one per bot today -- so every bot cart draws a fixed default club, never charged, never
 * showing a loaded round, regardless of what that bot is actually doing. That is a known gap, not
 * a guess dressed up as one: a bot mid-charge or holding a different club looks identical to one
 * standing idle. It is the putter because that is the club every bot is built holding.
 */
const BOT_DEFAULT_CLUB = ClubType.Putter;

/** Wheels: a jump farther than this in one frame is a respawn, not driving, m. */
const WHEEL_TELEPORT_M = 4;
/** Below this speed the front wheels point straight, m/s (`wheelSteer`). */
const WHEEL_CRAWL_MPS = 0.5;
/** How fast the drawn steer follows the turn, as a per-60 Hz-frame lerp (`chaseSmoothing`). */
const WHEEL_STEER_LERP = 0.25;

/** The course a match is fought on, as the renderer needs it. */
export interface ArenaSource {
  readonly course: CourseTerrain;
  readonly surfaces: Surfaces;
  /**
   * The course's southern boundary, when it has one. Optional so a generated arena course -- which
   * has bounds but no road -- simply gets no treeline rather than one drawn against a line it does
   * not have.
   */
  readonly southBoundary?: SouthBoundary;
  /**
   * The course seed, so the treeline is placed deterministically the way `Trees.ts`'s wood is --
   * what makes a scene-gate screenshot of the horizon mean anything. `CourseTerrain` does not carry
   * its own seed, so it is passed beside it.
   */
  readonly seed?: number;
  /**
   * Where the clubhouse stands, when the course has one: the clubhouse complex is built around it
   * (`render/clubhouse.ts`). Absent on a generated or single-hole course.
   */
  readonly clubhouse?: GroundVec2;
  /** Pickup sites (`sim/pickupSites.ts`), computed once per course. None drawn when absent. */
  readonly pickupSites?: readonly PickupSite[];
  /** The arena zone's edge (`sim/arenaZone.ts`), staked and roped. None drawn when absent. */
  readonly zone?: readonly GroundVec2[];
  /** Capture flags A-C (`sim/arena.ts` `captureSites`), the sim's own list. None drawn when absent. */
  readonly captureSites?: readonly GroundVec2[];
  /**
   * Target Range: the sim's burrows (`Sim.gophers.burrows`). Present, the gophers are drawn and the
   * capture flags are not (the range fights over none); `captureSites` still places the birds and
   * the sprinklers, which are the course's.
   */
  readonly burrows?: readonly { readonly x: number; readonly y: number; readonly z: number }[];
  /** The nine-hole run (`Sim.run`): its cover and routes. Present, the capture flags are not drawn. */
  readonly run?: Pick<RunDirector, "cover" | "routes">;
  /**
   * The cart paths (`sim/cartPaths.ts`), the polylines the sim painted into its grids. None drawn
   * when absent. `surfaces` should then be `withCartPaths`, so the woods and tufts keep off them.
   */
  readonly cartPaths?: readonly CartPath[];
}

/**
 * Everything the renderer needs for one frame. Passed as one object the caller reuses rather
 * than as a growing positional argument list -- and reused rather than rebuilt, because
 * GameLoop's frame callback is covered by the AGENTS.md no-allocation rule.
 */
export interface FrameView {
  cart: CartTransform;
  /** The cannon's pressure gauge, 0..1: the needle on its back. */
  charge01: number;
  /**
   * How far through the reload the cart is: 0 on the frame the shot went off, 1 when it can
   * fire again. It drives the cannon's kick and its gatling's turn, and it is derived, not stored,
   * so a frame cannot get out of step with the sim.
   */
  reload01: number;
  /** The flush window is open: the needle sits in the green rather than running on into the red. */
  flushReady?: boolean;
  club: ClubType;
  /** True while the cart has ammo: balls heaped in the cannon's hopper. Loaded does not mean
   * fireable -- `Cart.canFire` also gates on the reload timer. */
  turretLoaded: boolean;
  /** Interpolated pooled-ball transforms, laid out exactly as Sim publishes them. */
  poolTransforms: Float32Array;
  /** One entry per bot cart, laid out exactly as `cart` is. */
  botCarts: CartTransform[];
  /**
   * Seconds since the match opened, for cosmetic cycles that are not simulated. Accumulated from
   * the fixed step rather than read off a wall clock, so a scene-gate render is reproducible.
   */
  elapsedSeconds: number;
  /** Wall-clock seconds since the last drawn frame, for the camera's frame-rate-independent
   *  smoothing. Zero holds the camera still. */
  frameSeconds: number;
  /** The player's aim arc from `Sim.previewTrajectory`: the first `aimArcCount` points. */
  aimArc: Vec3[];
  aimArcCount: number;
  /** The aim help's lead ring and path dots (`leadView.ts`). Absent: none. */
  lead?: LeadView;
  /** The player's cart is out of the world awaiting respawn, so it is not drawn. */
  playerDead: boolean;
  /** Per bot, as `botCarts`: out of the world awaiting respawn. */
  botDead: boolean[];
  /** Per bot, as `reload01` is the player's: its cannon kicks when it fires. Absent: all idle. */
  botReload01?: number[];
  /** Per bot, as `turretLoaded`. Absent: none. */
  botLoaded?: boolean[];
  /** The player's forward speed as a fraction of top speed, for the FOV kick. */
  speed01: number;
  /** Per pickup site, in `ArenaSource.pickupSites` order: charged right now. Absent: all charged. */
  pickupCharged?: boolean[];
  /** Shield plates per cart: the player's, then each bot's. Absent: none. */
  shields?: number[];
  /** Each capture flag's owner (`CaptureField.owner`), in `captureSites` order. Absent: all neutral. */
  flagOwners?: ArrayLike<number>;
  /** Target Range: the sim's gopher field, read in place. Absent in a battle. */
  gophers?: GopherView;
  /** The nine-hole run, read in place, and how far this frame is between its last two ticks. */
  run?: Pick<RunDirector, "field" | "boss" | "hole" | "cupOpen">;
  alpha?: number;
}

/** What `flagOwners` reads as when a frame leaves it out: every flag neutral. */
const NO_OWNERS: ArrayLike<number> = [];

/** Pure consumer of sim state: builds the scene once, then reads interpolated transforms every frame. */
export class RenderScene {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly cart: GolfClub;
  private readonly botCarts: GolfClub[] = [];
  /** Render-only body tilt and bounce (#51): the player's, then one per bot. */
  private readonly suspensions: CartSuspension[] = [];
  /**
   * Each cart's last drawn position and heading, its wheel spin and its smoothed steer, for
   * `turnWheels`. Index 0 is the player, bot i is i + 1. `wheelsKnown` is 0 until a first frame
   * has been seen, and again after a death or a teleport.
   */
  private readonly wheelPrev: Float64Array;
  private readonly wheelSpin: Float64Array;
  private readonly wheelSteer: Float64Array;
  private readonly wheelsKnown: Uint8Array;
  private readonly pooledBalls: BallSwarm;
  private readonly aimArc: AimArc;
  private readonly leadMarks: LeadMarks;
  /** Puffs, sparks, death bursts and splashes; triggered by `MatchScreen` from `Sim.events`. */
  readonly effects: EffectsLayer;
  /** Roost, tracers and landing puffs, read off motion between frames. */
  private readonly trails: MotionTrails;
  /** The distant war: barrages past the fight and flares over the clubhouse. */
  readonly battle: BattleAmbience;
  /** Birds over the arena and pollen near the camera (Stage 3.5b). */
  private readonly life: AmbientLife;
  /** Sprinklers watering the capture greens (Stage 3.5b). */
  private readonly sprinklers: Sprinklers;
  /** Target Range's gophers; null in a battle. */
  private readonly gopherRender: GopherRender | null;
  /** The nine-hole run's gophers and boss, and what stands on its holes; null in every other mode. */
  private readonly runCritters: RunCritterRender | null;
  private readonly runCover: RunCoverRender | null;
  /** Set to cut the chase camera to the cart on the next frame instead of sweeping there. */
  private cutCamera = false;
  /** Wind-blown sand off the bunkers near the camera (Stage 3.5b). */
  private readonly sandDrift: SandDrift;
  /** Tee furniture carts bowl over. Render-only: no collider, the sim never sees it. */
  private readonly knockables: Knockables;
  /** Called at a prop as it is knocked over, for the clatter. */
  onPropKnock: ((x: number, z: number) => void) | null = null;
  /** Camera shake; `MatchScreen` adds trauma from `Sim.events`. */
  readonly trauma = new CameraTrauma();
  /** Where the smoothed chase eye is, before shake: the shake is drawn on top, never fed back. */
  private readonly chaseEye = new THREE.Vector3();
  private readonly shakeScratch = { x: 0, y: 0, roll: 0 };
  /** Borrowed from `courseDressingFor`: shared by every match on this course, never disposed here. */
  private readonly courseGround: CourseGround;
  /** The band of trees beyond the road, on a course that has one. Borrowed, like the ground. */
  private readonly treeline: Treeline | null;
  private readonly clubhouseKit: ClubhouseKit | null;
  private readonly teeSigns: TeeSigns;
  private readonly pickups: PickupView | null;
  private readonly captureFlags: CaptureFlagView | null;
  /** The mortar telegraph (H20); `MatchScreen` shows one per `mortarCalled` event. */
  readonly mortarRings: MortarRings;
  private readonly zoneStakes: ZoneStakes | null;
  private readonly shieldPlates: ShieldPlates;
  private readonly takenScratch = new THREE.Vector3();
  /** Ground height under the chase camera, so the eye never dips into a hillside. */
  private readonly groundHeightAt: (x: number, z: number) => number;
  private readonly cameraTarget = new THREE.Vector3();
  private readonly chaseEyeScratch = new THREE.Vector3();
  private readonly chaseLookScratch = new THREE.Vector3();
  private readonly projectScratch = new THREE.Vector3();
  private readonly sizeScratch = new THREE.Vector2();
  private readonly resizeListener: () => void;
  private readonly sky: Sky;
  /** Hill cards past the course bounds, so the fog meets a skyline (Stage 5a). */
  private readonly horizon: Horizon;
  private readonly shadows: SunShadows;
  private readonly water: WaterSurface;
  private readonly cattails: Cattails;
  /** Tufts in the rough round the camera; null where the preset draws none. */
  private readonly grass: GrassCarpet | null;
  private readonly post: PostChain | null;

  /**
   * `renderer` is passed in rather than created here. One WebGL context is shared by every screen
   * -- title backdrop, round, clubhouse turntable -- because a context per screen would be both
   * a hard browser limit and a guaranteed leak across transitions. `ScreenManager` owns its
   * lifetime; this class only borrows it, and `dispose()` below deliberately does not free it.
   */
  /** The player's cart in the player's equipped paint and skin (Stage 8). */
  setPlayerLook(colors: Readonly<Record<string, number>>): void {
    this.cart.setSlotColors(colors);
  }

  constructor(
    renderer: THREE.WebGLRenderer,
    arena: ArenaSource,
    botCount: number,
    quality: QualityPreset = QUALITY_PRESETS.med,
  ) {
    // The draw distance the fog and far plane are cut to: the diagonal of the course's bounds, so
    // the far plane still reaches the horizon from any tee.
    const fieldSize = Math.hypot(
      arena.course.bounds.maxX - arena.course.bounds.minX,
      arena.course.bounds.maxZ - arena.course.bounds.minZ,
    );
    this.renderer = renderer;

    this.scene = new THREE.Scene();
    // The course opens and closes in parkland, and the clubhouse sits in it: that is its sky. The
    // dome lights the scene through its baked environment, and the fog is its horizon colour.
    this.sky = new Sky(PARKLAND_SKY, renderer);
    this.sky.install(this.scene, FOG_DENSITY_X_FIELD / fieldSize);
    this.horizon = createHorizon(arena.course.bounds, (x, z) => arena.course.heightAt(x, z), arena.seed ?? 0);
    this.scene.add(this.horizon.mesh);

    this.camera = new THREE.PerspectiveCamera(
      BASE_FOV_DEG,
      window.innerWidth / window.innerHeight,
      0.1,
      fieldSize * 2.5,
    );

    const sun = new THREE.DirectionalLight(this.sky.sunColour, SUN_INTENSITY);
    sun.position.copy(this.sky.sunDir).multiplyScalar(100);
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.shadows = createSunShadows(this.scene, this.camera, sun, this.sky.sunDir, quality);

    const dressing = courseDressingFor(arena);
    this.courseGround = dressing.ground;
    this.scene.add(this.courseGround.group);
    this.treeline = dressing.treeline;
    for (const mesh of this.treeline?.meshes ?? []) this.scene.add(mesh);
    for (const mesh of dressing.woods.meshes) this.scene.add(mesh);
    if (dressing.cartPaths) this.scene.add(dressing.cartPaths.mesh);
    // The woods are the course's and outlive this match, so the cap is set per match: a preset
    // changed between matches takes effect at the next PLAY.
    dressing.woods.setCap(quality.treeCap);
    dressing.applyGroundDetail(quality.groundDetail);
    this.groundHeightAt = (x, z) => arena.course.heightAt(x, z);

    // Stage 7: the clubhouse complex, a sign on every tee, and the pickups.
    const heightAt = this.groundHeightAt;
    this.clubhouseKit = arena.clubhouse ? createClubhouseKit(arena.clubhouse, heightAt) : null;
    if (this.clubhouseKit) this.scene.add(this.clubhouseKit.group);
    this.teeSigns = createTeeSigns(arena.course.holes, heightAt);
    for (const object of this.teeSigns.objects) this.scene.add(object);
    this.pickups = arena.pickupSites ? createPickupView(arena.pickupSites, heightAt) : null;
    if (this.pickups) for (const object of this.pickups.objects) this.scene.add(object);
    // Stage 3.5c: capture flags A-C, on the greens the sim fights over.
    this.captureFlags =
      arena.captureSites && arena.captureSites.length > 0 && !arena.burrows && !arena.run
        ? createCaptureFlagView(arena.captureSites, heightAt)
        : null;
    // Target Range's gophers and their mounds.
    this.gopherRender = arena.burrows && arena.burrows.length > 0 ? createGopherRender(arena.burrows) : null;
    if (this.gopherRender) this.scene.add(this.gopherRender.group);
    this.runCritters = arena.run ? createRunCritterRender(CRITTER_CAPACITY, LOB_CAPACITY) : null;
    this.runCover = arena.run ? createRunCoverRender(arena.run.cover, arena.run.routes, heightAt) : null;
    if (this.runCritters) {
      this.scene.add(this.runCritters.group);
      this.runCritters.onLand = (x, y, z) => this.effects.knock(x, y, z);
    }
    if (this.runCover) this.scene.add(this.runCover.group);
    if (this.captureFlags) for (const object of this.captureFlags.objects) this.scene.add(object);
    this.mortarRings = createMortarRings();
    for (const object of this.mortarRings.objects) this.scene.add(object);
    // Stage 4: the arena zone's edge, staked and roped.
    this.zoneStakes = arena.zone ? createZoneStakes(arena.zone, heightAt) : null;
    if (this.zoneStakes) for (const object of this.zoneStakes.objects) this.scene.add(object);

    this.cart = new GolfClub();
    const own = teamColors(teamOf(0));
    this.cart.setTeamColors(own.canopy, own.shirt);
    this.scene.add(this.cart);

    // A bot is physically a cart, so it is visually one too -- the same procedural model, no
    // cheaper stand-in. Bot i is cart index i + 1, so `teamOf(i + 1)` is its side.
    for (let i = 0; i < botCount; i++) {
      const bot = new GolfClub();
      const colours = teamColors(teamOf(i + 1));
      bot.setTeamColors(colours.canopy, colours.shirt);
      this.botCarts.push(bot);
      this.scene.add(bot);
    }

    // Stage 8: every rig wears a loadout. The player's comes from the profile (`setCartLook`, from
    // `MatchScreen`); each bot's is picked from its index and the course seed, so it keeps its look
    // through a rematch. Paint and skin only: the canopy and shirt above stay the team's.
    for (let i = 0; i < botCount; i++) this.botCarts[i]!.setSlotColors(slotColorsFor(botLoadout(i + 1, arena.seed ?? 0)));

    this.wheelPrev = new Float64Array(3 * (botCount + 1));
    this.wheelSpin = new Float64Array(botCount + 1);
    this.wheelSteer = new Float64Array(botCount + 1);
    this.wheelsKnown = new Uint8Array(botCount + 1);

    // Yaw first, then the suspension's pitch about the body's own x and roll about its own z.
    for (const model of [this.cart, ...this.botCarts]) {
      model.rotation.order = "YXZ";
      this.suspensions.push(new CartSuspension());
    }

    this.shieldPlates = new ShieldPlates(botCount + 1);
    this.scene.add(this.shieldPlates.mesh);

    this.pooledBalls = new BallSwarm();
    this.scene.add(this.pooledBalls);

    this.aimArc = new AimArc();
    this.scene.add(this.aimArc);
    this.leadMarks = new LeadMarks();
    this.scene.add(this.leadMarks);

    this.effects = new EffectsLayer(fxRandom(arena.seed ?? 0, 1), heightAt, [
      TEAM_CANOPY[0],
      TEAM_CANOPY[1],
      0xffffff,
      0xffd23a,
      0x6fd15a,
    ]);
    this.scene.add(this.effects.group);
    // Stage 3.5b: the ponds as a surface, rung by every splash.
    this.water = createWaterSurface(arena.course.holes, heightAt, quality);
    if (this.water.mesh) this.scene.add(this.water.mesh);
    this.effects.onSplash = (x, z) => this.water.ripple(x, z);
    // Cattails along the banks, placed from the water's own shoreline.
    this.cattails = createCattails(
      placeCattails(this.water.shore, arena.seed ?? 0, heightAt),
      heightAt,
    );
    if (this.cattails.mesh) this.scene.add(this.cattails.mesh);
    // Grass tufts in the rough near the camera, per match: the pool is sized by the preset.
    this.grass =
      quality.grassDensity > 0 && quality.grassCap > 0
        ? createGrassCarpet(
            createCourseTuftQuery(
              arena.course,
              arena.surfaces,
              dressing.woodsDensity,
              arena.seed ?? 0,
              arena.clubhouse,
            ),
            quality.grassDensity,
            quality.grassCap,
          )
        : null;
    if (this.grass) this.scene.add(this.grass.mesh);
    this.trails = new MotionTrails(botCount + 1, this.effects, arena.surfaces, heightAt);
    this.knockables = new Knockables(arena.course.holes, heightAt, botCount + 1, (x, y, z) => {
      this.effects.knock(x, y, z);
      this.onPropKnock?.(x, z);
    });
    this.scene.add(this.knockables.group);
    this.battle = new BattleAmbience(this.effects, heightAt, fxRandom(arena.seed ?? 0, 2), arena.clubhouse ?? null);
    // Flocks circle the flags and the clubhouse: the places a player looks up from.
    const lifeAnchors = [...(arena.captureSites ?? []), ...(arena.clubhouse ? [arena.clubhouse] : [])];
    this.life = createAmbientLife({
      anchors: lifeAnchors.length > 0 ? lifeAnchors : [{ x: 0, z: 0 }],
      heightAt,
      seed: arena.seed ?? 0,
      amount: quality.ambientLife,
    });
    this.scene.add(this.life.group);
    this.effects.onBlast = (x, z) => void this.life.startle(x, z);
    this.sprinklers = createSprinklers({
      greens: arena.captureSites ?? [],
      heightAt,
      seed: arena.seed ?? 0,
      amount: quality.ambientLife,
    });
    this.scene.add(this.sprinklers.group);
    this.sandDrift = new SandDrift({
      surfaceAt: (x, z) => arena.surfaces.surfaceAt(x, z),
      heightAt,
      random: fxRandom(arena.seed ?? 0, 44),
      amount: quality.ambientLife,
    });

    // Everything solid casts onto the ground; the ground and the buildings receive.
    const cast = (root: THREE.Object3D, receive: boolean): void =>
      root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true;
          o.receiveShadow = receive;
        }
      });
    cast(this.cart, false);
    for (const bot of this.botCarts) cast(bot, false);
    if (this.clubhouseKit) cast(this.clubhouseKit.group, true);
    for (const object of this.teeSigns.objects) cast(object, false);
    for (const object of this.zoneStakes?.objects ?? []) cast(object, false);
    for (const mesh of dressing.woods.meshes) mesh.castShadow = true;
    // High's cascades patch every lit material before the first frame compiles any of them, and
    // every ground tile built later.
    this.shadows.setupMaterials(this.scene);
    this.courseGround.decorateMaterial = (material) => this.shadows.patchMaterial(material);
    this.post = createPostChain(renderer, this.scene, this.camera, quality);

    this.cameraTarget.set(0, 0, 0);
    this.onResize();
    // Kept as a field so `dispose` can detach it. An anonymous listener here would outlive every
    // round the player ever plays, holding this whole scene alive with it.
    this.resizeListener = (): void => this.onResize();
    window.addEventListener("resize", this.resizeListener);
  }

  /** Each pillar to its site's state, bursting where an item was just taken. */
  private syncPickups(view: FrameView): void {
    const charged = view.pickupCharged;
    if (!this.pickups || !charged) return;
    for (let i = 0; i < charged.length; i++) {
      if (this.pickups.setReady(i, charged[i]!)) {
        const at = this.pickups.itemPosition(i, this.takenScratch);
        this.effects.pickupTaken(at.x, at.y, at.z);
      }
    }
  }

  draw(view: FrameView): void {
    this.syncPickups(view);
    this.pickups?.update(view.elapsedSeconds);
    this.captureFlags?.update(view.flagOwners ?? NO_OWNERS, view.elapsedSeconds);
    this.mortarRings.update(view.elapsedSeconds);
    this.poseCart(this.cart, view.cart, view.club, view.charge01, view.reload01, view.turretLoaded, view.flushReady === true);
    this.suspend(0, this.cart, view.cart, view.playerDead, view.frameSeconds);
    this.turnWheels(0, this.cart, view.cart, view.playerDead, view.frameSeconds);
    // A dead cart has burst (`EffectsLayer.death`) and is out of the world until it respawns.
    this.cart.visible = !view.playerDead;
    for (let i = 0; i < this.botCarts.length; i++) {
      const transform = view.botCarts[i];
      if (transform === undefined) continue;
      this.botCarts[i]!.visible = !view.botDead[i];
      // A bot never fills the gauge (it fires the putter's stream), so only its reload moves its
      // cannon. Without one published, 1 is idle: a guessed kick would be a bot that looks like it
      // is shooting when it is not.
      const reload = view.botReload01?.[i] ?? 1;
      this.poseCart(this.botCarts[i]!, transform, BOT_DEFAULT_CLUB, 0, reload, view.botLoaded?.[i] === true, false);
      this.suspend(i + 1, this.botCarts[i]!, transform, view.botDead[i] === true, view.frameSeconds);
      this.turnWheels(i + 1, this.botCarts[i]!, transform, view.botDead[i] === true, view.frameSeconds);
    }
    const shields = view.shields;
    this.shieldPlates.place(0, view.cart, shields?.[0] ?? 0, view.playerDead, view.elapsedSeconds);
    for (let i = 0; i < view.botCarts.length; i++) {
      this.shieldPlates.place(i + 1, view.botCarts[i]!, shields?.[i + 1] ?? 0, view.botDead[i] === true, view.elapsedSeconds);
    }
    this.shieldPlates.commit();
    this.pooledBalls.setFromTransforms(view.poolTransforms);
    this.aimArc.setPoints(view.aimArc, view.aimArcCount, CLUB_STATS[view.club].splashM);
    this.leadMarks.set(view.lead, view.elapsedSeconds);
    this.trails.cart(0, view.cart, view.playerDead, view.frameSeconds);
    this.knockables.cart(0, view.cart, view.playerDead, view.frameSeconds);
    for (let i = 0; i < view.botCarts.length; i++) {
      const dead = view.botDead[i] === true;
      this.trails.cart(i + 1, view.botCarts[i]!, dead, view.frameSeconds);
      this.knockables.cart(i + 1, view.botCarts[i]!, dead, view.frameSeconds);
    }
    this.knockables.update(view.frameSeconds);
    this.trails.balls(view.poolTransforms, view.frameSeconds);
    this.effects.update(view.frameSeconds);
    this.water.update(view.frameSeconds);
    setTreeWindTime(view.elapsedSeconds);

    this.frameChase(view);
    // After the camera has moved, so the trees cleared are the ones in front of this frame's view.
    if (view.playerDead) clearTreeSightLine();
    else setTreeSightLine(this.camera.position.x, this.camera.position.z, view.cart.position.x, view.cart.position.z);
    this.battle.update(view.frameSeconds, this.camera.position.x, this.camera.position.z, view.cart.turretYaw);

    // After `frameChase`, so the tiles refine toward where the camera now is rather than where it
    // was last frame. `update` is internally budgeted to BUILD_BUDGET_MS, so this cannot blow the
    // frame however far the cart has driven.
    this.courseGround.update(this.camera.position.x, this.camera.position.z);
    this.grass?.update(this.camera.position.x, this.camera.position.z);

    this.sky.update(view.elapsedSeconds);
    this.life.update(view.elapsedSeconds, this.camera.position, this.renderer.domElement.height);
    this.sprinklers.update(view.elapsedSeconds, this.renderer.domElement.height);
    if (this.gopherRender && view.gophers) {
      this.gopherRender.update(view.gophers, this.camera.position.x, this.camera.position.z, view.elapsedSeconds, view.frameSeconds);
    }
    if (view.run) {
      this.runCritters?.update(view.run.field, view.run.boss, this.groundHeightAt, view.elapsedSeconds, view.alpha ?? 1);
      this.runCover?.update(view.run.hole, view.run.cupOpen, view.elapsedSeconds);
    }
    this.sandDrift.update(view.frameSeconds, this.camera.position.x, this.camera.position.z, this.effects);
    this.shadows.update(this.cameraTarget);
    if (this.post) this.post.render();
    else this.renderer.render(this.scene, this.camera);
  }

  /**
   * Frees everything this scene allocated. See the AGENTS.md resource-cleanup rule.
   *
   * The renderer is pointedly NOT disposed: it belongs to `ScreenManager` and outlives this
   * scene, so freeing it here would take the WebGL context down with the first round that ended.
   */
  dispose(): void {
    window.removeEventListener("resize", this.resizeListener);
    // The sight line is shared by every tree material; the title's woods draw whole.
    clearTreeSightLine();
    this.cart.dispose();
    for (const bot of this.botCarts) bot.dispose();
    this.pooledBalls.dispose();
    this.aimArc.dispose();
    this.leadMarks.dispose();
    this.effects.onSplash = null;
    this.effects.onBlast = null;
    this.effects.dispose();
    this.water.dispose();
    this.cattails.dispose();
    this.grass?.dispose();
    this.knockables.dispose();
    this.clubhouseKit?.dispose();
    this.teeSigns.dispose();
    this.pickups?.dispose();
    this.captureFlags?.dispose();
    this.mortarRings.dispose();
    this.life.dispose();
    this.sprinklers.dispose();
    this.gopherRender?.dispose();
    this.runCritters?.dispose();
    this.runCover?.dispose();
    this.zoneStakes?.dispose();
    this.shieldPlates.dispose();
    this.courseGround.decorateMaterial = null;
    this.shadows.dispose();
    this.post?.dispose();
    this.sky.dispose();
    this.horizon.dispose();
    // The ground, woods and treeline are the course's, not this match's: taken out of the scene and kept.
    // `scene.clear()` below only detaches, so they come out intact for the next match to add.
    this.scene.clear();
  }

  /**
   * World point -> canvas pixels, per docs/ARCHITECTURE.md section 2c. Returns false when the
   * point is behind the camera (stops a nameplate being drawn mirrored in front of a viewer
   * looking the other way) or outside the horizontal/vertical frustum (stops a plate for a cart
   * off to the side or above/below frame from being placed at an off-viewport pixel coordinate
   * instead of hidden -- at four carts on screen at once, most of them are off to a side more
   * often than dead ahead).
   *
   * Lives here rather than in `src/ui/**` because the camera does, and `src/ui/**` must not
   * import three. Writes into `out`: this runs once per cart per frame.
   */
  projectToScreen(x: number, y: number, z: number, out: { x: number; y: number }): boolean {
    this.projectScratch.set(x, y, z).project(this.camera);
    if (this.projectScratch.z > 1) return false;
    if (Math.abs(this.projectScratch.x) > 1 || Math.abs(this.projectScratch.y) > 1) return false;
    const size = this.renderer.getSize(this.sizeScratch);
    out.x = (this.projectScratch.x * 0.5 + 0.5) * size.x;
    out.y = (1 - (this.projectScratch.y * 0.5 + 0.5)) * size.y;
    return true;
  }

  /** Chassis placement lives in `GolfClub.placeCart`; what is left here is the per-frame state. */
  private poseCart(
    model: GolfClub,
    c: CartTransform,
    club: ClubType,
    charge01: number,
    reload01: number,
    loaded: boolean,
    flushReady: boolean,
  ): void {
    placeCart(model, c.position, c.heading, c.turretYaw);
    model.setClub(club);
    model.setCannon(charge01, reload01, flushReady);
    model.setBallLoaded(loaded);
  }

  /**
   * The body's tilt and bounce on top of `placeCart`'s placement. A dead cart is not drawn, and its
   * spring is reset so it lands on its respawn pad settled rather than springing from its wreck.
   */
  private suspend(index: number, model: GolfClub, c: CartTransform, dead: boolean, frameSeconds: number): void {
    const suspension = this.suspensions[index]!;
    if (dead) {
      suspension.reset();
      return;
    }
    suspension.update(model.position.x, model.position.y, model.position.z, c.heading, this.groundHeightAt, frameSeconds);
    model.position.y += suspension.heave;
    model.rotation.x = suspension.pitch;
    model.rotation.z = suspension.roll;
  }

  /**
   * Spins the wheels by the distance the cart moved along its heading since the last frame, and
   * steers the fronts from its turn (`wheelSteer`). Render only: the sim publishes no steer input.
   */
  private turnWheels(index: number, model: GolfClub, c: CartTransform, dead: boolean, frameSeconds: number): void {
    const k = 3 * index;
    const prev = this.wheelPrev;
    const known = this.wheelsKnown[index] === 1;
    const dx = c.position.x - prev[k]!;
    const dz = c.position.z - prev[k + 1]!;
    prev[k] = c.position.x;
    prev[k + 1] = c.position.z;
    let turn = c.heading - prev[k + 2]!;
    prev[k + 2] = c.heading;
    if (dead || !known || frameSeconds <= 0 || dx * dx + dz * dz > WHEEL_TELEPORT_M * WHEEL_TELEPORT_M) {
      // Dead, first seen, a paused frame, or a respawn's jump: nothing to roll.
      this.wheelsKnown[index] = dead ? 0 : 1;
      return;
    }
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    // Sim heading h faces (cos h, sin h) on x and z.
    const along = dx * Math.cos(c.heading) + dz * Math.sin(c.heading);
    const spin = (this.wheelSpin[index]! + along / WHEEL_RADIUS) % (2 * Math.PI);
    this.wheelSpin[index] = spin;
    const target = wheelSteer(along, turn, WHEEL_CRAWL_MPS * frameSeconds);
    const steer = this.wheelSteer[index]! + (target - this.wheelSteer[index]!) * chaseSmoothing(WHEEL_STEER_LERP, frameSeconds);
    this.wheelSteer[index] = steer;
    model.setWheels(spin, steer);
  }

  /** The cart was moved across the course: the next frame starts behind it. */
  cutToCart(): void {
    this.cutCamera = true;
  }

  private frameChase(view: FrameView): void {
    chasePose(view.cart, this.chaseEyeScratch, this.chaseLookScratch);

    // Fit to the ground: look over rises, keep the eye out of hillsides and the sight line clear,
    // and pull in where a bank behind the cart leaves no room (#51).
    const p = view.cart.position;
    fitChaseToGround(p.x, p.y, p.z, view.cart.turretYaw, this.groundHeightAt, this.chaseEyeScratch, this.chaseLookScratch);

    if (this.cutCamera) {
      this.cutCamera = false;
      this.chaseEye.copy(this.chaseEyeScratch);
      this.cameraTarget.copy(this.chaseLookScratch);
    }
    this.chaseEye.lerp(this.chaseEyeScratch, chaseSmoothing(CHASE_POSITION_LERP, view.frameSeconds));
    this.cameraTarget.lerp(this.chaseLookScratch, chaseSmoothing(CHASE_TARGET_LERP, view.frameSeconds));
    this.camera.position.copy(this.chaseEye);
    this.camera.lookAt(this.cameraTarget);

    // Shake on top of the smoothed pose, in the camera's own axes, rebuilt from `chaseEye` every
    // frame so it can never drift the chase.
    this.trauma.update(view.frameSeconds);
    this.trauma.offset(this.shakeScratch);
    if (this.trauma.value > 0) {
      this.camera.translateX(this.shakeScratch.x);
      this.camera.translateY(this.shakeScratch.y);
      this.camera.rotateZ(this.shakeScratch.roll);
    }

    const fov = fovForSpeed(view.speed01);
    const nextFov = this.camera.fov + (fov - this.camera.fov) * chaseSmoothing(CHASE_TARGET_LERP, view.frameSeconds);
    if (Math.abs(nextFov - this.camera.fov) > 0.01) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
      this.shadows.projectionChanged();
    }
  }

  private onResize(): void {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.post?.setSize(window.innerWidth, window.innerHeight);
    this.shadows.projectionChanged();
  }
}
