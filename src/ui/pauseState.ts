/**
 * Whether a match is frozen, and which card is up. DOM-free so the rules are tested in node;
 * `MatchScreen` owns the elements and simply does not step the sim while `paused`.
 *
 * - A first match opens on the controls card and stays frozen until it is dismissed.
 * - Esc toggles the pause menu. While the pointer is locked, the browser spends Esc on releasing
 *   the lock and the page never sees the key, so losing the lock mid-match pauses too.
 * - A finished match does not pause: its results screen is already coming up.
 */

export type PausePanel = "none" | "controls" | "pause";

export class PauseState {
  panel: PausePanel;

  constructor(options: { showControls: boolean }) {
    this.panel = options.showControls ? "controls" : "none";
  }

  get paused(): boolean {
    return this.panel !== "none";
  }

  escape(matchOver: boolean): void {
    if (matchOver || this.panel === "controls") return;
    this.panel = this.panel === "pause" ? "none" : "pause";
  }

  /**
   * The pointer lock went. That is Esc only for keyboard and mouse, the one input that holds it.
   * A pad or touch player has nothing to lose, and iOS has no pointer lock at all, so `input` must
   * be `"keyboard"` for this to pause (Stage 4b, spec §1). It defaults to that, as before pads.
   */
  pointerLockLost(matchOver: boolean, input: "keyboard" | "pad" | "touch" = "keyboard"): void {
    if (matchOver || this.panel !== "none" || input !== "keyboard") return;
    this.panel = "pause";
  }

  resume(): void {
    if (this.panel === "pause") this.panel = "none";
  }

  dismissControls(): void {
    if (this.panel === "controls") this.panel = "none";
  }
}

/**
 * Which input's controls the controls card lists: whichever was used last. The card shows as a first
 * match starts, before the match's own input has heard anything, so the page's last input
 * (`body[data-input]`, kept by `padMenuNavigator.ts` from every key, pointer and pad button) decides.
 * Only when the page has heard nothing does the match input's starting guess count: touch on a
 * touch-first device, the keyboard elsewhere.
 */
export function controlsCardInput(matchInput: "keyboard" | "pad" | "touch", pageInput: string | undefined): "keyboard" | "pad" | "touch" {
  if (pageInput === "touch" || pageInput === "pad" || pageInput === "keyboard") return pageInput;
  return matchInput;
}
