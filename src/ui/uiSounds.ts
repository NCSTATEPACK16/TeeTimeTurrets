import type { Cue } from "../audio/audioDirector";

/**
 * Menu sounds for every screen, from one set of document listeners, so no screen needs a hook:
 * - focus moving to a control by keyboard or pad: `uiMove`, a tee tapped on wood;
 * - the mouse moving onto a control: the same tick, quieter;
 * - pressing a control: `uiSelect`, a putt dropping in the cup, or `uiBack` for a back button
 *   (`data-act="back"` or the pad's `data-pad-back`);
 * - dragging a slider: the tick, throttled.
 *
 * A click focuses the control it lands on, so focus right after a pointer press is that click's,
 * and gets no tick of its own. `uiCueFor` is the rule and is pure; `installUiSounds` is wiring.
 */

/** What happened to a control. */
export type UiSoundKind = "focus" | "hover" | "press" | "slide";

/** The parts of a control the rule reads, so it can be tested without a DOM. */
export interface UiControl {
  readonly disabled: boolean;
  /** `data-act`, if any. */
  readonly act?: string;
  /** Has `data-pad-back`. */
  readonly padBack: boolean;
  /** `input` type for inputs, else undefined. */
  readonly inputType?: string;
}

export interface UiSound {
  readonly cue: Cue;
  readonly gain: number;
}

/** The sound for `kind` on `control`, or null for none. */
export function uiCueFor(kind: UiSoundKind, control: UiControl | null): UiSound | null {
  if (!control || control.disabled) return null;
  switch (kind) {
    case "focus":
      return { cue: "uiMove", gain: 1 };
    case "hover":
      return { cue: "uiMove", gain: 0.55 };
    case "slide":
      return control.inputType === "range" ? { cue: "uiMove", gain: 0.7 } : null;
    case "press":
      // A slider or text box is pressed to be dragged or typed in, not chosen.
      if (control.inputType === "range" || control.inputType === "text") return null;
      return { cue: control.act === "back" || control.padBack ? "uiBack" : "uiSelect", gain: 1 };
  }
}

const CONTROL = 'button, a[href], select, input, [role="button"], [role="radio"], [role="tab"], [tabindex]:not([tabindex="-1"])';
/** Focus this soon after a pointer press came from that press. */
const POINTER_FOCUS_MS = 300;
/** The tick no faster than this, so a fast stick or a slider drag doesn't buzz. */
const MOVE_GAP_MS = 45;

function controlOf(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>(CONTROL) : null;
}

function describe(el: HTMLElement | null): UiControl | null {
  if (!el) return null;
  return {
    disabled: (el as HTMLButtonElement).disabled === true || el.getAttribute("aria-disabled") === "true",
    act: el.dataset.act,
    padBack: el.dataset.padBack !== undefined,
    inputType: el instanceof HTMLInputElement ? el.type : undefined,
  };
}

/** Wires the listeners to `play`. Returns the function that removes them. */
export function installUiSounds(play: (sound: UiSound) => void, doc: Document = document): () => void {
  let pointerAt = -Infinity;
  let moveAt = -Infinity;
  let hovered: HTMLElement | null = null;
  const emit = (kind: UiSoundKind, el: HTMLElement | null): void => {
    const sound = uiCueFor(kind, describe(el));
    if (!sound) return;
    if (sound.cue === "uiMove") {
      const now = performance.now();
      if (now - moveAt < MOVE_GAP_MS) return;
      moveAt = now;
    }
    play(sound);
  };
  const handlers: [string, (e: Event) => void][] = [
    ["pointerdown", () => (pointerAt = performance.now())],
    [
      "focusin",
      (e) => {
        if (performance.now() - pointerAt < POINTER_FOCUS_MS) return;
        emit("focus", controlOf(e.target));
      },
    ],
    [
      "pointerover",
      (e) => {
        if ((e as PointerEvent).pointerType !== "mouse") return;
        const el = controlOf(e.target);
        if (el === hovered) return;
        hovered = el;
        emit("hover", el);
      },
    ],
    ["click", (e) => emit("press", controlOf(e.target))],
    ["input", (e) => emit("slide", controlOf(e.target))],
  ];
  for (const [type, fn] of handlers) doc.addEventListener(type, fn, true);
  return () => {
    for (const [type, fn] of handlers) doc.removeEventListener(type, fn, true);
  };
}
