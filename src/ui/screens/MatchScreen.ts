import * as THREE from "three";
import type { QualityPreset } from "../../render/quality";
import { MatchInput } from "../../input/MatchInput";
import { aimAssistScale, aimFeel } from "../../input/aimAssist";
import type { AssistTarget, FeelLead } from "../../input/aimAssist";
import { createLeadView } from "../../render/leadView";
import { aimMiss } from "../../sim/assist";
import { aimsRange } from "../../sim/cannon";
import { AssistHud } from "../assistHud";
import { RenderScene } from "../../render/scene";
import type { ArenaSource, FrameView } from "../../render/scene";
import { CLUB_STATS, ClubType as Club } from "../../physics/Ballistics";
import { CART_TUNING } from "../../sim/entities/Cart";
import type { ClubType } from "../../physics/Ballistics";
import { FIXED_DT, POOL_TRANSFORM_STRIDE, Sim, TRANSFORM_STRIDE, createPreviewBuffer } from "../../sim/world";
import type { CartTransform } from "../../sim/world";
import type { SimEventCursor, SimEventKind } from "../../sim/events";
import { drawHud, readHud } from "../hud";
import type { Hud } from "../hud";
import { drawBanner, readBanner } from "../banner";
import type { BannerDom } from "../banner";
import { BannerFeed, createBannerView } from "../bannerFeed";
import type { BannerSource } from "../bannerFeed";
import { HitMarkers } from "../hitMarkers";
import type { MarkerKind } from "../hitMarkers";
import { KillFeed, drawKillFeed } from "../killFeed";
import { DamageIndicators, FLUSH_LABEL, damageScreenAngle, hitLabel, killLabel, lowHpIntensity } from "../hitFeedback";
import { gameAudio } from "../../audio/audioEngine";
import { cueFor, heartbeatInterval } from "../../audio/audioDirector";
import { PauseState } from "../pauseState";
import { CourseMap } from "../courseMap";
import type { MapMarker } from "../courseMap";
import { MiniMap } from "../miniMap";
import { gopherLabel } from "../hitFeedback";
import { RunHud } from "../runHud";
import { buildRunPick } from "../runPick";
import { BossState } from "../../sim/run/boss";
import { CRITTER_CAPACITY, CritterState } from "../../sim/run/critters";

/** `MapMarker` with its fields writable, for the reused pool behind the maps' marker list. */
type MutableMarker = { -readonly [K in keyof MapMarker]-?: NonNullable<MapMarker[K]> };
import { courseMapHoles, nearestHoleNumber } from "../courseMapHoles";
import { NO_KILLER, teamOf } from "../../sim/matchConfig";
import type { Settings } from "../../app/settings";
import { buildSettingsPanel } from "../settingsPanel";
import { el } from "../dom";
import { Nameplates } from "../nameplates";
import { plateTeamOf } from "../plateState";
import type { PlateTeam } from "../plateState";
import type { HeightSampler } from "../../sim/lineOfSight";
import { Sightlines } from "../sightlines";
import { CountdownDisplay, countdownBeat } from "../countdown";
import type { CountdownBeat } from "../countdown";
import { StreakTracker } from "../streaks";
import { FLAG_LETTERS, flagBanner } from "../flagBanners";
import { NO_TEAM } from "../../sim/flags";
import { MAX_BARRAGES, MORTAR_BALLS, MORTAR_BALL_GAP_S, MORTAR_SPREAD_M, MORTAR_TELEGRAPH_S } from "../../sim/mortar";
import { musicIntensity } from "../../audio/music";
import type { Screen } from "../../app/ScreenManager";

/**
 * One arena match on screen: sim, scene, input, HUD, nameplates, banners and hit markers, with a
 * lifetime. The Sim is created before `enter()` because `Sim.create` is async and the screen
 * lifecycle is not; `main.ts` awaits it and hands over a live one. `exit()` is the single place
 * that gives everything back.
 */

export interface MatchScreenOptions {
  readonly renderer: THREE.WebGLRenderer;
  readonly sim: Sim;
  readonly arena: ArenaSource;
  readonly hudRoot: HTMLElement;
  readonly nameplateRoot: HTMLElement;
  /** Called once, when the match clock runs out. Drives the transition to `MatchResultsScreen`. */
  readonly onMatchOver: () => void;
  /** Where the pause menu and the controls card are mounted. */
  readonly overlayRoot: HTMLElement;
  readonly settings: Settings;
  /** A setting changed in the pause menu, or the controls card was dismissed: apply and save. */
  readonly onSettingsChange: (next: Settings) => void;
  /** MAIN MENU from the pause menu. */
  readonly onQuit: () => void;
  /** The graphics preset this match is drawn at. A change in the pause menu applies next match. */
  readonly quality?: QualityPreset;
  /** The player's equipped paint and skin, as slot colours (Stage 8). Absent: the graph's defaults. */
  readonly playerLook?: Readonly<Record<string, number>>;
}

