import { SENSITIVITY_MAX, SENSITIVITY_MIN } from "../app/settings";
import type { Settings } from "../app/settings";
import { QUALITY_CHOICES, QUALITY_PRESETS } from "../render/quality";
import type { QualityChoice } from "../render/quality";
import { DIFFICULTIES } from "../sim/difficulty";
import type { Difficulty } from "../sim/difficulty";
import { HANDICAPS } from "../sim/handicap";
import type { Handicap } from "../sim/handicap";
import { el } from "./dom";

/**
 * The settings form: master, effects and music volume, mute, mouse sensitivity, graphics quality,
 * the bots' difficulty and the aim help's handicap. One builder,
 * used by the title's SETTINGS screen and by the pause menu, so the two cannot drift apart.
 * `onChange` gets a fresh copy after every edit; the caller applies it and saves it.
 */
export function buildSettingsPanel(initial: Settings, onChange: (next: Settings) => void): HTMLElement {
  const current: Settings = { ...initial };
  const emit = (): void => onChange({ ...current });

  const slider = (
    label: string,
    key: "master" | "sfx" | "music" | "sensitivity",
    min: number,
    max: number,
    step: number,
    format: (v: number) => string,
  ): HTMLElement => {
    const value = el("span", { class: "settings__value", text: format(current[key]) });
    const input = el("input", {
      class: "settings__slider",
      attrs: { type: "range", min: String(min), max: String(max), step: String(step), value: String(current[key]), "aria-label": label },
    });
    input.addEventListener("input", () => {
      current[key] = Number(input.value);
      value.textContent = format(current[key]);
      emit();
    });
    return el("label", { class: "settings__row" }, [el("span", { class: "settings__label", text: label }), input, value]);
  };

  const percent = (v: number): string => `${Math.round(v * 100)}%`;
  const mute = el("input", { attrs: { type: "checkbox", "aria-label": "Mute" } });
  mute.checked = current.muted;
  mute.addEventListener("change", () => {
    current.muted = mute.checked;
    emit();
  });

  const quality = el("select", { class: "settings__select", attrs: { "aria-label": "Quality" } });
  for (const choice of QUALITY_CHOICES) {
    const option = el("option", {
      text: choice === "auto" ? "AUTO" : QUALITY_PRESETS[choice].label.toUpperCase(),
      attrs: { value: choice },
    });
    quality.appendChild(option);
  }
  quality.value = current.quality;
  quality.addEventListener("change", () => {
    current.quality = quality.value as QualityChoice;
    emit();
  });

  // Takes effect from the next match: a match's bots are made when it starts.
  const difficulty = el("select", { class: "settings__select", attrs: { "aria-label": "Bots" } });
  for (const choice of DIFFICULTIES) {
    difficulty.appendChild(el("option", { text: DIFFICULTY_LABEL[choice], attrs: { value: choice } }));
  }
  difficulty.value = current.difficulty;
  difficulty.addEventListener("change", () => {
    current.difficulty = difficulty.value as Difficulty;
    emit();
  });

  // Takes effect at once: the pause menu's copy changes the match being played.
  const handicap = el("select", { class: "settings__select", attrs: { "aria-label": "Aim help" } });
  for (const choice of HANDICAPS) {
    handicap.appendChild(el("option", { text: HANDICAP_LABEL[choice], attrs: { value: choice } }));
  }
  handicap.value = current.handicap;
  handicap.addEventListener("change", () => {
    current.handicap = handicap.value as Handicap;
    emit();
  });

  return el("div", { class: "settings" }, [
    slider("MASTER", "master", 0, 1, 0.05, percent),
    slider("EFFECTS", "sfx", 0, 1, 0.05, percent),
    slider("MUSIC", "music", 0, 1, 0.05, percent),
    el("label", { class: "settings__row" }, [el("span", { class: "settings__label", text: "MUTE" }), mute]),
    slider("MOUSE", "sensitivity", SENSITIVITY_MIN, SENSITIVITY_MAX, 0.05, (v) => `${v.toFixed(2)}x`),
    el("label", { class: "settings__row" }, [el("span", { class: "settings__label", text: "QUALITY" }), quality]),
    el("label", { class: "settings__row" }, [el("span", { class: "settings__label", text: "BOTS" }), difficulty]),
    el("label", { class: "settings__row" }, [el("span", { class: "settings__label", text: "AIM HELP" }), handicap]),
  ]);
}

/** Golf's names for the help, with what each one gives (shooting spec §6). */
const HANDICAP_LABEL: Readonly<Record<Handicap, string>> = {
  scratch: "SCRATCH — NO HELP",
  bogey: "BOGEY — LEAD RING",
  beginner: "BEGINNER — LOCK-ON",
};

const DIFFICULTY_LABEL: Readonly<Record<Difficulty, string>> = {
  family: "FAMILY — GENTLE BOTS",
  standard: "STANDARD",
  tough: "TOUGH — SHARP BOTS",
};
