/**
 * A card over everything for the two moments the game would otherwise go quiet: a match being
 * built (several seconds on a tablet, with the title frozen behind it), and something failing.
 *
 * Before this, a match that failed to start left whatever the failure left: the title with nothing
 * happening, or, if the match screen threw part-way through `enter`, a black canvas. The iOS app
 * has no console to read without a Mac attached, so the error now goes on screen, where a tester
 * can read it out or photograph it.
 *
 * The card carries `match-overlay` so the pad menu navigator (`padMenuNavigator.ts`) keeps focus
 * inside it, and its one button is `data-pad-back`, so B presses it as well as A.
 */

export interface StatusAction {
  readonly label: string;
  readonly run: () => void;
}

/** One line for the card from whatever was thrown, with the first stack frames when there are any. */
export function describeError(error: unknown): string {
  if (error instanceof Error) {
    const stack = (error.stack ?? "").split("\n").filter((line) => line.trim() !== "");
    // Safari's stack has no "Error: message" header line; V8's does. Keep the message once.
    const frames = stack.filter((line) => !line.includes(error.message)).slice(0, 4);
    return [`${error.name}: ${error.message}`, ...frames].join("\n");
  }
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

export class StatusCard {
  private readonly root: HTMLElement;
  private card: HTMLElement | null = null;

  constructor(root: HTMLElement = document.body) {
    this.root = root;
  }

  get visible(): boolean {
    return this.card !== null;
  }

  /** A card with no button: the game is busy and says so. */
  busy(title: string, note: string): void {
    this.show(title, note, null, null);
  }

  /** A failure, its detail in monospace so a stack stays readable, and one way on. */
  error(title: string, detail: string, action: StatusAction): void {
    this.show(title, "", detail, action);
  }

  hide(): void {
    this.card?.remove();
    this.card = null;
  }

  private show(title: string, note: string, detail: string | null, action: StatusAction | null): void {
    this.hide();
    const card = document.createElement("div");
    card.className = "screen screen--scrim match-overlay status-card";
    card.setAttribute("role", action ? "alertdialog" : "status");
    const panel = document.createElement("div");
    panel.className = "panel match-overlay__panel";
    const h = document.createElement("h1");
    h.className = "match-overlay__title";
    h.textContent = title;
    panel.append(h);
    if (note) {
      const p = document.createElement("p");
      p.className = "match-overlay__note";
      p.textContent = note;
      panel.append(p);
    }
    if (detail) {
      const pre = document.createElement("pre");
      pre.className = "status-card__detail";
      pre.textContent = detail;
      panel.append(pre);
    }
    if (action) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn--primary btn--wide";
      button.dataset.padBack = "";
      button.textContent = action.label;
      button.addEventListener("click", () => {
        this.hide();
        action.run();
      });
      panel.append(button);
      queueMicrotask(() => button.focus());
    }
    card.append(panel);
    this.root.append(card);
    this.card = card;
  }
}

/** Resolves after the browser has painted what is on screen now: two animation frames. */
export function nextPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}