export class MatchScreen implements Screen {
  private readonly options: MatchScreenOptions;
  private render: RenderScene | null = null;
  private input: MatchInput | null = null;
  private nameplates: Nameplates | null = null;
  private hud: Hud | null = null;
  /** UI-SPEC H12. Optional: if index.html has no #event-banner the match still runs without it. */
  private banner: BannerDom | null = null;
  private bannerFeed = new BannerFeed();
  private readonly bannerView = createBannerView();
  /** Reused each frame so the banner update allocates nothing in the render loop. */
  private readonly bannerSourceScratch = {
    playerInWater: false,
    playerDead: false,
    playerKills: 0,
  };
  /** Wall-clock ms of the last banner update, for a frame-rate-independent fade. */
  private lastBannerMs = 0;
  /** UI-SPEC H11. Optional like the banner; the match runs without #hit-markers. */
  private hitMarkers: HitMarkers | null = null;
  /** This screen's place in `Sim.events`, so each event is handled exactly once however many
   *  ticks ran since the last frame. Made on `enter`, which starts it at the present. */
  private eventCursor: SimEventCursor | null = null;
  private readonly hitScreenScratch = { x: 0, y: 0 };
  /** Optional like the banner; the match runs without #kill-feed. */
  private killFeedRoot: HTMLElement | null = null;
  private killFeed = new KillFeed();
  private killFeedDrawn = -1;
  /** Damage-direction flashes (#damage-indicators) and the low-HP vignette (#low-hp). Optional. */
  private readonly damageIndicators = new DamageIndicators();
  /** Where the player hears from, refreshed each frame for `cueFor`. */
  private readonly listener = { x: 0, z: 0, yaw: 0 };
  /** Seconds since the last low-health heartbeat. */
  private sinceHeartbeat = 0;
  /** Frozen or running, and which card is up. The sim is not stepped while paused. */
  private pause = new PauseState({ showControls: false });
  private settings: Settings | null = null;
  private overlay: HTMLElement | null = null;
  private overlayPanel = "";
  /** The nine-hole run: its HUD strip, the upgrade cards while they are up, and what was last seen. */
  private runHud: RunHud | null = null;
  private pickCards: HTMLElement | null = null;
  private runArrivals = 0;
  private bossState: BossState = BossState.Out;
  /** 1, 2 and 3 take a card. Caught before the match input, where they would also change club. */
  private readonly onPickKey = (event: KeyboardEvent): void => {
    const slot = PICK_KEYS.indexOf(event.code);
    if (slot < 0 || this.pickCards === null || this.pause.paused) return;
    event.stopPropagation();
    if (!event.repeat) this.takePick(slot);
  };
  /** The `M` map: closed, framed on the hole you are on, or the whole course. */
  private courseMap: CourseMap | null = null;
  private miniMap: MiniMap | null = null;
  private readonly mapMarkers: MapMarker[] = [];
  /** Marker objects reused frame to frame: the minimap draws every frame, and must not allocate. */
  private readonly markerPool: MutableMarker[] = [];
  private markersUsed = 0;
  /** The pre-match countdown (#countdown). */
  private countdown = new CountdownDisplay(null);
  private readonly beatScratch: CountdownBeat = { label: "", beat: 0 };
  private streaks = new StreakTracker();
  /** Scratch for `flagBanner`: each side's flags at the moment an event is read. */
  private readonly flagsHeld = { us: 0, them: 0 };
  /**
   * Mortars on their way, for the map marker and the INCOMING warning: where each lands, until
   * when (in this screen's elapsed seconds), and whether the player has been warned of it.
   */
  private readonly incoming = Array.from({ length: MAX_BARRAGES }, () => ({ x: 0, z: 0, until: -Infinity, warned: false }));
  private incomingNext = 0;
  /** Set once the final-30 banner has fired this match. */
  private finalStretch = false;
  /**
   * Fixed ticks still to hold the sim for, after a kill or a heavy hit. The sim is tick-driven, so
   * a held tick is a delayed tick, not a skipped one: the match plays out the same, a beat later.
   * Every cart freezes together, which is what makes the stop read as an impact.
   */
  private hitstopTicks = 0;
  /** Sim seconds of the most recent kills by anyone, newest overwriting oldest: the music's heat. */
  private readonly killTimes = new Float64Array(RECENT_KILL_SLOTS).fill(-Infinity);
  private killSlot = 0;
  private readonly intensityScratch = { recentKills: 0, remaining: 0, live: false };
  /** The white impact veil (#impact-flash) and its current strength, faded each frame. */
  private impactFlash: HTMLElement | null = null;
  private flash = 0;
  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat) return;
    if (event.code === "KeyH") this.honk();
    else if (event.code === "KeyM") this.cycleMap();
    else if (event.code === "Escape") this.escape();
  };

  /** H, or the pad's horn button. */
  private honk(): void {
    if (!this.pause.paused) gameAudio.play(HONK);
  }

  /** M, or the pad's Select. */
  private cycleMap(): void {
    if (!this.pause.paused) this.courseMap?.cycle();
  }

  /** Esc, or the pad's Start: closes an open map before it pauses anything. */
  private escape(): void {
    if (this.courseMap?.visible) {
      this.courseMap.close();
      return;
    }
    this.pause.escape(this.options.sim.matchOver);
    this.syncPause();
  }

  /**
   * The aim help's feel for this tick (`aimAssist.ts`'s `aimFeel`), written into the input. On
   * Scratch, the pad's slowdown on the enemies the player can see: the nameplates' sight lines
   * (`lastSeenAtMs`), so an enemy behind a ridge never pulls the aim, measured from the turret's yaw.
   * On Bogey, the slowdown and the pad's pull near the focus's lead (`Sim.assist`, as of last tick).
   * Render-side only; it changes how fast the aim moves, nothing the sim keeps.
   */
  private aimFeel(sim: Sim, input: MatchInput): void {
    let padScale = 1;
    if (sim.handicap === "scratch") {
      const now = performance.now();
      const targets = this.assistTargets;
      for (let i = 0; i < targets.length; i++) {
        const bot = sim.bots[i]!;
        const t = targets[i]!;
        const seen = this.lastSeenAtMs[i];
        t.x = bot.position.x;
        t.z = bot.position.z;
        t.eligible = teamOf(i + 1) !== teamOf(0) && !bot.dead && seen !== undefined && now - seen < ASSIST_SEEN_MS;
      }
      const me = sim.cart.position;
      padScale = aimAssistScale(sim.cart.turretYaw, me.x, me.z, targets, targets.length);
    }
    const cart = sim.cart;
    const lead = sim.assist.lead;
    const feel = this.feelLead;
    feel.has = sim.assist.focus !== NO_KILLER && lead.ok && lead.club === cart.equippedClub;
    if (feel.has) {
      feel.miss = aimMiss(cart, lead.x, lead.z);
      feel.turn = Math.atan2(Math.sin(lead.yaw - cart.turretYaw), Math.cos(lead.yaw - cart.turretYaw));
      feel.range = aimsRange(cart.equippedClub) ? lead.range - cart.aimRange : 0;
    }
    aimFeel(sim.handicap, padScale, feel, input.feel);
  }

  /** The pad's match-screen buttons, read once a tick whether or not the match is paused. */
  private readPadButtons(input: MatchInput): void {
    const edges = input.menuEdges();
    if (edges.horn) this.honk();
    if (edges.map) this.cycleMap();
    if (edges.pause) this.escape();
  }
  private readonly onPointerLockChange = (): void => {
    if (document.pointerLockElement !== null) return;
    // The upgrade cards let the mouse go themselves; that is not a player leaving.
    if (this.options.sim.run?.phase === "pick") return;
    this.pause.pointerLockLost(this.options.sim.matchOver, this.input?.active ?? "keyboard");
    this.syncPause();
  };
  private damageRoot: HTMLElement | null = null;
  private lowHp: HTMLElement | null = null;
  private view: FrameView | null = null;
  /** Guards `onMatchOver`: called once. */
  private matchOverReported = false;
  /**
   * Sim time since this screen was entered, for the renderer's cosmetic cycles. Accumulated from
   * the fixed step rather than sampled from a wall clock, so the scene gate is reproducible.
   */
  private elapsedSeconds = 0;
  /**
   * Wall-clock milliseconds at which each bot was last in line of sight, indexed by bot. Drives
   * the enemy plate's fade-out; an index that has never been seen is simply absent. A wall clock on
   * purpose: this is a presentation fade and need not be reproducible frame-for-frame.
   */
  private readonly lastSeenAtMs: number[] = [];
  /** One per bot, refilled each tick for pad aim assist. Grown once per match in `enter`. */
  private readonly assistTargets: AssistTarget[] = [];
  /** The focus's lead as `aimFeel` reads it, rewritten every tick. */
  private readonly feelLead: FeelLead = { has: false, miss: 0, turn: 0, range: 0 };
  /** The aim help's tag, lock box and caddie toast (`assistHud.ts`). */
  private assistHud: AssistHud | null = null;
  /** When each enemy plate walks its sight line, and what it found: see `sightlines.ts`. */
  private sightlines = new Sightlines(0);
  /** Wall-clock time of the last drawn frame, for `FrameView.frameSeconds`. */
  private lastDrawMs = 0;

  constructor(options: MatchScreenOptions) {
    this.options = options;
  }

  enter(): void {
    gameAudio.menuMusicStop();
    const { renderer, sim, hudRoot, nameplateRoot, arena } = this.options;

    // Target Range draws its gophers and no capture flags.
    const sceneArena = sim.gophers
      ? { ...arena, burrows: sim.gophers.burrows }
      : sim.run
        ? { ...arena, run: sim.run }
        : arena;
    this.render = new RenderScene(renderer, sceneArena, sim.bots.length, this.options.quality);
    if (this.options.playerLook) this.render.setPlayerLook(this.options.playerLook);
    this.render.onPropKnock = (x, z) => {
      const d = Math.hypot(x - sim.cart.position.x, z - sim.cart.position.z);
      if (d < CLATTER_RANGE_M) gameAudio.play({ cue: "clatter", gain: 1 - d / CLATTER_RANGE_M, pan: 0 });
    };
    this.render.battle.onBoom = (gain, pan) => {
      if (!this.pause.paused) gameAudio.play({ cue: "boom", gain, pan });
    };
    this.nameplates = new Nameplates(
      nameplateRoot,
      sim.bots.map((_, i) => `BOT ${i + 1}`),
      // Bot i is rig i + 1; the player is rig 0.
      sim.bots.map((_, i) => plateTeamOf(i + 1, 0)),
    );
    this.lastSeenAtMs.length = 0;
    this.assistTargets.length = 0;
    for (let i = 0; i < sim.bots.length; i++) this.assistTargets.push({ x: 0, z: 0, eligible: false });
    this.sightlines = new Sightlines(sim.bots.length, sim.obstacles);
    this.input = new MatchInput(renderer.domElement);
    this.settings = { ...this.options.settings };
    this.input.sensitivity = this.settings.sensitivity;
    this.pause = new PauseState({ showControls: !this.settings.seenControls });
    // The holes are sampled on first open (courseMapHoles), not here: most matches never open it.
    this.courseMap = new CourseMap(nameplateRoot, () => courseMapHoles(arena));
    this.miniMap = new MiniMap(nameplateRoot, () => courseMapHoles(arena));
    this.assistHud = new AssistHud(nameplateRoot);
    this.overlayPanel = "";
    window.addEventListener("keydown", this.onKeyDown);
    document.addEventListener("pointerlockchange", this.onPointerLockChange);
    this.syncPause();
    this.hud = readHud();
    if (!this.hud) throw new Error("expected the #hud elements in index.html");
    hudRoot.hidden = false;
    this.runHud = sim.run ? new RunHud(document.getElementById("hud-top") ?? hudRoot, hudRoot) : null;
    this.runArrivals = sim.run?.arrivals ?? 0;
    this.bossState = BossState.Out;
    // Optional polish -- a missing #event-banner leaves `banner` null and the match runs without it.
    this.banner = readBanner();
    this.bannerFeed = new BannerFeed();
    this.lastBannerMs = performance.now();
    const hitRoot = document.getElementById("hit-markers");
    this.hitMarkers = hitRoot ? new HitMarkers(hitRoot) : null;
    this.eventCursor = sim.events.cursor();
    this.killFeedRoot = document.getElementById("kill-feed");
    this.killFeed = new KillFeed();
    this.killFeedDrawn = -1;
    this.damageRoot = document.getElementById("damage-indicators");
    this.lowHp = document.getElementById("low-hp");
    this.damageIndicators.clear();
    this.matchOverReported = false;
    this.countdown = new CountdownDisplay(document.getElementById("countdown"));
    this.streaks = new StreakTracker();
    for (const slot of this.incoming) slot.until = -Infinity;
    this.finalStretch = false;
    this.hitstopTicks = 0;
    this.killTimes.fill(-Infinity);
    this.impactFlash = document.getElementById("impact-flash");
    this.flash = 0;

    // Rebuilt per entry rather than per frame: GameLoop's callbacks are covered by the AGENTS.md
    // no-allocation rule just as the fixed step is.
    this.view = {
      cart: cloneCart(sim.currentCart),
      charge01: 0,
      reload01: 1,
      club: sim.cart.equippedClub,
      turretLoaded: sim.cart.ammo > 0,
      poolTransforms: new Float32Array(sim.currentPoolTransforms.length),
      botCarts: sim.currentBotCarts.map(cloneCart),
      elapsedSeconds: 0,
      frameSeconds: 0,
      aimArc: createPreviewBuffer(),
      aimArcCount: 0,
      playerDead: sim.cart.dead,
      botDead: sim.bots.map((b) => b.dead),
      botReload01: sim.bots.map(() => 1),
      botLoaded: sim.bots.map(() => false),
      speed01: 0,
      pickupCharged: sim.pickups.map(() => true),
      // The sim's own array, read in place: a frame never copies it, and the render only reads it.
      flagOwners: sim.captures.owner,
      gophers: sim.gophers ?? undefined,
      run: sim.run ?? undefined,
      shields: [sim.cart, ...sim.bots].map(() => 0),
      lead: createLeadView(),
    };
    this.lastDrawMs = performance.now();
  }

  step(): void {
    const { sim } = this.options;
    if (!this.input) return;
    if (this.hitstopTicks > 0 && !this.pause.paused) {
      // Held, not sampled: a press or a mouse move made during the stop lands on the next tick. The
      // pad is not even read, so its presses stay presses until then too.
      this.hitstopTicks--;
      return;
    }
    this.input.poll();
    this.readPadButtons(this.input);
    if (this.pause.paused) {
      // Frozen: nothing advances, and keys pressed meanwhile are not replayed on resume.
      this.input.endTick();
      return;
    }
    this.input.club = sim.cart.equippedClub;
    this.aimFeel(sim, this.input);
    sim.step(this.input.sample());
    this.input.endTick();
    this.elapsedSeconds += FIXED_DT;
    if (sim.run?.phase === "pick" && this.pickCards === null) this.showPick(sim);

    if (!this.matchOverReported && sim.matchOver) {
      this.matchOverReported = true;
      this.options.onMatchOver();
    }
  }

  draw(alpha: number): void {
    const { sim } = this.options;
    const view = this.view;
    if (!view || !this.render || !this.hud || !this.nameplates) return;

    interpolateCart(sim.previousCart, sim.currentCart, alpha, view.cart);
    for (let i = 0; i < view.botCarts.length; i++) {
      interpolateCart(sim.previousBotCarts[i]!, sim.currentBotCarts[i]!, alpha, view.botCarts[i]!);
    }
    view.charge01 = sim.cart.charge;
    view.flushReady = sim.cart.flushReady;
    view.club = sim.cart.equippedClub;
    // Derived rather than stored, so the cannon's kick cannot drift from the reload it is animating.
    // A club swap deliberately does not clear the reload, so read the club here too, not a cache.
    view.reload01 = reloadFraction(sim.cart.reloadRemaining, sim.cart.equippedClub);
    view.turretLoaded = sim.cart.ammo > 0;
    view.playerDead = sim.cart.dead;
    view.speed01 = sim.cart.speed / CART_TUNING.topSpeed;
    for (let i = 0; i < view.botDead.length; i++) {
      const bot = sim.bots[i]!;
      view.botDead[i] = bot.dead;
      view.botReload01![i] = reloadFraction(bot.reloadRemaining, bot.equippedClub);
      view.botLoaded![i] = bot.ammo > 0;
    }
    const charged = view.pickupCharged!;
    for (let i = 0; i < charged.length; i++) charged[i] = sim.pickupCharged(i);
    const shields = view.shields!;
    shields[0] = sim.cart.shield;
    for (let i = 0; i < sim.bots.length; i++) shields[i + 1] = sim.bots[i]!.shield;
    view.elapsedSeconds = this.elapsedSeconds;
    const now = performance.now();
    // Capped, so a frame after the tab was hidden does not snap the camera across the course.
    view.frameSeconds = Math.min((now - this.lastDrawMs) / 1000, MAX_FRAME_SECONDS);
    this.lastDrawMs = now;
    view.alpha = alpha;
    if (sim.run && sim.run.arrivals !== this.runArrivals) {
      this.runArrivals = sim.run.arrivals;
      this.render.cutToCart();
    }
    // The arc of the shot the cannon would fire now, out to the landing ring the player has set, so
    // the player aims where the ball comes down. Nothing while dead: there is no turret to aim.
    view.aimArcCount = sim.cart.dead ? 0 : sim.previewTrajectory(sim.cart.aimPower, sim.cart.turretYaw, view.aimArc);
    interpolateTransforms(
      sim.previousPoolTransforms,
      sim.currentPoolTransforms,
      alpha,
      view.poolTransforms,
      POOL_TRANSFORM_STRIDE,
    );

    // The aim help's lead ring and path dots, on the course with the arc.
    if (this.assistHud && view.lead) this.assistHud.fillLead(sim, view.lead);
    this.render.draw(view);
    if (this.assistHud && view.lead) this.assistHud.draw(sim, this.render, view.lead, this.elapsedSeconds);
    this.drawNameplates();
    this.drainEvents(sim);
    this.drawCourseMap();
    drawHud(this.hud, sim);
    if (sim.run && this.runHud) {
      this.runHud.draw(sim.run, this.bannerFeed);
      this.feelBoss(sim);
    }
    this.updateBanner(sim);
  }

  /** The boss's landings are felt: a boom, a shake that fades with distance, and dirt. */
  private feelBoss(sim: Sim): void {
    const boss = sim.run!.boss;
    if (boss.state === this.bossState) return;
    this.bossState = boss.state;
    if (boss.state === BossState.Dazed) {
      const d = Math.hypot(boss.x - sim.cart.position.x, boss.z - sim.cart.position.z);
      this.render?.trauma.add(Math.max(0.15, 0.7 - d / 60));
      this.render?.effects.ram(boss.x, boss.y + 0.5, boss.z);
      gameAudio.play({ cue: "boom", gain: 1, pan: 0 });
    } else if (boss.state === BossState.Down) {
      this.hitstop(HITSTOP_BOSS_TICKS, FLASH_KILL);
      this.render?.trauma.add(TRAUMA_DEATH);
      gameAudio.play(STINGER);
    }
  }

  /** The hole is cleared: three upgrades, and the mouse let go so one can be clicked. */
  private showPick(sim: Sim): void {
    this.pickCards = buildRunPick(sim.run!, (slot) => this.takePick(slot));
    this.options.overlayRoot.appendChild(this.pickCards);
    window.addEventListener("keydown", this.onPickKey, { capture: true });
    if (document.pointerLockElement !== null) document.exitPointerLock();
  }

  private takePick(slot: number): void {
    const { sim } = this.options;
    const run = sim.run;
    if (run === null || this.pause.paused) return;
    run.pick(sim, slot);
    if (run.phase === "pick") return;
    this.hidePick();
    if (this.input?.active === "keyboard") this.input.lockPointer();
  }

  private hidePick(): void {
    this.pickCards?.remove();
    this.pickCards = null;
    window.removeEventListener("keydown", this.onPickKey, { capture: true });
  }

  /** The live scene, for the dev console hook and the smoke harness. */
  get scene(): RenderScene | null {
    return this.render;
  }

  /** Renders one frame without advancing anything -- the results screen's backdrop. */
  drawStill(): void {
    if (!this.view || !this.render) return;
    this.view.frameSeconds = 0;
    this.render.draw(this.view);
  }

  exit(): void {
    this.options.hudRoot.hidden = true;
    this.hidePick();
    this.runHud?.dispose();
    this.runHud = null;
    // #hud-combat is a sibling of #hud, not a child, so hiding the HUD root leaves the health
    // and ammo cards lit over whatever screen comes next.
    if (this.hud) this.hud.combat.hidden = true;
    if (this.banner) this.banner.root.hidden = true;
    this.countdown.hide();
    this.hud?.timer.classList.remove("final");
    if (this.impactFlash) this.impactFlash.style.opacity = "0";
    this.impactFlash = null;
    gameAudio.engineStop();
    gameAudio.musicStop();
    window.removeEventListener("keydown", this.onKeyDown);
    document.removeEventListener("pointerlockchange", this.onPointerLockChange);
    this.overlay?.remove();
    this.overlay = null;
    this.courseMap?.dispose();
    this.courseMap = null;
    this.miniMap?.dispose();
    this.miniMap = null;
    this.assistHud?.dispose();
    this.assistHud = null;
    this.killFeedRoot?.replaceChildren();
    this.killFeedRoot = null;
    this.damageRoot?.replaceChildren();
    this.damageRoot = null;
    if (this.lowHp) this.lowHp.style.opacity = "0";
    this.lowHp = null;
    this.hitMarkers?.dispose();
    this.hitMarkers = null;
    this.input?.dispose();
    this.input = null;
    this.nameplates?.dispose();
    this.nameplates = null;
    this.render?.dispose();
    this.render = null;
    this.view = null;
    this.hud = null;
  }

  /**
   * Feeds public sim events to the banner and writes the current one to the DOM. The fade is timed
   * off a wall clock so it looks the same at any frame rate.
   */
  private updateBanner(sim: Sim): void {
    const now = performance.now();
    const dt = Math.max(0, (now - this.lastBannerMs) / 1000);
    this.lastBannerMs = now;

    const source: BannerSource = this.bannerSourceScratch;
    this.bannerSourceScratch.playerInWater = sim.cart.wasInWater;
    this.bannerSourceScratch.playerDead = sim.cart.dead;
    this.bannerSourceScratch.playerKills = sim.run ? 0 : sim.match.pointsFor(0);
    this.updatePacing(sim);

    this.bannerFeed.update(source, dt);
    this.bannerFeed.view(this.bannerView);
    if (this.banner) drawBanner(this.banner, this.bannerView);

    this.killFeed.update(dt);
    if (this.killFeedRoot) this.killFeedDrawn = drawKillFeed(this.killFeedRoot, this.killFeed, this.killFeedDrawn);

    this.damageIndicators.update(dt);
    if (this.damageRoot) drawDamageIndicators(this.damageRoot, this.damageIndicators);
    const lowHp = lowHpIntensity(sim.cart.health.hp, sim.cart.health.max);
    if (this.lowHp) {
      const opacity = lowHp.toFixed(2);
      if (this.lowHp.style.opacity !== opacity) this.lowHp.style.opacity = opacity;
    }
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * FLASH_FADE_PER_S);
      if (this.impactFlash) this.impactFlash.style.opacity = this.flash > 0 ? this.flash.toFixed(2) : "0";
    }

    // Sound that follows state rather than events: the motor, and the heartbeat at low health.
    if (sim.matchOver || sim.cart.dead || this.pause.paused) gameAudio.engineStop();
    else gameAudio.engine(sim.cart.speed / CART_TUNING.topSpeed);
    if (!this.pause.paused) this.sinceHeartbeat += dt;
    if (!sim.matchOver && !this.pause.paused && this.sinceHeartbeat >= heartbeatInterval(lowHp)) {
      this.sinceHeartbeat = 0;
      gameAudio.heartbeat(lowHp);
    }
  }

  /**
   * Everything that reacts to the match reads `Sim.events` here, once per frame: each event since
   * the last frame, exactly once, however many ticks ran in between. Runs after `render.draw`, so
   * the camera `projectToScreen` reads is this frame's.
   */
  private drainEvents(sim: Sim): void {
    const cursor = this.eventCursor;
    if (!cursor) return;
    const log = sim.events;
    this.listener.x = sim.cart.position.x;
    this.listener.z = sim.cart.position.z;
    this.listener.yaw = sim.cart.turretYaw;
    for (let s = cursor.begin(); s < log.total; s++) {
      const e = log.at(s)!;
      const cue = cueFor(e, this.listener);
      if (cue) gameAudio.play(cue);
      if (e.kind === "kill") {
        this.killFeed.onKill(e.actor, e.target);
        // `killCart` pushes a `mortarEarned` straight after the kill that earned it.
        const next = log.at(s + 1);
        const earned = next !== null && next.kind === "mortarEarned" && next.actor === 0;
        this.onKillPacing(e.actor, e.target, e.tick, earned);
      }
      if (e.kind === "caddie" && e.actor === 0) this.assistHud?.caddie(e, this.elapsedSeconds, this.input?.active === "pad");
      if (e.kind === "mortarCalled") {
        this.render?.mortarRings.show(e.x, e.y, e.z, this.elapsedSeconds);
        const slot = this.incoming[this.incomingNext]!;
        this.incomingNext = (this.incomingNext + 1) % this.incoming.length;
        slot.x = e.x;
        slot.z = e.z;
        slot.until = this.elapsedSeconds + MORTAR_TELEGRAPH_S + (MORTAR_BALLS - 1) * MORTAR_BALL_GAP_S;
        slot.warned = false;
      }
      if (e.kind === "flagCaptured" || e.kind === "flagNeutral") {
        const held = this.flagsHeld;
        held.us = sim.captures.ownedBy(teamOf(0));
        held.them = sim.captures.ownedBy(1 - teamOf(0));
        const banner = flagBanner(e.kind, e.target, e.amount, held);
        if (banner) this.bannerFeed.push(banner.headline, banner.consequence);
      }
      if (e.target === 0 && (e.kind === "hit" || e.kind === "ram")) this.hitstop(HITSTOP_HURT_TICKS, FLASH_HURT);
      this.playEffect(e.kind, e.x, e.y, e.z);
      this.addTrauma(sim, e.kind, e.actor, e.target, e.club, e.x, e.z);
      // Markers are the player's feedback: the player's own hits, rams, kills and flushed shots,
      // nobody else's. A hit's number is the health it knocked off.
      if (e.actor === 0) {
        if (e.kind === "gopher") {
          const label = sim.run ? (e.target >= 0 ? "BONK!" : e.amount > 1 ? "TIMBER!" : "SUNK IT!") : gopherLabel(e.amount);
          this.spawnHitMarker(e.amount > 1 || label === "SUNK IT!" ? "kill" : "hit", label, e.x, e.y, e.z);
        }
        if (e.kind === "hit" || e.kind === "ram") this.spawnHitMarker("hit", hitLabel(e.kind, e.amount, e.club, e.splash), e.x, e.y, e.z);
        else if (e.kind === "kill") this.spawnHitMarker("kill", killLabel(), e.x, e.y, e.z);
        else if (e.kind === "shot" && e.amount > 0) this.spawnHitMarker("flush", FLUSH_LABEL, e.x, e.y, e.z);
      }
      // A gopher's hit is stamped where it came from: it has no cart to point at.
      if (sim.run && e.target === 0 && e.kind === "hit" && e.actor < 0) {
        const me = sim.cart.position;
        this.damageIndicators.add(damageScreenAngle(e.x, e.z, me.x, me.z, sim.cart.turretYaw));
      }
      // The player was hurt: flash the side it came from, pointing at the cart that did it.
      if (e.target === 0 && (e.kind === "hit" || e.kind === "ram") && e.actor > 0) {
        const from = sim.currentBotCarts[e.actor - 1];
        if (from) {
          const me = sim.cart.position;
          this.damageIndicators.add(damageScreenAngle(from.position.x, from.position.z, me.x, me.z, sim.cart.turretYaw));
        }
      }
    }
    cursor.end();
    this.warnIncoming(sim);
  }

  /** `INCOMING! / MOVE` once per barrage, the first frame the player's cart is inside its ring. */
  private warnIncoming(sim: Sim): void {
    if (sim.cart.dead) return;
    const me = sim.cart.position;
    for (const slot of this.incoming) {
      if (slot.warned || this.elapsedSeconds > slot.until) continue;
      if (Math.hypot(me.x - slot.x, me.z - slot.z) > MORTAR_SPREAD_M) continue;
      slot.warned = true;
      this.bannerFeed.push("INCOMING!", "MOVE");
    }
  }

  /**
   * The match's tempo cues that follow the clock rather than events: the countdown beats and their
   * beeps and horn, and the one-off final-30 warning.
   */
  private updatePacing(sim: Sim): void {
    const match = sim.match;
    const sinceLive = match.phase === "live" ? match.durationS - match.remaining : Infinity;
    const beat = countdownBeat(match.countdownRemaining, sinceLive, this.beatScratch);
    if (this.countdown.draw(beat)) {
      if (beat.beat >= 2 && beat.beat <= 4) gameAudio.play(BEEP);
      else if (beat.beat === 5) {
        gameAudio.play(FORE);
        // Target Range's rule, said once as it starts: the first cart to the finish line ends it.
        if (match.pointsToWin > 0) this.bannerFeed.push(`FIRST TO ${match.pointsToWin}`, "BONK GOPHERS · A GOLDEN ONE IS 3");
      }
    }
    if (!this.finalStretch && match.phase === "live" && match.durationS > FINAL_STRETCH_S && match.remaining <= FINAL_STRETCH_S) {
      this.finalStretch = true;
      this.bannerFeed.push("FINAL 30", "BACK NINE — MAKE IT COUNT");
      gameAudio.play(STINGER);
      this.hud?.timer.classList.add("final");
      if (this.render) this.render.battle.heat = 2;
    }

    // The music bed: on from FORE! to the buzzer, silent while paused, heating up with the fight.
    const live = match.phase === "live" && !this.pause.paused;
    if (live) gameAudio.musicStart();
    else gameAudio.musicStop();
    const now = match.durationS - match.remaining;
    let recent = 0;
    for (let i = 0; i < RECENT_KILL_SLOTS; i++) {
      // Kill times are stamped from the tick count, which includes the countdown; `now` does not.
      if (now + match.countdownS - this.killTimes[i]! <= RECENT_KILL_S) recent++;
    }
    const input = this.intensityScratch;
    input.recentKills = recent;
    input.remaining = match.remaining;
    input.live = live;
    gameAudio.musicSet(musicIntensity(input), match.remaining <= FINAL_STRETCH_S);
  }

  /** Streak callouts and the kill hitstop, for kills the player made or suffered. */
  private onKillPacing(killer: number, victim: number, tick: number, earnedMortar = false): void {
    this.killTimes[this.killSlot] = tick * FIXED_DT;
    this.killSlot = (this.killSlot + 1) % RECENT_KILL_SLOTS;
    if (victim === 0) {
      this.streaks.onDeath();
      return;
    }
    if (killer !== 0) return;
    this.hitstop(HITSTOP_KILL_TICKS, FLASH_KILL);
    const callout = this.streaks.onKill(tick * FIXED_DT);
    // The sim decides whether a mortar was earned; the streak tracker only words the headline.
    if (callout) {
      this.bannerFeed.push(callout.headline, earnedMortar ? MORTAR_READY : callout.consequence);
      gameAudio.play(STINGER);
    } else if (earnedMortar) {
      this.bannerFeed.push("MORTAR READY", "PRESS G TO CALL IT IN");
    }
  }

  private hitstop(ticks: number, flash: number): void {
    this.hitstopTicks = Math.max(this.hitstopTicks, ticks);
    this.flash = Math.max(this.flash, flash);
  }

  /**
   * How hard an event shakes the player's camera: firing the heavy clubs, taking a hit, making a
   * kill, dying, and a kill going off close by.
   */
  private addTrauma(sim: Sim, kind: SimEventKind, actor: number, target: number, club: ClubType | null, x: number, z: number): void {
    const trauma = this.render?.trauma;
    if (!trauma) return;
    if (kind === "shot" && actor === 0) {
      if (club === Club.Driver) trauma.add(TRAUMA_DRIVER);
      else if (club === Club.Iron) trauma.add(TRAUMA_IRON);
    } else if ((kind === "hit" || kind === "ram") && target === 0) {
      trauma.add(TRAUMA_HURT);
    } else if (kind === "kill") {
      if (target === 0) trauma.add(TRAUMA_DEATH);
      else if (actor === 0) trauma.add(TRAUMA_KILL);
      else {
        const d = Math.hypot(x - sim.cart.position.x, z - sim.cart.position.z);
        if (d < NEAR_BLAST_M) trauma.add(TRAUMA_NEAR_BLAST * (1 - d / NEAR_BLAST_M));
      }
    }
  }

  /**
   * The `M` map's live layer: the player, every living cart in its team's colour, and the ammo
   * buckets. Costs nothing while the map is closed.
   */
  private drawCourseMap(): void {
    const map = this.courseMap;
    const mini = this.miniMap;
    const view = this.view;
    if (!view) return;
    const bigOpen = map !== null && map.visible;
    // The minimap steps aside while the big map is up, and while the cart is a wreck.
    const { sim } = this.options;
    if (mini) mini.hidden = bigOpen || sim.cart.dead;
    if (!bigOpen && (mini === null || sim.cart.dead)) return;
    const markers = this.mapMarkers;
    markers.length = 0;
    this.markersUsed = 0;
    if (!sim.cart.dead) this.pushMarker("self", view.cart.position.x, view.cart.position.z, view.cart.heading);
    for (let i = 0; i < view.botCarts.length; i++) {
      if (view.botDead[i]) continue;
      const bot = view.botCarts[i]!;
      // Bot i is rig i + 1.
      this.pushMarker(teamOf(i + 1) === teamOf(0) ? "ally" : "enemy", bot.position.x, bot.position.z);
    }
    const pickups = sim.pickups;
    for (let i = 0; i < pickups.length; i++) {
      if (!sim.pickupCharged(i)) continue;
      const site = pickups[i]!.site;
      this.pushMarker("pickup", site.x, site.z);
    }
    const captures = sim.captures;
    for (let i = 0; i < captures.sites.length; i++) {
      const site = captures.sites[i]!;
      const owner = captures.owner[i]!;
      const side = owner === teamOf(0) ? "us" : owner === NO_TEAM ? "none" : "them";
      this.pushMarker("flag", site.x, site.z, 0, FLAG_LETTERS[i] ?? "", side);
    }
    const gophers = sim.gophers;
    if (gophers !== null) {
      for (let i = 0; i < gophers.burrows.length; i++) {
        if (gophers.phase[i] !== 1) continue;
        const b = gophers.burrows[i]!;
        this.pushMarker(gophers.golden[i] === 1 ? "goldGopher" : "gopher", b.x, b.z);
      }
    }
    const run = sim.run;
    if (run !== null) {
      for (let i = 0; i < CRITTER_CAPACITY; i++) {
        // Diggers under their mounds too: the map is how a mound behind you is noticed.
        const state = run.field.state[i]!;
        if (state !== CritterState.None && state !== CritterState.Bonked) this.pushMarker("gopher", run.field.x[i]!, run.field.z[i]!);
      }
      if (run.boss.up) this.pushMarker("goldGopher", run.boss.x, run.boss.z);
    }
    for (const slot of this.incoming) {
      if (this.elapsedSeconds <= slot.until) this.pushMarker("mortar", slot.x, slot.z);
    }
    if (bigOpen) {
      const holes = courseMapHoles(this.options.arena);
      map.draw(markers, nearestHoleNumber(holes, view.cart.position.x, view.cart.position.z));
    } else if (mini) {
      mini.draw(markers, view.cart.position.x, view.cart.position.z, view.cart.heading);
    }
  }

  /** Appends a pooled marker to `mapMarkers`. */
  private pushMarker(
    kind: MapMarker["kind"],
    x: number,
    z: number,
    heading = 0,
    label = "",
    side: MutableMarker["side"] = "none",
  ): void {
    const m = (this.markerPool[this.markersUsed] ??= { x: 0, z: 0, kind: "self", heading: 0, label: "", side: "none" });
    this.markersUsed++;
    m.kind = kind;
    m.x = x;
    m.z = z;
    m.heading = heading;
    m.label = label;
    m.side = side;
    this.mapMarkers.push(m);
  }

  /** Shows the card `PauseState` asks for, rebuilding it only when that changes. */
  private syncPause(): void {
    const panel = this.pause.panel;
    if (panel === this.overlayPanel) return;
    this.overlayPanel = panel;
    this.overlay?.remove();
    this.overlay = null;
    // One card at a time: the upgrades wait behind the pause menu.
    if (this.pickCards) this.pickCards.style.display = panel === "none" ? "" : "none";
    if (panel === "none" || !this.settings) return;
    // The lock is released while a card is up, so its buttons can be clicked.
    if (document.pointerLockElement !== null) document.exitPointerLock();
    this.overlay = panel === "controls" ? this.buildControlsCard() : this.buildPauseMenu();
    this.options.overlayRoot.appendChild(this.overlay);
  }

  private resumePlay(): void {
    this.input?.lockPointer();
    this.syncPause();
  }

  private buildControlsCard(): HTMLElement {
    const go = el("button", { class: "btn btn--primary btn--wide", type: "button", text: "GOT IT", attrs: { "data-pad-back": "" } });
    // Only dismisses. Clicking the canvas takes the pointer lock, as it always has, and that click
    // is guarded against firing (KeyboardMouseSource), so the player's first aim is not a shot.
    go.addEventListener("click", () => {
      this.pause.dismissControls();
      if (this.settings) {
        this.settings.seenControls = true;
        this.options.onSettingsChange({ ...this.settings });
      }
      this.syncPause();
    });
    const row = (keys: string, action: string): HTMLElement =>
      el("div", { class: "controls__row" }, [el("span", { class: "controls__keys", text: keys }), el("span", { text: action })]);
    return el("div", { class: "screen screen--scrim match-overlay" }, [
      el("div", { class: "panel match-overlay__panel" }, [
        el("h1", { class: "match-overlay__title", text: "CONTROLS" }),
        // The labels of whichever input was used last: key names, or the SN30 Pro's own letters.
        el(
          "div",
          { class: "controls" },
          // The match input starts at the keyboard and has heard nothing when the card first shows,
          // so the page's last input (`body[data-input]`, kept by `padMenuNavigator.ts`) counts too.
          this.input?.active === "pad" || document.body.dataset.input === "pad"
            ? [
                row("LEFT STICK", "Drive"),
                row("RIGHT STICK", "Turn the cannon · up and down sets how far"),
                row("R2", "Fire · hold the putter to stream · hold the iron or driver to fill the gauge, let go when full: FLUSH!"),
                row("B", "Back off a shot"),
                row("D-PAD ← ↑ →", "Putter · iron · driver"),
                row("L1  R1", "Previous · next club"),
                row("L2", "Brake"),
                row("SELECT", "Course map"),
                row("X", "Call in a Mulligan Mortar (earned at 3 kills)"),
                row("D-PAD ↓", "Caddie on or off: it hands you the club for the target"),
                row("R3", "Next target (Beginner aim help)"),
                row("Y", "Honk the horn"),
                row("START", "Pause"),
              ]
            : [
                row("W A S D", "Drive"),
                row("CLICK", "Take the mouse: side to side turns the cannon, up and down sets how far"),
                row("WHEEL  R  V", "Landing ring farther · closer"),
                row("LEFT CLICK", "Fire · hold the putter to stream · hold the iron or driver to fill the gauge, let go when full: FLUSH!"),
                row("RIGHT CLICK", "Back off a shot"),
                row("1  2  3", "Putter · iron · driver"),
                row("SHIFT", "Brake"),
                row("M", "Course map"),
                row("G", "Call in a Mulligan Mortar (earned at 3 kills)"),
                row("C", "Caddie on or off: it hands you the club for the target"),
                row("TAB", "Next target (Beginner aim help)"),
                row("H", "Honk the horn"),
                row("ESC", "Pause"),
              ],
        ),
        el("p", { class: "match-overlay__note", text: this.options.sim.run ? RUN_NOTE : BATTLE_NOTE }),
        go,
      ]),
    ]);
  }

  private buildPauseMenu(): HTMLElement {
    const resume = el("button", { class: "btn btn--primary", type: "button", text: "RESUME" });
    resume.addEventListener("click", () => {
      this.pause.resume();
      this.resumePlay();
    });
    const quit = el("button", { class: "btn", type: "button", text: "MAIN MENU" });
    quit.addEventListener("click", () => this.options.onQuit());
    const panel = buildSettingsPanel(this.settings!, (next) => {
      this.settings = next;
      if (this.input) this.input.sensitivity = next.sensitivity;
      // The aim help changes the match being played, from the next tick.
      this.options.sim.setHandicap(next.handicap);
      this.options.onSettingsChange({ ...next });
    });
    return el("div", { class: "screen screen--scrim match-overlay" }, [
      el("div", { class: "panel match-overlay__panel" }, [
        el("h1", { class: "match-overlay__title", text: "PAUSED" }),
        panel,
        el("div", { class: "match-overlay__actions" }, [resume, quit]),
      ]),
    ]);
  }

  /** The world effect for an event, if it has one. */
  private playEffect(kind: SimEventKind, x: number, y: number, z: number): void {
    const fx = this.render?.effects;
    if (!fx) return;
    if (kind === "shot") fx.muzzle(x, y, z);
    else if (kind === "hit") fx.impact(x, y, z);
    else if (kind === "ram") fx.ram(x, y, z);
    else if (kind === "kill") fx.death(x, y, z);
    else if (kind === "plateBroken") fx.plateBreak(x, y, z);
    // Target Range: a bonk bursts like a hit; a pop throws up a little dirt.
    else if (kind === "gopher") fx.impact(x, y, z);
    else if (kind === "gopherUp") fx.knock(x, y, z);
    // A splash event is at the cart's body centre; the water is drawn on the ground under it.
    else if (kind === "splash") fx.splash(x, this.options.sim.heightAt(x, z), z);
  }

  private spawnHitMarker(kind: MarkerKind, label: string, x: number, y: number, z: number): void {
    if (!this.hitMarkers || !this.render) return;
    // Lift the marker to about turret height so it reads over the cart rather than at its wheels.
    if (this.render.projectToScreen(x, y + HIT_MARKER_LIFT, z, this.hitScreenScratch)) {
      this.hitMarkers.spawn(kind, label, this.hitScreenScratch.x, this.hitScreenScratch.y);
    }
  }

  private drawNameplates(): void {
    const { sim } = this.options;
    const view = this.view;
    if (!view || !this.render || !this.nameplates) return;
    const now = performance.now();
    for (let i = 0; i < view.botCarts.length; i++) {
      const bot = sim.bots[i];
      if (bot === undefined) continue;
      placeNameplate(
        this.render,
        this.nameplates,
        i,
        view.cart,
        view.botCarts[i]!,
        bot.health,
        sim,
        this.sightlines,
        this.lastSeenAtMs,
        now,
        // The run's rival is parked off the hole until its wave: no plate over nothing.
        sim.run !== null && bot.dead,
      );
    }
  }
}

