import { HUD_CLUBS, HUD_FLAG_CHIPS, createHudStateScratch, deriveHudState } from "./hudState";
import type { HudSource } from "./hudState";
import { CLUB_ICON_SVG, HEART_SVG, BALL_SVG } from "./hudIcons";
import "@fontsource/shrikhand/latin-400.css";
import "@fontsource/rubik/latin-600.css";
import "@fontsource/rubik/latin-800.css";
import "./hud.css";

/** Reused every call rather than allocated per frame -- see deriveHudState's docstring. */
const stateScratch = createHudStateScratch();

/**
 * The DOM-writing half of the HUD. Every decision lives in hudState.ts; this file only puts
 * strings and widths into elements, which is why it has no tests -- npm run smoke drives the real
 * browser and is the layer that notices if an element is wired to nothing.
 *
 * Laid out on image 08 (UI-SPEC section 2): health and ammo bottom-left, the scoreboard and flags
 * top-centre, and the club selector (H4) with its reload sweep (H5) and the power meter (H3)
 * bottom-right. The look is the title's Clubhouse Sunset stickers; see `hud.css`.
 */

export interface Hud {
  powerFill: HTMLElement;
  club: HTMLElement;
  status: HTMLElement;
  combat: HTMLElement;
  healthFill: HTMLElement;
  healthText: HTMLElement;
  ammoCount: HTMLElement;
  timer: HTMLElement;
  teamScore: HTMLElement;
  points: HTMLElement;
  zoneWarning: HTMLElement;
  /** One chip per capture flag, built here into `#hud-flags`, which ships empty. */
  flagChips: HTMLElement[];
  bleed: HTMLElement;
  mortar: HTMLElement;
  /** One card per club in `HUD_CLUBS` order, built here into `#hud-clubs`, which ships empty. */
  clubCards: HTMLElement[];
  clubdock: HTMLElement;
  /** Last club index drawn, so a swap can replay the card's pop. */
  lastClub: number;
}

export function readHud(): Hud | null {
  const ids = [
    "power-fill",
    "hud-club",
    "hud-status",
    "hud-combat",
    "health-fill",
    "health-text",
    "ammo-count",
    "hud-timer",
    "hud-team-score",
    "hud-points",
    "hud-zone-warning",
    "hud-flags",
    "hud-bleed",
    "hud-mortar",
    "hud-clubs",
    "hud-clubdock",
    "health-icon",
    "ammo-icon",
  ] as const;

  const found = ids.map((id) => document.getElementById(id));
  if (found.some((element) => element === null)) return null;
  const [
    powerFill,
    club,
    status,
    combat,
    healthFill,
    healthText,
    ammoCount,
    timer,
    teamScore,
    points,
    zoneWarning,
    flagRow,
    bleed,
    mortar,
    clubRow,
    clubdock,
    healthIcon,
    ammoIcon,
  ] = found as HTMLElement[];

  healthIcon!.innerHTML = HEART_SVG;
  ammoIcon!.innerHTML = BALL_SVG;
  clubRow!.replaceChildren();
  const clubCards: HTMLElement[] = [];
  for (let i = 0; i < HUD_CLUBS.length; i++) {
    const club = HUD_CLUBS[i]!;
    const card = document.createElement("div");
    card.className = "hud-clubcard";
    card.dataset.club = club;
    card.innerHTML =
      `<span class="hud-clubcard__key">${i + 1}</span>` +
      `<span class="hud-clubcard__icon">${CLUB_ICON_SVG[club]}</span>` +
      `<span class="hud-clubcard__name">${club.toUpperCase()}</span>` +
      `<span class="hud-clubcard__reload"></span>`;
    clubRow!.append(card);
    clubCards.push(card);
  }

  // The chips are made here, not in markup, so an empty row is all the page shows until the code
  // under test fills it (docs/TEST-AND-SPEC-PITFALLS.md §1, instances 5 and 6).
  flagRow!.replaceChildren();
  const flagChips: HTMLElement[] = [];
  for (let i = 0; i < HUD_FLAG_CHIPS; i++) {
    const chip = document.createElement("span");
    chip.className = "hud-flag";
    chip.hidden = true;
    flagRow!.append(chip);
    flagChips.push(chip);
  }

  return {
    powerFill: powerFill!,
    club: club!,
    status: status!,
    combat: combat!,
    healthFill: healthFill!,
    healthText: healthText!,
    ammoCount: ammoCount!,
    timer: timer!,
    teamScore: teamScore!,
    points: points!,
    zoneWarning: zoneWarning!,
    flagChips,
    bleed: bleed!,
    mortar: mortar!,
    clubCards,
    clubdock: clubdock!,
    lastClub: -1,
  };
}

