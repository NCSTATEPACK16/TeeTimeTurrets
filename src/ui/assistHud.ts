import { ClubType } from "../physics/Ballistics";
import { LEAD_DOTS } from "../render/leadView";
import type { LeadView } from "../render/leadView";
import type { RenderScene } from "../render/scene";
import { onTarget } from "../sim/assist";
import type { SimEvent } from "../sim/events";
import { predictMover } from "../sim/lead";
import { NO_KILLER } from "../sim/matchConfig";
import type { Sim } from "../sim/world";

/**
 * The aim help on the HUD (shooting spec §6, UI-SPEC H21-H24), with the ring and dots that
 * `entities/LeadMarks.ts` draws on the course:
 * - H22 the flight time over the lead: how long the shot takes to get there, green when it would hit;
 * - H23 Beginner's lock marker: a box on the locked cart that closes in as it locks, with its name,
 *   the lead's range and the club, green when the shot is lined up;
 * - H24 the caddie's toast: the club it handed ("Caddie: iron, pitch"), or that it was turned on or off.
 *
 * Built into the nameplate layer, as the minimap is, and removed with the match. Reads the sim and
 * writes nothing back.
 */

/** Each club's shot, as the spec names them (§4), for the caddie's toast. */
const SHOT: Readonly<Record<ClubType, string>> = {
  [ClubType.Putter]: "worm burner",
  [ClubType.Iron]: "pitch",
  [ClubType.Driver]: "stinger",
};

/** How long a caddie toast stays up, s. */
const TOAST_S = 1.4;
/** The flight time sits this far over the lead, m: above a cart's roof. */
const TAG_LIFT_M = 2.3;
/** The lock box's side, px, is this over the cart's distance in metres, inside the clamp below. */
const LOCK_SIZE_PX_M = 1500;
const LOCK_MIN_PX = 38;
const LOCK_MAX_PX = 150;
/** A new lock's box starts this much bigger and closes in over `LOCK_CLOSE_S`. */
const LOCK_OPEN = 0.8;
const LOCK_CLOSE_S = 0.25;
/** The box sits on the hull's middle, m above the cart's position. */
const LOCK_LIFT_M = 0.3;
/** Below this speed a target's path is a dot on itself: no path dots, m/s. */
const STILL_MPS = 0.5;

export class AssistHud {
  private readonly root: HTMLElement;
  private readonly tag: HTMLElement;
  private readonly lock: HTMLElement;
  private readonly lockLabel: HTMLElement;
  private readonly toast: HTMLElement;
  private toastUntil = -Infinity;
  /** The lock the box is drawn on, and when it was taken, for the close-in. */
  private shownLock = NO_KILLER;
  private lockedAt = -Infinity;
  /** The last tag and label written, so a frame that changes nothing writes nothing. */
  private tagTenths = -1;
  private tagHit = false;
  private labelKey = "";
  private readonly screen = { x: 0, y: 0 };
  private readonly path = { x: 0, z: 0 };

  constructor(container: HTMLElement) {
    this.root = div("assist-hud");
    this.tag = div("lead-tag");
    this.lock = div("lock-marker");
    this.lockLabel = div("lock-marker__label");
    this.toast = div("caddie-toast");
    // Four corner brackets, the lock-on look: the cart shows through the box.
    for (const corner of ["tl", "tr", "bl", "br"]) this.lock.appendChild(div(`lock-marker__corner lock-marker__corner--${corner}`));
    this.lock.appendChild(this.lockLabel);
    for (const node of [this.tag, this.lock, this.toast]) {
      node.hidden = true;
      this.root.appendChild(node);
    }
    container.appendChild(this.root);
  }

  /** The frame's lead marks: the focus's lead on the ground, and its cart's path there. */
  fillLead(sim: Sim, out: LeadView): void {
    const assist = sim.assist;
    out.shown = !sim.cart.dead && assist.focus !== NO_KILLER && assist.lead.ok;
    out.dotCount = 0;
    if (!out.shown) return;
    const lead = assist.lead;
    out.x = lead.x;
    out.z = lead.z;
    out.y = sim.playfield.heightAt(lead.x, lead.z);
    out.onTarget = onTarget(sim);
    const target = sim.bots[assist.focus - 1];
    if (target === undefined || Math.abs(target.speed) < STILL_MPS) return;
    for (let i = 0; i < LEAD_DOTS; i++) {
      predictMover(target, ((i + 1) / (LEAD_DOTS + 1)) * lead.time, this.path);
      const p = out.dots[i]!;
      p.x = this.path.x;
      p.z = this.path.z;
      p.y = sim.playfield.heightAt(p.x, p.z);
    }
    out.dotCount = LEAD_DOTS;
  }