const BATTLE_NOTE = "Knock the other team out. Every time you drop to zero, your team takes a stroke. Fewest strokes wins.";
const RUN_NOTE = "Clear every gopher off the hole before the par time, then sink a shot in the cup. Three mulligans: run out and the round is over.";
/** The keys that take the first, second and third upgrade card. */
const PICK_KEYS: readonly string[] = ["Digit1", "Digit2", "Digit3"];

/** An enemy seen by its nameplate's sight line this recently counts as visible for aim assist. */
const ASSIST_SEEN_MS = 250;
/** The streak callout's second line when the kill also earned a mortar. */
const MORTAR_READY = "MORTAR READY [G]";

/** Longest frame the camera smoothing is given: a frame after a hidden tab is not 30 s long. */
/** Camera trauma per event (0..1; shake is its square). See `addTrauma`. */
const TRAUMA_DRIVER = 0.35;
const TRAUMA_IRON = 0.15;
const TRAUMA_HURT = 0.45;
const TRAUMA_KILL = 0.3;
const TRAUMA_DEATH = 0.9;
const TRAUMA_NEAR_BLAST = 0.35;
/** A kill closer to the player than this shakes the camera, less with distance. */
const NEAR_BLAST_M = 25;

const MAX_FRAME_SECONDS = 0.1;

