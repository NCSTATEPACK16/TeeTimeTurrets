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
 * Only what can be used now is on screen (Apple's touch guidance): the stick and BRAKE go while the
 * cart cannot drive, in the countdown and while it is out.
 */

/** What the frame needs beyond the pad. */
export interface TouchView {
  /** Touch is the input in use: the controls are on screen. */
  shown: boolean;
  /** The cart can drive: the match is live and the cart is not out. */
  canDrive: boolean;
}

export class TouchControls {
  readonly root: HTMLElement;
  private readonly stick: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly brake: HTMLElement;

  constructor(parent: HTMLElement) {
    this.root = div("touch-controls");
    this.root.hidden = true;
    this.stick = div("touch-stick");
    this.knob = div("touch-stick__knob");
    this.stick.appendChild(this.knob);
    this.brake = button("touch-btn touch-brake", "brake", "BRAKE", "Brake");
    this.root.append(this.stick, this.brake);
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
function button(className: string, touch: string, text: string, label: string): HTMLElement {
  const node = div(className);
  node.dataset.touch = touch;
  node.setAttribute("role", "button");
  node.setAttribute("aria-label", label);
  node.textContent = text;
  return node;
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
