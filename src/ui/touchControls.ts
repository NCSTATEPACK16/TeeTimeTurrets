import type { TouchControl, TouchPad } from "../input/touchPad";
import { ClubType } from "../physics/Ballistics";
import { CLUB_ICON_SVG } from "./hudIcons";
import type { TouchChips } from "./touchChips";
import "./touchControls.css";

/**
 * The touch controls on screen (shooting spec §5, UI-SPEC H15): the drive stick where the left thumb
 * lands, and the buttons laid over the right half. DOM only. What a finger does is `TouchPad`'s
 * (`input/touchPad.ts`); this draws its state once a frame, as `hud.ts` draws the HUD's.
 *
 * Its own layer over the HUD and under the pause menu, built when a match starts and removed with it.
 * The buttons are `div`s with `role="button"`, not `<button>`s, so the pad's menu navigator never
 * finds them focusable mid-match. A finger is read off `data-touch`, by `TouchSource`.
 *
 * Only what can be used now is on screen (Apple's touch guidance): the stick, BRAKE and FIRE go while
 * the cart can neither drive nor shoot, in the countdown and while it is out; CANCEL shows only while
 * a held shot's gauge fills; and the chips follow `touchChips.ts`.
 *
 * FIRE carries what the HUD's club dock shows a mouse player, which the touch layout hides: a ring
 * round its rim that fills with the gauge and turns green while letting go would FLUSH, and a shade
 * that drains as the reload counts down. The chips stacked above it carry the dock's clubs.
 */

/** What the frame needs beyond the pad. */
export interface TouchView {
  /** Touch is the input in use: the controls are on screen. */
  shown: boolean;
  /** The cart can drive and shoot: the match is live and the cart is not out. */
  canDrive: boolean;
  /** The gauge, 0..1 (`Cart.charge`). */
  charge01: number;
  /** Letting go now would flush the shot (`Cart.flushReady`). */
  flush: boolean;
  /** Seconds of reload left (`Cart.reloadRemaining`). */
  reloadS: number;
  /** Which chips show, and how (`touchChips`). */
  chips: TouchChips;
}

/** The club chips, left to right, as the HUD's dock and the 1-2-3 keys order them. */
const CLUB_CHIPS: readonly { name: TouchControl; club: ClubType; label: string }[] = [
  { name: "putter", club: ClubType.Putter, label: "PUTTER" },
  { name: "iron", club: ClubType.Iron, label: "IRON" },
  { name: "driver", club: ClubType.Driver, label: "DRIVER" },
];