/** Hitstop: 4 ticks (about 66 ms) on the player's kill, 2 when the player takes a hit. */
const HITSTOP_KILL_TICKS = 4;
const HITSTOP_HURT_TICKS = 2;
/** The boss going down holds longer than any kill. */
const HITSTOP_BOSS_TICKS = 14;
/** Impact veil strength (0..1) and how fast it fades. */
const FLASH_KILL = 0.55;
const FLASH_HURT = 0.25;
const FLASH_FADE_PER_S = 4;
/** Seconds left at which the final-stretch warning fires. Skipped in matches no longer than it. */
const FINAL_STRETCH_S = 30;
/** A prop knocked over further away than this, in metres, makes no sound. */
const CLATTER_RANGE_M = 40;
/** Kills within this many seconds raise the music, counted over the last few. */
const RECENT_KILL_S = 10;
const RECENT_KILL_SLOTS = 6;
const BEEP = { cue: "beep", gain: 1, pan: 0 } as const;
const FORE = { cue: "go", gain: 1, pan: 0 } as const;
const STINGER = { cue: "stinger", gain: 0.8, pan: 0 } as const;
const HONK = { cue: "honk", gain: 0.9, pan: 0 } as const;

/** Metres above a cart's capsule centre that its plate floats. Clears the turret's club head. */
const NAMEPLATE_HEIGHT = 2.6;

