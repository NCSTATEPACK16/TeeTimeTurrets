import type { TouchPad } from "../input/touchPad";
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
 * the cart can neither drive nor shoot, in the countdown and while it is out, and CANCEL shows only
 * while a held shot's gauge fills.
 *
 * FIRE carries what the HUD's club dock shows a mouse player, which the touch layout hides: a ring
 * round its rim that fills with the gauge and turns green while letting go would FLUSH, and a shade
 * that drains as the reload counts down.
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
}

export class TouchControls {
  readonly root: HTMLElement;
  private readonly stick: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly brake: HTMLElement;
  private readonly fire: HTMLElement;
  private readonly cancel: HTMLElement;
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
    this.root.append(this.stick, this.brake, this.cancel, this.fire);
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
  }

  dispose(): void {
    this.root.remove();
  }
}

function div(className: string): HTMLElement {
  const node = document.createElement("div");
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
  const node = document.createElement("span");
  node.className = className;
  node.textContent = text;
  return node;
}

function toggle(node: HTMLElement, className: string, on: boolean): void {
  if (node.classList.contains(className) !== on) node.classList.toggle(className, on);
}

function setVar(node: HTMLElement, name: string, value: string): void {
  if (node.style.getPropertyValue(name) !== value) node.style.setProperty(name, value);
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
