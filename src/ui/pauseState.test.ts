import { describe, expect, it } from "vitest";
import { PauseState, controlsCardInput } from "./pauseState";

describe("PauseState", () => {
  it("runs a match that has been seen before straight away", () => {
    const p = new PauseState({ showControls: false });
    expect(p.paused).toBe(false);
    expect(p.panel).toBe("none");
  });

  it("opens a first match on the controls card, frozen until it is dismissed", () => {
    const p = new PauseState({ showControls: true });
    expect(p.paused).toBe(true);
    expect(p.panel).toBe("controls");
    p.dismissControls();
    expect(p.paused).toBe(false);
    expect(p.panel).toBe("none");
  });

  it("pauses on Esc and resumes on Esc", () => {
    const p = new PauseState({ showControls: false });
    p.escape(false);
    expect(p.paused).toBe(true);
    expect(p.panel).toBe("pause");
    p.escape(false);
    expect(p.paused).toBe(false);
  });

  it("pauses when the pointer lock is lost mid-match, because that is how Esc arrives while locked", () => {
    const p = new PauseState({ showControls: false });
    p.pointerLockLost(false);
    expect(p.panel).toBe("pause");
  });

  it("pauses on a lost pointer lock only while keyboard and mouse is the input in use", () => {
    const pad = new PauseState({ showControls: false });
    pad.pointerLockLost(false, "pad");
    expect(pad.paused).toBe(false);
    const keys = new PauseState({ showControls: false });
    keys.pointerLockLost(false, "keyboard");
    expect(keys.panel).toBe("pause");
  });

  it("does not pause a match that is over", () => {
    const p = new PauseState({ showControls: false });
    p.pointerLockLost(true);
    p.escape(true);
    expect(p.paused).toBe(false);
  });

  it("does not let Esc skip the controls card into the pause menu", () => {
    const p = new PauseState({ showControls: true });
    p.escape(false);
    expect(p.panel).toBe("controls");
  });

  it("resumes from the pause menu's button", () => {
    const p = new PauseState({ showControls: false });
    p.escape(false);
    p.resume();
    expect(p.paused).toBe(false);
  });

  it("lists the controls of the input used last: a pad on the menus beats a touch-first device's guess", () => {
    // An iPad (the match input starts at touch) whose player drove the menus with a pad: the pad's.
    expect(controlsCardInput("touch", "pad")).toBe("pad");
    // A tap on PLAY: touch, even where the match input would start at the keyboard (a touch laptop).
    expect(controlsCardInput("keyboard", "touch")).toBe("touch");
    // A trackpad click on an iPad: keys and mouse.
    expect(controlsCardInput("touch", "keyboard")).toBe("keyboard");
    // Nothing heard yet on the page: the match input's own guess.
    expect(controlsCardInput("touch", undefined)).toBe("touch");
    expect(controlsCardInput("keyboard", undefined)).toBe("keyboard");
  });
});
