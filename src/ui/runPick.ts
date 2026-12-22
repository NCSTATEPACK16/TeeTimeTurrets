import { el } from "./dom";
import { toParText } from "./hudState";
import { PERKS } from "../sim/run/perks";
import type { RunDirector } from "../sim/run/runDirector";
import "./run.css";

/** What a hole's score is called. */
export function holeName(toPar: number): string {
  if (toPar <= -2) return "EAGLE";
  if (toPar === -1) return "BIRDIE";
  if (toPar === 0) return "PAR";
  if (toPar === 1) return "BOGEY";
  if (toPar === 2) return "DOUBLE BOGEY";
  return "OVER PAR";
}

/**
 * The upgrade cards between holes: three buttons, by mouse, by 1-2-3 (`MatchScreen`) or by pad. A
 * `.match-overlay`, so the pad navigator keeps focus inside it and lands on the first card.
 */
export function buildRunPick(run: RunDirector, choose: (slot: number) => void): HTMLElement {
  const result = run.results[run.hole]!;
  const cards: HTMLElement[] = [];
  run.offers.forEach((offer, slot) => {
    const perk = PERKS[offer];
    if (perk === undefined) return;
    const have = run.perks[perk.id];
    const card = el("button", { class: "run-pick__card", type: "button" }, [
      el("span", { class: "run-pick__key", text: String(slot + 1) }),
      el("span", { class: "run-pick__name", text: perk.name }),
      el("span", { class: "run-pick__note", text: perk.note }),
      el("span", { class: "run-pick__level", text: have > 0 ? `HAVE ${have} OF ${perk.max}` : "NEW" }),
    ]);
    card.addEventListener("click", () => choose(slot));
    cards.push(card);
  });
  const line = `${Math.round(result.timeS)}s against ${run.route.spec.parS}s${result.sunk ? "  ·  cup shot sunk" : ""}  ·  ${toParText(run.toPar)} for the run`;
  return el("div", { class: "screen screen--scrim match-overlay" }, [
    el("div", {}, [
      el("h1", { class: "run-pick__title", text: holeName(result.toPar) }),
      el("p", { class: "run-pick__line", text: line }),
      el("div", { class: "run-pick__cards" }, cards),
    ]),
  ]);
}
