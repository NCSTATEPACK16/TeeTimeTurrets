import { GamepadSource } from "../input/GamepadSource";
import { PAD } from "../input/gamepadMapping";
import { nextFocus } from "./focusNav";
import type { FocusDirection, FocusRect } from "./focusNav";

/**
 * The pad on the DOM screens (Stage 4b, spec §2.3): title, Choose Your Ride, clubhouse, settings,
 * results, and the match's pause menu and controls card. `focusNav.ts` decides where focus goes;
 * this measures the controls and moves it.
 *
 * - D-pad or a firm left-stick push moves focus, repeating while held.
 * - A (the right face button) presses the focused control. B (the bottom one) goes back: it presses
 *   the screen's `[data-pad-back]` control, or sends Esc to a screen that handles that (the title).
 * - Left/right on a slider or a dropdown changes it instead of leaving it.
 *
 * It does nothing while there is nothing to focus, which is a match in play: the cart has the pad
 * then. It runs on its own animation frame, reading its own `GamepadSource`, so it needs no hook
 * in any screen.
 *
 * It also keeps `document.body.dataset.input` at "pad" or "keyboard", whichever was used last,
 * for the focus ring and the glyphs (`index.html`'s `[data-input="pad"]` rules).
 */

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex="0"]';
/** A modal on top: focus stays inside it while it is up. */
const MODAL = ".match-overlay";
/** Stick deflection that counts as a menu move: well past the drive deadzone, so it is deliberate. */
const STICK_MOVE = 0.5;
const REPEAT_DELAY_S = 0.4;
const REPEAT_EVERY_S = 0.15;

/**
 * Whether this build needs a pad to play: the iOS app (Capacitor), which has no keyboard and, in
 * v1, no touch controls (spec §1). `?pad=required` asks for the same on the web, to try it.
 */
export function padRequired(): boolean {
  const capacitor = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (capacitor?.isNativePlatform?.() === true) return true;
  return new URLSearchParams(window.location.search).get("pad") === "required";
}

/** A button went down this frame. */
function anyPressed(buttons: ArrayLike<number>, prev: ArrayLike<number>): boolean {
  for (let i = 0; i < buttons.length; i++) if (buttons[i]! > 0 && !(prev[i]! > 0)) return true;
  return false;
}

export class PadMenuNavigator {
  private readonly pad = new GamepadSource();
  /** The "Connect a controller" card (`index.html`), shown while a required pad has not spoken. */
  private readonly connectCard: HTMLElement | null;
  private readonly required: boolean;
  /** True once the connected pad has sent input. Cleared when it disconnects. */
  private heard = false;

  /** Called on a pad press: the page's audio unlock, which otherwise waits for a tap or a key. */
  private readonly onInput: (() => void) | null;

  constructor(options: { required?: boolean; onInput?: () => void } = {}) {
    this.required = options.required ?? padRequired();
    this.onInput = options.onInput ?? null;
    this.connectCard = document.getElementById("connect-controller");
  }
  private frame = 0;
  private held: FocusDirection | null = null;
  private heldFor = 0;
  private sinceRepeat = 0;
  private last = 0;

  /**
   * A real key press. Some pads pair as a keyboard (8BitDo's keyboard modes), and a keyboard works
   * every menu, so a key also clears the connect card. A tap does not: nothing in a match is touch.
   */
  private keyHeard = false;
  /** For the connect card's check line: the last key, and the `gamepadconnected` events seen. */
  private lastKey = "";
  private connectEvents = 0;
  private sinceCheck = Infinity;

  private readonly onKeyboard = (event: Event): void => {
    // Our own synthetic Esc is the pad, not the keyboard.
    if (!event.isTrusted) return;
    this.setInput("keyboard");
    if (event instanceof KeyboardEvent) {
      this.keyHeard = true;
      this.lastKey = event.code || event.key;
    }
  };

  private readonly onPadConnected = (): void => {
    this.connectEvents++;
  };

  start(): void {
    window.addEventListener("keydown", this.onKeyboard);
    window.addEventListener("pointerdown", this.onKeyboard);
    window.addEventListener("gamepadconnected", this.onPadConnected);
    this.last = performance.now();
    const tick = (now: number): void => {
      this.frame = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      this.update(dt);
    };
    this.frame = requestAnimationFrame(tick);
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    window.removeEventListener("keydown", this.onKeyboard);
    window.removeEventListener("pointerdown", this.onKeyboard);
    window.removeEventListener("gamepadconnected", this.onPadConnected);
  }

  /**
   * Spec §1: with no controller the game shows how to connect one, and goes on once a pad sends
   * input. A pad that disconnects brings the card back. It covers everything, the match included.
   */
  private showConnectCard(show: boolean): void {
    const card = this.connectCard;
    if (card === null || card.hidden === !show) return;
    card.hidden = !show;
    if (show) this.setInput("pad");
  }

