import { ClubType } from "../physics/Ballistics";

/**
 * The HUD's icons, drawn as inline SVG in the title's sticker style: flat fills under a thick ink
 * outline. Inline rather than files, so there is nothing to fetch and nothing to 404. Colours are
 * `currentColor` where the stylesheet should decide (the card's state), literal where the object
 * has its own colour (steel, a grip, a heart).
 *
 * The club heads follow image 00's selector: the putter is a flat blade, the iron an angled face
 * with grooves, the driver a round wood.
 */

const INK = "#142018";
const STEEL = "#dfe6ec";
const STEEL_SHADE = "#9aa7b3";
const GRIP = "#2b2f36";

function club(head: string): string {
  return (
    `<svg viewBox="0 0 48 48" aria-hidden="true">` +
    // Shaft and grip, from the top right down to the hosel.
    `<line x1="38" y1="4" x2="20" y2="34" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>` +
    `<line x1="38" y1="4" x2="20" y2="34" stroke="${STEEL_SHADE}" stroke-width="2.5" stroke-linecap="round"/>` +
    `<line x1="38" y1="4" x2="33" y2="12.5" stroke="${GRIP}" stroke-width="5" stroke-linecap="round"/>` +
    head +
    `</svg>`
  );
}

export const CLUB_ICON_SVG: Readonly<Record<ClubType, string>> = {
  [ClubType.Putter]: club(
    `<rect x="7" y="32" width="22" height="9" rx="3" fill="${STEEL}" stroke="${INK}" stroke-width="3"/>` +
      `<line x1="12" y1="36.5" x2="24" y2="36.5" stroke="${STEEL_SHADE}" stroke-width="2" stroke-linecap="round"/>`,
  ),
  [ClubType.Iron]: club(
    `<path d="M21 31 L26 33 L22 44 Q12 45 6 41 L9 35 Z" fill="${STEEL}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
      `<path d="M11 38 L20 39 M12 41 L19 41.6" stroke="${STEEL_SHADE}" stroke-width="1.6" stroke-linecap="round"/>`,
  ),
  [ClubType.Driver]: club(
    `<path d="M22 31 Q30 33 27 41 Q22 46 10 44 Q3 42 5 36 Q8 30 22 31 Z" fill="#3b4652" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
      `<path d="M9 36 Q15 33 22 34" stroke="#7d8b99" stroke-width="2" fill="none" stroke-linecap="round"/>`,
  ),
};

export const HEART_SVG =
  `<svg viewBox="0 0 32 32" aria-hidden="true">` +
  `<path d="M16 28 C6 21 2 16 2 10.5 C2 6 5.5 3 9.5 3 C12.5 3 14.6 4.8 16 7 C17.4 4.8 19.5 3 22.5 3 C26.5 3 30 6 30 10.5 C30 16 26 21 16 28 Z" fill="#e8564a" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
  `<path d="M8 9 Q9 6.5 11.5 6.5" stroke="#ffd2cc" stroke-width="2.4" fill="none" stroke-linecap="round"/>` +
  `</svg>`;

export const BALL_SVG =
  `<svg viewBox="0 0 32 32" aria-hidden="true">` +
  `<circle cx="16" cy="16" r="12.5" fill="#fbfbf6" stroke="${INK}" stroke-width="3"/>` +
  `<circle cx="12" cy="12" r="1.5" fill="#c9cdc4"/><circle cx="18" cy="11" r="1.5" fill="#c9cdc4"/>` +
  `<circle cx="21" cy="16.5" r="1.5" fill="#c9cdc4"/><circle cx="15" cy="17" r="1.5" fill="#c9cdc4"/>` +
  `<circle cx="11" cy="20" r="1.5" fill="#c9cdc4"/><circle cx="18" cy="22" r="1.5" fill="#c9cdc4"/>` +
  `</svg>`;