/** Metres a hit marker is lifted above the impact point, so it reads over a cart, not at its wheels. */
const HIT_MARKER_LIFT = 1.5;

const plateScratch = { x: 0, y: 0 };

/** Reused per cart per frame; the render loop is covered by the no-allocation rule. Mutable so it
 *  can be rewritten in place, then read through the readonly `PlateSource` view. */
const plateSourceScratch = {
  team: "enemy" as PlateTeam,
  distanceM: 0,
  healthFraction: 0,
  onScreen: false,
  hasLineOfSight: false,
  secondsSinceLastSeen: 0,
};

/** Reused per cart per frame, like `plateSourceScratch`. */
const sightScratch = {
  enemy: true,
  onScreen: false,
  fromX: 0,
  fromY: 0,
  fromZ: 0,
  toX: 0,
  toY: 0,
  toZ: 0,
};

/** Module-level rather than nested inside the method: a function declared inside a function body
 *  allocates a fresh closure on every call, and this one runs once per cart per frame. */
function placeNameplate(
  render: RenderScene,
  plates: Nameplates,
  index: number,
  player: CartTransform,
  cart: CartTransform,
  health: { readonly hp: number; readonly max: number },
  terrain: HeightSampler,
  sightlines: Sightlines,
  lastSeenAtMs: number[],
  nowMs: number,
  hidden: boolean,
): void {
  const onScreen = !hidden && render.projectToScreen(
    cart.position.x,
    cart.position.y + NAMEPLATE_HEIGHT,
    cart.position.z,
    plateScratch,
  );

  // Sight is measured cart to cart at plate height, not from the camera: the chase camera floats
  // behind and above the player, so a ridge the cart is actually hiding behind would read as
  // clear from the camera's vantage. The plate answers "can I see them", not "can the camera".
  // An ally's plate shows through terrain regardless, so its sight line is never walked; an
  // enemy's is walked ten times a second, and only while on screen and in range (`Sightlines`).
  const team = plateTeamOf(index + 1, 0);
  sightScratch.enemy = team === "enemy";
  sightScratch.onScreen = onScreen;
  sightScratch.fromX = player.position.x;
  sightScratch.fromY = player.position.y + NAMEPLATE_HEIGHT;
  sightScratch.fromZ = player.position.z;
  sightScratch.toX = cart.position.x;
  sightScratch.toY = cart.position.y + NAMEPLATE_HEIGHT;
  sightScratch.toZ = cart.position.z;
  const seen = sightlines.canSee(index, sightScratch, terrain, nowMs);
  if (seen) lastSeenAtMs[index] = nowMs;
  const lastSeen = lastSeenAtMs[index];

  // Flat rather than three-dimensional: a range is a distance along the ground, and folding in the
  // drop to a cart below you overstates it.
  plateSourceScratch.distanceM = Math.hypot(
    cart.position.x - player.position.x,
    cart.position.z - player.position.z,
  );
  plateSourceScratch.team = team;
  plateSourceScratch.healthFraction = health.max > 0 ? health.hp / health.max : 0;
  plateSourceScratch.onScreen = onScreen;
  plateSourceScratch.hasLineOfSight = seen;
  // Never seen at all reads as infinitely stale, so a plate cannot appear before its first sighting.
  plateSourceScratch.secondsSinceLastSeen =
    lastSeen === undefined ? Number.POSITIVE_INFINITY : (nowMs - lastSeen) / 1000;

  plates.setPlate(index, plateScratch.x, plateScratch.y, plateSourceScratch);
}

