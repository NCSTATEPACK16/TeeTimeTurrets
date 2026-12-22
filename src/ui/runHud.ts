import { el } from "./dom";
import { toParText } from "./hudState";
import type { BannerFeed } from "./bannerFeed";
import { BossState } from "../sim/run/boss";
import { BOSS, CUP_S, MULLIGANS } from "../sim/run/runConfig";
import type { RunDirector, RunPhase } from "../sim/run/runDirector";
import "./run.css";

/**
 * The nine-hole run's own HUD, under the scoreboard: the hole, the wave, how many gophers are left and
 * the mulligans; the boss's bar, at the bottom so it never covers him; the cup shot's clock. It also calls the holes and waves out through
 * the match's banner. Reads the sim's run, writes nothing to it.
 */
export class RunHud {
  private readonly strip: HTMLElement;
  private readonly text = el("span");
  private readonly balls = el("span", { class: "run-strip__balls", title: "Mulligans" });
  private readonly boss: HTMLElement;
  private readonly bossFill = el("div", { class: "run-boss__fill" });
  private readonly prompt = el("div", { class: "run-prompt" });
  private phase: RunPhase | null = null;
  private wave = -1;

  /** `top` is the scoreboard's column; the boss's bar hangs off the whole HUD. */
  constructor(top: HTMLElement, hud: HTMLElement) {
    this.strip = el("div", { class: "run-strip" }, [this.text, this.balls]);
    this.boss = el("div", { class: "run-boss" }, [
      el("div", { class: "run-boss__name", text: "BIG GUS" }),
      el("div", { class: "run-boss__bar" }, [this.bossFill]),
    ]);
    this.boss.hidden = true;
    this.prompt.hidden = true;
    top.append(this.strip, this.prompt);
    hud.append(this.boss);
  }

  draw(run: RunDirector, banner: BannerFeed): void {
    const holes = run.routes.length;
    const waveText = run.phase === "intro" ? "GET READY" : `WAVE ${run.wave + 1}/${run.waves}  ·  ${run.enemiesLeft} LEFT`;
    set(this.text, `HOLE ${run.hole + 1} OF ${holes}  ·  ${run.phase === "fight" || run.phase === "intro" ? waveText : "CLEARED"}`);
    set(this.balls, "●".repeat(Math.max(0, run.mulligans)) + "○".repeat(Math.max(0, MULLIGANS - run.mulligans)));

    const bossUp = run.boss.up;
    if (this.boss.hidden === bossUp) this.boss.hidden = !bossUp;
    if (bossUp) {
      const width = `${Math.round((100 * run.boss.hp) / BOSS.hp)}%`;
      if (this.bossFill.style.width !== width) this.bossFill.style.width = width;
      this.boss.classList.toggle("dazed", run.boss.state === BossState.Dazed);
    }

    if (this.prompt.hidden === run.cupOpen) this.prompt.hidden = !run.cupOpen;
    if (run.cupOpen) set(this.prompt, `SINK IT FOR −1  ·  ${Math.ceil(Math.max(0, CUP_S - run.phaseAge))}`);

    if (run.phase !== this.phase) {
      this.phase = run.phase;
      if (run.phase === "intro") banner.push(`HOLE ${run.hole + 1}`, `PAR ${Math.round(run.route.spec.parS)} SECONDS  ·  YOU ARE ${toParText(run.toPar)}`);
      else if (run.phase === "cup") banner.push("CLEARED!", "SHOOT FOR THE PIN FROM OUTSIDE THE WHITE RING");
    }
    if (run.wave !== this.wave) {
      this.wave = run.wave;
      const wave = run.wave < 0 ? null : run.route.spec.waves[run.wave]!;
      if (wave?.boss) banner.push("BIG GUS", "DODGE THE SLAM, THEN LET HIM HAVE IT");
      else if (wave?.rival) banner.push("RIVAL CART", "HE SHOOTS BACK");
    }
  }

  dispose(): void {
    this.strip.remove();
    this.boss.remove();
    this.prompt.remove();
  }
}

function set(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}