  /**
   * The card's check line, twice a second while it is up: whether the page has the Gamepad API at
   * all, which pads `getGamepads()` returns and their raw buttons, and the last key. On a device
   * with no console, this is what tells "iOS is not giving the page the pad" from "the page is not
   * reading it".
   */
  private updateCheck(dt: number): void {
    const card = this.connectCard;
    const line = document.getElementById("connect-controller-check");
    if (card === null || card.hidden || line === null) return;
    this.sinceCheck += dt;
    if (this.sinceCheck < 0.5) return;
    this.sinceCheck = 0;
    const api = typeof navigator.getGamepads === "function";
    const lines = [`Controller check: Gamepad API ${api ? "yes" : "NO"} · connect events ${this.connectEvents}`];
    const pads = api ? Array.from(navigator.getGamepads()).filter((p): p is Gamepad => p !== null) : [];
    if (pads.length === 0) lines.push("Controllers the page sees: none");
    for (const p of pads) {
      const down = p.buttons.flatMap((b, i) => (b.pressed || b.value > 0.5 ? [i] : []));
      lines.push(
        `Controller ${p.index}: "${p.id}" · mapping ${p.mapping || "none"} · ${p.connected ? "connected" : "not connected"} · ` +
          `${p.buttons.length} buttons · held now: ${down.length > 0 ? down.join(" ") : "none"}`,
      );
    }
    lines.push(`Last key: ${this.lastKey || "none"}`);
    line.textContent = lines.join("\n");
  }

  private setInput(input: "pad" | "keyboard"): void {
    if (document.body.dataset.input !== input) document.body.dataset.input = input;
  }

  private update(dt: number): void {
    const pad = this.pad;
    pad.poll();
    if (!pad.connected) this.heard = false;
    else if (pad.active) this.heard = true;
    this.showConnectCard(this.required && !this.heard && !this.keyHeard);
    this.updateCheck(dt);
    if (!pad.connected) return;
    if (pad.active) this.setInput("pad");
    if (this.onInput && anyPressed(pad.state.buttons, pad.state.prev)) this.onInput();

    const controls = this.controls();
    if (controls.length === 0) {
      this.held = null;
      return;
    }
    const state = pad.state;
    const pressed = (i: number): boolean => (state.buttons[i] ?? 0) > 0 && !((state.prev[i] ?? 0) > 0);

    const direction = this.direction();
    if (direction === null) {
      this.held = null;
    } else if (direction !== this.held) {
      this.held = direction;
      this.heldFor = 0;
      this.sinceRepeat = 0;
      this.move(controls, direction);
    } else {
      this.heldFor += dt;
      this.sinceRepeat += dt;
      if (this.heldFor >= REPEAT_DELAY_S && this.sinceRepeat >= REPEAT_EVERY_S) {
        this.sinceRepeat = 0;
        this.move(controls, direction);
      }
    }

    if (pressed(PAD.right)) {
      const focused = document.activeElement;
      const target = focused instanceof HTMLElement && controls.includes(focused) ? focused : null;
      if (target) target.click();
      else this.focus(controls[0]!);
    }
    if (pressed(PAD.bottom)) this.back(controls);
  }

  private direction(): FocusDirection | null {
    const s = this.pad.state;
    const b = (i: number): boolean => (s.buttons[i] ?? 0) > 0;
    if (b(PAD.up)) return "up";
    if (b(PAD.down)) return "down";
    if (b(PAD.dleft)) return "left";
    if (b(PAD.dright)) return "right";
    const x = s.axes[0] ?? 0;
    const y = s.axes[1] ?? 0;
    if (Math.max(Math.abs(x), Math.abs(y)) < STICK_MOVE) return null;
    if (Math.abs(x) > Math.abs(y)) return x > 0 ? "right" : "left";
    return y > 0 ? "down" : "up";
  }

  /** Every visible control on the top layer, in document order. */
  private controls(): HTMLElement[] {
    const modals = document.querySelectorAll<HTMLElement>(MODAL);
    const scope: ParentNode = modals.length > 0 ? modals[modals.length - 1]! : document;
    const out: HTMLElement[] = [];
    for (const el of scope.querySelectorAll<HTMLElement>(FOCUSABLE)) {
      if (el.closest("[hidden]") !== null || el.getClientRects().length === 0) continue;
      if (getComputedStyle(el).visibility === "hidden") continue;
      out.push(el);
    }
    return out;
  }

  private move(controls: HTMLElement[], direction: FocusDirection): void {
    const focused = document.activeElement;
    const current = focused instanceof HTMLElement ? controls.indexOf(focused) : -1;
    // A slider or a dropdown takes left and right for itself.
    if (current >= 0 && (direction === "left" || direction === "right") && this.adjust(controls[current]!, direction)) return;
    const rects: FocusRect[] = controls.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    });
    const next = nextFocus(rects, current, direction);
    if (next >= 0) this.focus(controls[next]!);
  }

  /** Steps a slider or a dropdown; true when it was one. */
  private adjust(el: HTMLElement, direction: "left" | "right"): boolean {
    const up = direction === "right";
    if (el instanceof HTMLInputElement && el.type === "range") {
      if (up) el.stepUp();
      else el.stepDown();
    } else if (el instanceof HTMLSelectElement) {
      const i = el.selectedIndex + (up ? 1 : -1);
      if (i < 0 || i >= el.options.length) return true;
      el.selectedIndex = i;
    } else {
      return false;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  private back(controls: HTMLElement[]): void {
    const marked = controls.find((el) => el.dataset.padBack !== undefined);
    if (marked) {
      marked.click();
      return;
    }
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape", key: "Escape", bubbles: true }));
  }

  private focus(el: HTMLElement): void {
    // `focusVisible` asks for the ring even though no key was pressed; the stylesheet's
    // `[data-input="pad"] :focus` rule covers a browser that ignores it.
    el.focus({ preventScroll: false, focusVisible: true } as FocusOptions);
  }
}
