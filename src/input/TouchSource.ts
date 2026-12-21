import type { InputSource, PlayerIntent } from "./InputSource";
import { TouchPad } from "./touchPad";
import type { TouchControl } from "./touchPad";

/** The controls `TouchPad` knows, as `data-touch` names them. */
const CONTROLS: ReadonlySet<string> = new Set<TouchControl>([
  "brake",
  "fire",
  "cancel",
  "putter",
  "iron",
  "driver",
  "caddie",
  "mortar",
  "horn",
  "map",
  "pause",
]);

/** Safari's pinch-zoom events (`GestureEvent`, WebKit only). */
const GESTURES = ["gesturestart", "gesturechange", "gestureend"] as const;

/**
 * Whether the device has a touch screen at all (`navigator.maxTouchPoints`): enough to play with the
 * touch controls, so no controller is needed (`padRequired`). An iPad with a trackpad still has one.
 */
export function touchScreen(): boolean {
  try {
    return typeof navigator !== "undefined" && navigator.maxTouchPoints > 0;
  } catch {
    return false;
  }
}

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
 * Fingers that land on the game's canvas are the touchpad halves; fingers that land on the on-screen
 * controls (`attach`) are those controls, named by their `data-touch`. Both take `touch-action: none`
 * (`index.html`, `touchControls.css`), and their touch events are cancelled here, so a drag never
 * scrolls or zooms the page, a long press shows no callout, and a tap sends no `click`, which
 * would otherwise ask for the pointer lock that only a mouse player holds.
 */
export class TouchSource implements InputSource {
  readonly pad = new TouchPad();
  private readonly canvas: HTMLElement;
  /** The on-screen controls' layer, once `attach`ed. */
  private controls: HTMLElement | null = null;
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

  /** A finger on one of the on-screen controls: that control, wherever it is. */
  private readonly onControlDown = (event: PointerEvent): void => {
    if (event.pointerType === "mouse") return;
    const name = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-touch]")?.dataset.touch : undefined;
    if (name === undefined || !CONTROLS.has(name)) return;
    event.preventDefault();
    this.pad.down(event.pointerId, event.clientX, event.clientY, name as TouchControl);
  };

  private readonly onMove = (event: PointerEvent): void => {
    if (event.pointerType === "mouse") return;
    if (this.pad.isFire(event.pointerId)) this.measureCancel();
    this.pad.move(event.pointerId, event.clientX, event.clientY);
  };

  private readonly onUp = (event: PointerEvent): void => {
    if (event.pointerType === "mouse") return;
    if (this.pad.isFire(event.pointerId)) this.measureCancel();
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

  /**
   * Safari's pinch: it zooms the page whatever `user-scalable` says (iOS ignores it, for access), so
   * its own gesture events are cancelled while the match is up. Other browsers never send them.
   */
  private readonly onGesture = (event: Event): void => {
    event.preventDefault();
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
    for (const type of GESTURES) document.addEventListener(type, this.onGesture, { passive: false });
  }

  /** The on-screen controls' layer (`ui/touchControls.ts`): fingers on its `data-touch` elements are those controls. */
  attach(controls: HTMLElement): void {
    this.detach();
    this.controls = controls;
    controls.addEventListener("pointerdown", this.onControlDown);
    controls.addEventListener("touchstart", this.onTouch, { passive: false });
    controls.addEventListener("touchmove", this.onTouch, { passive: false });
    controls.addEventListener("touchend", this.onTouch, { passive: false });
  }

  /** Where CANCEL is now, for the FIRE finger: it shows and goes with the gauge, so it is read as the finger moves. */
  private measureCancel(): void {
    const cancel = this.controls?.querySelector<HTMLElement>('[data-touch="cancel"]') ?? null;
    if (cancel === null || cancel.hidden || cancel.closest("[hidden]") !== null) {
      this.pad.setCancelZone(0, 0, 0, 0);
      return;
    }
    const r = cancel.getBoundingClientRect();
    this.pad.setCancelZone(r.left, r.top, r.width, r.height);
  }

  private detach(): void {
    const controls = this.controls;
    if (controls === null) return;
    controls.removeEventListener("pointerdown", this.onControlDown);
    controls.removeEventListener("touchstart", this.onTouch);
    controls.removeEventListener("touchmove", this.onTouch);
    controls.removeEventListener("touchend", this.onTouch);
    this.controls = null;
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
    for (const type of GESTURES) document.removeEventListener(type, this.onGesture);
    this.detach();
    this.pad.clear();
  }
}
