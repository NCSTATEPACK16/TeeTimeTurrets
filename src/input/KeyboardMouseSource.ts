import { neutralIntent } from "./InputSource";
import type { InputSource, PlayerIntent } from "./InputSource";
import { intentFromKeys } from "./mapping";

/**
 * The desktop InputSource: a thin DOM shell with no binding logic of its own. It collects the
 * three things `intentFromKeys` needs -- held keys and mouse buttons, those pressed this tick,
 * pointer movement --
 * and delegates. Everything worth testing lives in mapping.ts, which is why this file has no
 * test of its own: there is nothing here but listener bookkeeping.
 */

/** Radians of turret yaw per pixel of pointer movement while pointer-locked. */
const POINTER_SENSITIVITY = 0.0025;
/**
 * Metres of landing distance per pixel of pointer movement up or down while pointer-locked: 100 px
 * moves the ring 10 m. Pushing the mouse away sends the ring farther.
 */
const POINTER_RANGE_SENSITIVITY = 0.1;
/** Metres of landing distance per pixel of wheel: a 100 px notch moves the ring 2.5 m. */
const WHEEL_RANGE_PER_PX = 0.025;
/** The wheel's line and page modes, in pixels, so every browser's notch is about the same size. */
const WHEEL_LINE_PX = 16;
const WHEEL_PAGE_PX = 400;

/** Keys the game consumes, so the browser's own bindings (scroll, quick-find) stay out of the way. */
const SWALLOWED = new Set([
  "Space",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "KeyQ",
  "KeyE",
  "KeyC",
  "Digit1",
  "Digit2",
  "Digit3",
  "KeyF",
  "KeyG",
  "KeyR",
  "KeyV",
]);

/**
 * Next target (Beginner). Swallowed only while nothing on the page has focus, so Tab still moves
 * between the pause menu's buttons and settings.
 */
const TAB = "Tab";

export class KeyboardMouseSource implements InputSource {
  private readonly keysDown = new Set<string>();
  private readonly pressedThisTick = new Set<string>();
  private readonly intent: PlayerIntent = neutralIntent();
  private pointerAimDelta = 0;
  private pointerRangeDelta = 0;
  private readonly canvas: HTMLElement;
  /** The player's mouse sensitivity setting, a multiplier on `POINTER_SENSITIVITY`. */
  sensitivity = 1;

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (SWALLOWED.has(event.code)) event.preventDefault();
    if (event.code === TAB) {
      if (!nothingFocused()) return;
      event.preventDefault();
    }
    // A script's key is not a key held: the pad's menu navigator sends Esc as a keydown with no
    // keyup to follow, and counting it would hold Esc down forever.
    if (event.repeat || !event.isTrusted) return;
    this.keysDown.add(event.code);
    this.pressedThisTick.add(event.code);
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.keysDown.delete(event.code);
  };

  private readonly onMouseMove = (event: MouseEvent): void => {
    if (document.pointerLockElement !== this.canvas) return;
    this.pointerAimDelta += event.movementX * POINTER_SENSITIVITY * this.sensitivity;
    // Screen Y grows downward, so a push away from the player is negative: farther.
    this.pointerRangeDelta -= event.movementY * POINTER_RANGE_SENSITIVITY * this.sensitivity;
  };

  // The wheel moves the landing ring too, locked or not: it is the gentlest way to set a distance.
  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const px =
      event.deltaMode === 1 ? event.deltaY * WHEEL_LINE_PX : event.deltaMode === 2 ? event.deltaY * WHEEL_PAGE_PX : event.deltaY;
    this.pointerRangeDelta -= px * WHEEL_RANGE_PER_PX;
  };

  // Mouse buttons join the key sets as `Mouse<button>`, so `intentFromKeys` binds them from the
  // same table. Only while pointer-locked: the click that takes the lock must not also fire.
  private readonly onMouseDown = (event: MouseEvent): void => {
    if (document.pointerLockElement !== this.canvas) return;
    const code = `Mouse${event.button}`;
    this.keysDown.add(code);
    this.pressedThisTick.add(code);
  };

  private readonly onMouseUp = (event: MouseEvent): void => {
    this.keysDown.delete(`Mouse${event.button}`);
  };

  // Right-click cancels a charge; the browser's own menu would steal the pointer lock.
  private readonly onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  private readonly onCanvasClick = (): void => {
    if (document.pointerLockElement !== this.canvas) requestLock(this.canvas);
  };

  // A window that loses focus mid-drive keeps the key held forever, because the keyup lands on
  // whatever took focus. The cart then drives off on its own until the player clicks back and
  // taps the key again.
  private readonly onBlur = (): void => {
    this.keysDown.clear();
    this.pressedThisTick.clear();
    this.pointerAimDelta = 0;
    this.pointerRangeDelta = 0;
  };

  constructor(canvas: HTMLElement) {
    this.canvas = canvas;
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("mousemove", this.onMouseMove);
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    canvas.addEventListener("contextmenu", this.onContextMenu);
    canvas.addEventListener("click", this.onCanvasClick);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
  }

  /**
   * True when a key or button is held, or the mouse moved this tick: the keyboard and mouse are
   * the input in use. `MatchInput` reads it to tell which input the player last touched.
   */
  get active(): boolean {
    return this.keysDown.size > 0 || this.pointerAimDelta !== 0 || this.pointerRangeDelta !== 0;
  }

  sample(): PlayerIntent {
    return intentFromKeys(this.keysDown, this.pressedThisTick, this.pointerAimDelta, this.intent, this.pointerRangeDelta);
  }

  /** Asks for the pointer lock again, from a user gesture such as the pause menu's RESUME. */
  lockPointer(): void {
    if (document.pointerLockElement !== this.canvas) requestLock(this.canvas);
  }

  endTick(): void {
    this.pressedThisTick.clear();
    this.pointerAimDelta = 0;
    this.pointerRangeDelta = 0;
  }

  dispose(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("mousemove", this.onMouseMove);
    window.removeEventListener("blur", this.onBlur);
    window.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("mouseup", this.onMouseUp);
    this.canvas.removeEventListener("contextmenu", this.onContextMenu);
    this.canvas.removeEventListener("click", this.onCanvasClick);
    this.canvas.removeEventListener("wheel", this.onWheel);
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }
}

/** No button, select or field has the keyboard: the match itself does. */
function nothingFocused(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body || active instanceof HTMLCanvasElement;
}

/** A refused lock is not an error: the next click on the canvas asks again. */
function requestLock(canvas: HTMLElement): void {
  void Promise.resolve(canvas.requestPointerLock()).catch(() => undefined);
}