const scratchA = new THREE.Quaternion();
const scratchB = new THREE.Quaternion();
const scratchOut = new THREE.Quaternion();

/**
 * Plain lerp on the angles is correct here rather than a shortest-arc slerp: heading and turret
 * yaw accumulate without ever being wrapped to [-PI, PI], so successive values never straddle a
 * discontinuity and a naive interpolation cannot take the long way round.
 */
function interpolateCart(
  previous: CartTransform,
  current: CartTransform,
  alpha: number,
  out: CartTransform,
): void {
  out.position.x = lerp(previous.position.x, current.position.x, alpha);
  out.position.y = lerp(previous.position.y, current.position.y, alpha);
  out.position.z = lerp(previous.position.z, current.position.z, alpha);
  out.heading = lerp(previous.heading, current.heading, alpha);
  out.turretYaw = lerp(previous.turretYaw, current.turretYaw, alpha);
}

/** Lerps positions and slerps rotations for a whole flat transform buffer in place. */
function interpolateTransforms(
  previous: Float32Array,
  current: Float32Array,
  alpha: number,
  out: Float32Array,
  stride: number = TRANSFORM_STRIDE,
): void {
  const count = Math.min(previous.length, current.length, out.length);
  for (let i = 0; i + stride <= count; i += stride) {
    out[i] = lerp(previous[i]!, current[i]!, alpha);
    out[i + 1] = lerp(previous[i + 1]!, current[i + 1]!, alpha);
    out[i + 2] = lerp(previous[i + 2]!, current[i + 2]!, alpha);

    scratchA.set(previous[i + 3]!, previous[i + 4]!, previous[i + 5]!, previous[i + 6]!);
    scratchB.set(current[i + 3]!, current[i + 4]!, current[i + 5]!, current[i + 6]!);
    scratchOut.slerpQuaternions(scratchA, scratchB, alpha);
    out[i + 3] = scratchOut.x;
    out[i + 4] = scratchOut.y;
    out[i + 5] = scratchOut.z;
    out[i + 6] = scratchOut.w;

    // Anything past the transform itself is a flag, not a value: copy, never interpolate. A
    // half-active ball would be drawn at half scale on the frame it spawns.
    for (let extra = TRANSFORM_STRIDE; extra < stride; extra++) {
      out[i + extra] = current[i + extra]!;
    }
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * `Cart.reloadRemaining` counts down in seconds; the renderer wants 0-at-the-shot rising to 1.
 * A club with no reload left is 1, which the cannon reads as at rest.
 */
function reloadFraction(remainingSeconds: number, club: ClubType): number {
  const total = CLUB_STATS[club].reloadSeconds;
  if (total <= 0) return 1;
  return Math.min(1, Math.max(0, 1 - remainingSeconds / total));
}

function cloneCart(t: CartTransform): CartTransform {
  return { position: { ...t.position }, heading: t.heading, turretYaw: t.turretYaw };
}

/**
 * One arc per active flash, rotated to its direction and faded by its age. At most four, so the
 * nodes are reused rather than rebuilt: extra ones are hidden, missing ones are added.
 */
function drawDamageIndicators(root: HTMLElement, indicators: DamageIndicators): void {
  const active = indicators.active;
  while (root.children.length < active.length) {
    const arc = document.createElement("div");
    arc.className = "damage-indicator";
    root.appendChild(arc);
  }
  for (let i = 0; i < root.children.length; i++) {
    const node = root.children[i] as HTMLElement;
    const ind = active[i];
    if (!ind) {
      if (node.style.opacity !== "0") node.style.opacity = "0";
      continue;
    }
    node.style.transform = `rotate(${ind.angle}rad)`;
    node.style.opacity = ind.opacity.toFixed(2);
  }
}
