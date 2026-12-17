import { describe, expect, it } from "vitest";
import { MENU_SONG } from "./menuMusic";
import { uiCueFor } from "../ui/uiSounds";

/** F major, as semitones above F. */
const F_MAJOR = new Set([0, 2, 4, 5, 7, 9, 11]);
const pc = (semis: number) => ((semis % 12) + 12) % 12;

describe("menu music and sounds", () => {
  it("every tune note sits in its bar's chord or the key, and inside the bar", () => {
    expect(MENU_SONG).toHaveLength(8);
    for (const bar of MENU_SONG) {
      const chord = new Set(bar.tones.map(pc));
      for (const [at, semis, len] of bar.tune) {
        expect(chord.has(pc(semis)) || F_MAJOR.has(pc(semis)), `${bar.chord}: ${semis}`).toBe(true);
        expect(at + len).toBeLessThanOrEqual(16);
      }
    }
  });

  it("ticks on a move, drops the putt on a press, and backs out on Back", () => {
    const button = { disabled: false, padBack: false };
    expect(uiCueFor("focus", button)?.cue).toBe("uiMove");
    expect(uiCueFor("hover", button)!.gain).toBeLessThan(uiCueFor("focus", button)!.gain);
    expect(uiCueFor("press", button)?.cue).toBe("uiSelect");
    expect(uiCueFor("press", { ...button, act: "back" })?.cue).toBe("uiBack");
    expect(uiCueFor("press", { ...button, padBack: true })?.cue).toBe("uiBack");
    expect(uiCueFor("press", { ...button, disabled: true })).toBeNull();
    expect(uiCueFor("press", { ...button, inputType: "range" })).toBeNull();
    expect(uiCueFor("slide", { ...button, inputType: "range" })?.cue).toBe("uiMove");
    expect(uiCueFor("focus", null)).toBeNull();
  });
});