  /** The flight time and the lock box for this frame, and the toast's timeout. `nowS` is match time. */
  draw(sim: Sim, render: RenderScene, lead: LeadView, nowS: number): void {
    const assist = sim.assist;
    const screen = this.screen;

    const tagShown = lead.shown && render.projectToScreen(lead.x, lead.y + TAG_LIFT_M, lead.z, screen);
    if (this.tag.hidden === tagShown) this.tag.hidden = !tagShown;
    if (tagShown) {
      this.tag.style.transform = `translate(${screen.x}px, ${screen.y}px) translate(-50%, -100%)`;
      const tenths = Math.round(assist.lead.time * 10);
      if (tenths !== this.tagTenths) {
        this.tagTenths = tenths;
        this.tag.textContent = `${(tenths / 10).toFixed(1)} s`;
      }
      if (lead.onTarget !== this.tagHit) {
        this.tagHit = lead.onTarget;
        this.tag.classList.toggle("lead-tag--hit", lead.onTarget);
      }
    }

    const locked = sim.handicap === "beginner" && !sim.cart.dead ? assist.lock : NO_KILLER;
    if (locked !== this.shownLock) {
      this.shownLock = locked;
      this.lockedAt = nowS;
    }
    const target = locked === NO_KILLER ? undefined : sim.bots[locked - 1];
    const lockShown =
      target !== undefined &&
      render.projectToScreen(target.position.x, target.position.y + LOCK_LIFT_M, target.position.z, screen);
    if (this.lock.hidden === lockShown) this.lock.hidden = !lockShown;
    if (!lockShown || target === undefined) return this.expireToast(nowS);
    const me = sim.cart.position;
    const distance = Math.max(1, Math.hypot(target.position.x - me.x, target.position.z - me.z));
    const closing = Math.min(1, (nowS - this.lockedAt) / LOCK_CLOSE_S);
    const size = clamp(LOCK_SIZE_PX_M / distance, LOCK_MIN_PX, LOCK_MAX_PX) * (1 + LOCK_OPEN * (1 - closing));
    this.lock.style.width = `${size}px`;
    this.lock.style.height = `${size}px`;
    this.lock.style.transform = `translate(${screen.x - size / 2}px, ${screen.y - size / 2}px)`;
    const leading = assist.focus === locked && assist.lead.ok;
    this.lock.classList.toggle("lock-marker--ready", leading && assist.aligned);
    const range = Math.round(leading ? assist.lead.range : distance);
    const club = leading ? assist.lead.club : sim.cart.equippedClub;
    const key = `${locked}|${range}|${club}`;
    if (key !== this.labelKey) {
      this.labelKey = key;
      this.lockLabel.textContent = `BOT ${locked} · ${range} m · ${club.toUpperCase()}`;
    }
    this.expireToast(nowS);
  }

  /** A caddie event from the log: its toast. `input`, the one in use, picks the control the off toast names. */
  caddie(e: SimEvent, nowS: number, input: "keyboard" | "pad" | "touch"): void {
    const back = input === "pad" ? "D-pad ↓" : input === "touch" ? "The CADDIE chip" : "C";
    const text = e.club !== null ? `Caddie: ${e.club}, ${SHOT[e.club]}` : e.amount > 0 ? "Caddie on" : `Caddie off · ${back} brings it back`;
    this.toast.textContent = text;
    this.toast.hidden = false;
    // Restarted, so a pick straight after another pops again.
    this.toast.classList.remove("caddie-toast--in");
    void this.toast.offsetWidth;
    this.toast.classList.add("caddie-toast--in");
    this.toastUntil = nowS + TOAST_S;
  }

  dispose(): void {
    this.root.remove();
  }

  private expireToast(nowS: number): void {
    if (!this.toast.hidden && nowS >= this.toastUntil) this.toast.hidden = true;
  }
}

function div(className: string): HTMLElement {
  const node = document.createElement("div");
  node.className = className;
  return node;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