export function drawHud(hud: Hud, source: HudSource): void {
  const state = stateScratch;
  deriveHudState(source, state);

  setHeight(hud.powerFill, state.charge01);
  setText(hud.club, state.clubText);
  drawClubs(hud, state.clubIndex, state.reload01);
  hud.clubdock.classList.toggle("charging", state.charge01 > 0);
  hud.clubdock.classList.toggle("flush", state.flushReady);
  hud.clubdock.classList.toggle("reloading", state.reload01 > 0);
  hud.healthFill.parentElement?.classList.toggle("low", state.healthFraction <= 0.3);
  setText(hud.status, state.status);
  setText(hud.timer, state.timerText);

  setText(hud.teamScore, state.teamScoreText);
  setText(hud.points, state.pointsText);
  setText(hud.zoneWarning, state.zoneWarning);
  for (let i = 0; i < hud.flagChips.length; i++) drawFlagChip(hud.flagChips[i]!, state.flags[i]!);
  setText(hud.bleed, state.bleedText);
  hud.bleed.classList.toggle("us", state.bleedingUs);
  if (hud.mortar.hidden === state.mortarReady) hud.mortar.hidden = !state.mortarReady;

  if (hud.combat.hidden) hud.combat.hidden = false;
  setWidth(hud.healthFill, state.healthFraction);
  setText(hud.healthText, state.healthText);
  setText(hud.ammoCount, state.ammoText);
}

/**
 * A chip is its letter, coloured by owner, with a fill that leans toward whoever is taking it.
 * The fill is a CSS custom property so the stylesheet decides how it is drawn.
 */
function drawFlagChip(chip: HTMLElement, flag: (typeof stateScratch.flags)[number]): void {
  if (chip.hidden === flag.shown) chip.hidden = !flag.shown;
  if (!flag.shown) return;
  setText(chip, flag.letter);
  if (chip.dataset.owner !== flag.owner) chip.dataset.owner = flag.owner;
  if (chip.dataset.lean !== flag.leanTo) chip.dataset.lean = flag.leanTo;
  chip.classList.toggle("contested", flag.contested);
  const lean = `${Math.round(flag.lean01 * 100)}%`;
  if (chip.style.getPropertyValue("--lean") !== lean) chip.style.setProperty("--lean", lean);
}

/**
 * The equipped card is raised and outlined; the reload is a shade over it that drains from the top,
 * set as a CSS custom property so the stylesheet decides how it is drawn.
 */
function drawClubs(hud: Hud, active: number, reload01: number): void {
  for (let i = 0; i < hud.clubCards.length; i++) {
    const card = hud.clubCards[i]!;
    const on = i === active;
    if (card.classList.contains("active") !== on) card.classList.toggle("active", on);
    const reload = on ? `${Math.round(reload01 * 100)}%` : "0%";
    if (card.style.getPropertyValue("--reload") !== reload) card.style.setProperty("--reload", reload);
  }
  if (hud.lastClub !== active) {
    const card = hud.clubCards[active];
    // Restart the swap pop: drop the class, force a style flush, add it back.
    if (card && hud.lastClub !== -1) {
      card.classList.remove("swapped");
      void card.offsetWidth;
      card.classList.add("swapped");
    }
    hud.lastClub = active;
  }
}

/** Guarded so an unchanged string does not dirty the DOM every frame at 60fps. */
function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

function setHeight(element: HTMLElement, fraction01: number): void {
  const height = `${Math.round(fraction01 * 100)}%`;
  if (element.style.height !== height) element.style.height = height;
}

function setWidth(element: HTMLElement, fraction01: number): void {
  const width = `${Math.round(fraction01 * 100)}%`;
  if (element.style.width !== width) element.style.width = width;
}