const INK = "#142018";
const CREAM = "#fff4dc";
const svg = (body: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const PAUSE_SVG = svg(
  `<rect x="5.5" y="4.5" width="4.5" height="15" rx="1.5" fill="${INK}"/><rect x="14" y="4.5" width="4.5" height="15" rx="1.5" fill="${INK}"/>`,
);
const HORN_SVG = svg(
  `<path d="M3.5 9.5h3.5l7-5v15l-7-5H3.5z" fill="${CREAM}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>` +
    `<path d="M17 8.5q2 3.5 0 7M19.5 6q3.5 6 0 12" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>`,
);
const MAP_SVG = svg(
  `<path d="M2.5 6l6.5-2.5 6 2.5 6.5-2.5v14.5l-6.5 2.5-6-2.5-6.5 2.5z" fill="${CREAM}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>` +
    `<path d="M9 3.5v14.5M15 6v14.5" stroke="${INK}" stroke-width="2"/>`,
);
const CADDIE_SVG = svg(
  `<path d="M10 9L8.5 2.5M12 9V2M14 9l1.5-6.5" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>` +
    `<rect x="7" y="8.5" width="10" height="13" rx="2.5" fill="${CREAM}" stroke="${INK}" stroke-width="2.2"/>` +
    `<path d="M7 13h10" stroke="${INK}" stroke-width="2"/>`,
);
const MORTAR_SVG = svg(
  `<circle cx="12" cy="12" r="8" fill="none" stroke="${CREAM}" stroke-width="2.4"/>` +
    `<circle cx="12" cy="12" r="2.6" fill="${CREAM}"/>` +
    `<path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5" stroke="${CREAM}" stroke-width="2.4" stroke-linecap="round"/>`,
);
const LOCK_SVG = svg(
  `<path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="${INK}" stroke-width="2.4"/>` +
    `<rect x="5.5" y="10.5" width="13" height="10" rx="2" fill="${INK}"/>`,
);

export class TouchControls {
  readonly root: HTMLElement;
  private readonly stick: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly brake: HTMLElement;
  private readonly fire: HTMLElement;
  private readonly cancel: HTMLElement;
  /** The row of chips above FIRE: the mortar, the caddie and the clubs, right to left from FIRE. */
  private readonly chipRow: HTMLElement;
  private readonly clubs: HTMLElement[] = [];
  private readonly caddie: HTMLElement;
  private readonly mortar: HTMLElement;
  /** Every chip and screen button, by name, for its pressed state. */
  private readonly chips: { name: TouchControl; node: HTMLElement }[] = [];
  /** The longest reload seen since the last time it ran out, s: the shade is the share of it left. */
  private reloadPeak = 0;
  private reloadShare = 0;

  constructor(parent: HTMLElement) {
    this.root = div("touch-controls");
    this.root.hidden = true;
    this.stick = div("touch-stick");
    this.knob = div("touch-stick__knob");
    this.stick.appendChild(this.knob);
    this.brake = button("touch-btn touch-brake", "brake", "BRAKE", "Brake");
    this.fire = button("touch-btn touch-fire", "fire", "", "Fire");
    this.fire.append(div("touch-fire__reload"), div("touch-fire__gauge"), label("touch-fire__label", "FIRE"));
    this.cancel = button("touch-btn touch-cancel", "cancel", "", "Back off the shot");
    this.cancel.append(label("touch-cancel__x", "✕"), label("touch-cancel__label", "CANCEL"));
    this.cancel.hidden = true;

    this.chipRow = div("touch-chips");
    this.mortar = this.chip("touch-chip touch-chip--mortar", "mortar", MORTAR_SVG, "MORTAR", "Call in the Mulligan Mortar");
    this.caddie = this.chip("touch-chip touch-chip--caddie", "caddie", CADDIE_SVG, "CADDIE", "Caddie on or off");
    this.chipRow.append(this.mortar, this.caddie);
    for (const c of CLUB_CHIPS) {
      const node = this.chip("touch-chip touch-chip--club", c.name, CLUB_ICON_SVG[c.club], c.label, c.label.toLowerCase());
      node.dataset.club = c.club;
      this.clubs.push(node);
      this.chipRow.append(node);
    }
    // The driver's lock, shown over its icon until level 2.
    const lock = span("touch-chip__lock");
    lock.innerHTML = LOCK_SVG;
    this.clubs[2]!.append(lock);

    const pause = this.chip("touch-chip touch-chip--screen touch-pause", "pause", PAUSE_SVG, "", "Pause");
    const horn = this.chip("touch-chip touch-chip--screen touch-horn", "horn", HORN_SVG, "", "Honk the horn");
    const map = this.chip("touch-chip touch-chip--screen touch-map", "map", MAP_SVG, "", "Course map");

    this.root.append(this.stick, this.brake, this.chipRow, this.cancel, this.fire, pause, horn, map);
    parent.appendChild(this.root);
  }

  /** This frame's controls. Every write is guarded: it runs at the frame rate. */
  draw(pad: TouchPad, view: TouchView): void {
    show(this.root, view.shown);
    if (!view.shown) return;

    show(this.stick, view.canDrive);
    const live = pad.stickDown;
    if (this.stick.classList.contains("is-live") !== live) this.stick.classList.toggle("is-live", live);
    // Live, the ring sits where the thumb landed and the knob under the thumb. At rest it waits in the
    // corner, faint, where the stylesheet puts it, to say where driving is.
    setTransform(this.stick, live ? `translate3d(${Math.round(pad.stickCentreX)}px, ${Math.round(pad.stickCentreY)}px, 0) translate(-50%, -50%)` : "");
    setTransform(this.knob, live ? `translate3d(${Math.round(pad.knobX)}px, ${Math.round(pad.knobY)}px, 0)` : "");

    show(this.brake, view.canDrive);
    pressed(this.brake, pad.brakeDown);

    show(this.fire, view.canDrive);
    pressed(this.fire, pad.fireDown);
    setVar(this.fire, "--gauge", view.charge01.toFixed(2));
    toggle(this.fire, "is-flush", view.flush);
    const reload = view.reloadS;
    if (reload <= 0 || reload > this.reloadPeak * this.reloadShare + 1e-6) this.reloadPeak = reload;
    this.reloadShare = this.reloadPeak > 0 ? Math.min(1, reload / this.reloadPeak) : 0;
    setVar(this.fire, "--reload", `${Math.round(this.reloadShare * 100)}%`);

    // While a held shot's gauge fills: let the FIRE finger go here to back off.
    show(this.cancel, view.canDrive && pad.fireDown && view.charge01 > 0);
    toggle(this.cancel, "is-armed", pad.overCancel);

    const chips = view.chips;
    for (let i = 0; i < this.clubs.length; i++) {
      const node = this.clubs[i]!;
      show(node, chips.clubs);
      const on = CLUB_CHIPS[i]!.club === chips.club;
      toggle(node, "is-on", on);
      setAttr(node, "aria-pressed", on ? "true" : "false");
    }
    const driver = this.clubs[2]!;
    toggle(driver, "is-locked", chips.driverLocked);
    setAttr(driver, "aria-disabled", chips.driverLocked ? "true" : "false");
    show(this.caddie, chips.caddie);
    toggle(this.caddie, "is-on", chips.caddieOn);
    setAttr(this.caddie, "aria-pressed", chips.caddieOn ? "true" : "false");
    show(this.mortar, chips.mortar);

    const down = pad.chipDown;
    for (let i = 0; i < this.chips.length; i++) pressed(this.chips[i]!.node, this.chips[i]!.name === down);
  }

  dispose(): void {
    this.root.remove();
  }

  /** A chip: an icon over a short name, both from fixed markup in this file. */
  private chip(className: string, name: TouchControl, icon: string, text: string, ariaLabel: string): HTMLElement {
    const node = button(className, name, "", ariaLabel);
    const art = span("touch-chip__icon");
    art.innerHTML = icon;
    node.append(art);
    if (text !== "") node.append(label("touch-chip__label", text));
    this.chips.push({ name, node });
    return node;
  }
}

function div(className: string): HTMLElement {
  const node = document.createElement("div");
  node.className = className;
  return node;
}

function span(className: string): HTMLElement {
  const node = document.createElement("span");
  node.className = className;
  return node;
}

/** A control a finger can land on: `touch` names it to `TouchSource`. */
function button(className: string, touch: string, text: string, ariaLabel: string): HTMLElement {
  const node = div(className);
  node.dataset.touch = touch;
  node.setAttribute("role", "button");
  node.setAttribute("aria-label", ariaLabel);
  node.textContent = text;
  return node;
}

function label(className: string, text: string): HTMLElement {
  const node = span(className);
  node.textContent = text;
  return node;
}

function toggle(node: HTMLElement, className: string, on: boolean): void {
  if (node.classList.contains(className) !== on) node.classList.toggle(className, on);
}

function setVar(node: HTMLElement, name: string, value: string): void {
  if (node.style.getPropertyValue(name) !== value) node.style.setProperty(name, value);
}

function setAttr(node: HTMLElement, name: string, value: string): void {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}

function show(node: HTMLElement, on: boolean): void {
  if (node.hidden === on) node.hidden = !on;
}

/** The pressed state, from the pad rather than `:active`, which iOS shows only with a touch listener. */
function pressed(node: HTMLElement, down: boolean): void {
  if (node.classList.contains("is-down") !== down) node.classList.toggle("is-down", down);
}

function setTransform(node: HTMLElement, transform: string): void {
  if (node.style.transform !== transform) node.style.transform = transform;
}
