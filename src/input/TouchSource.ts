import type { InputSource, PlayerIntent } from "./InputSource";
import { TouchPad } from "./touchPad";

/**
 * Whether a touch screen is the device's main input (`(pointer: coarse)`): a phone or a tablet, where
 * the touch controls show from the start rather than after the first touch.
 */
export function touchFirst(): boolean {
  try {
    return typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  } catch {
    return false;
  }
}

/**
 * The touch InputSource (shooting spec §5, BACKLOG #34d): a thin DOM shell, as `KeyboardMouseSource`
 * is for keys. It forwards pointer events to `TouchPad`, which decides everything and is tested in
 * node. A mouse's pointer events are left to `KeyboardMouseSource`; a pen counts as a finger.
 *
 * Fingers that land on the game's canvas are the touchpad halves. The canvas takes
 * `touch-action: none` (`index.html`), and its touch events are cancelled here, so a drag never
 * scrolls or zooms the page, a long press shows no callout, and a tap sends no `click`, which
 * would otherwise ask for the pointer lock that only a mouse player holds.
 */
export class TouchSource implements InputSource {
  readonly pad = new TouchPad();
  private readonly canvas: HTMLElement;
  /**
   * The club in hand's aimable span, m (`clubRange`), which a drag's distance is a share of. The
   * match screen sets it before each `sample()`.
   */
  rangeSpan = 0;

  private readonly onDown = (event: PointerEvent): void => {
    if (event.pointerType === "mouse") return;
    event.preventDefault();
    this.pad.down(event.pointerId, event.clientX, event.clientY);
  };

  private readonly onMove = (event: PointerEvent): void => {
    if (event.pointerType === "mouse") return;
    this.pad.move(event.pointerId, event.clientX, event.clientY);
  };

  private readonly onUp = (event: PointerEvent): void => {
    if (event.pointerType === "mouse") return;
    this.pad.up(event.pointerId, event.clientX, event.clientY);
  };

  private readonly onCancel = (event: PointerEvent): void => {
    if (event.pointerType === "mouse") return;
    this.pad.cancel(event.pointerId);
  };

  /** No scroll, no zoom, no callout, and no `click` after a tap. Pointer events still arrive. */
  private readonly onTouch = (event: TouchEvent): void => {
    if (event.cancelable) event.preventDefault();
  };

  private readonly onResize = (): void => {
    this.pad.resize(window.innerWidth);
  };

  // A finger on the glass when the window loses focus never sends its pointerup here.
  private readonly onBlur = (): void => {
    this.pad.clear();
  };

  constructor(canvas: HTMLElement) {
    this.canvas = canvas;
    this.pad.resize(window.innerWidth);
    canvas.addEventListener("pointerdown", this.onDown);
    window.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("pointercancel", this.onCancel);
    canvas.addEventListener("touchstart", this.onTouch, { passive: false });
    canvas.addEventListener("touchmove", this.onTouch, { passive: false });
    canvas.addEventListener("touchend", this.onTouch, { passive: false });
    window.addEventListener("resize", this.onResize);
    window.addEventListener("blur", this.onBlur);
  }

  /** True while a finger is down or one moved this tick: touch is the input in use. */
  get active(): boolean {
    return this.pad.active;
  }

  sample(): PlayerIntent {
    return this.pad.sample(this.rangeSpan);
  }

  endTick(): void {
    this.pad.endTick();
  }

  dispose(): void {
    this.canvas.removeEventListener("pointerdown", this.onDown);
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("pointercancel", this.onCancel);
    this.canvas.removeEventListener("touchstart", this.onTouch);
    this.canvas.removeEventListener("touchmove", this.onTouch);
    this.canvas.removeEventListener("touchend", this.onTouch);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("blur", this.onBlur);
    this.pad.clear();
  }
}
