import * as THREE from "three";
import { ScreenManager } from "./app/ScreenManager";
import { GameLoop } from "./engine/GameLoop";
import { FrameStats, createFrameReport } from "./engine/frameStats";
import { FrameGovernor } from "./engine/frameGovernor";
import { FIXED_DT } from "./sim/tickConstants";
import { authoredCourse } from "./sim/authoredCourse";
import type { CourseWorld } from "./sim/courseWorld";
import type { Sim, SimMode } from "./sim/world";
import { ARENA_BOTS, MATCH_COUNTDOWN_S } from "./sim/matchConfig";
import { kitFor } from "./sim/upgrades";
import { slotColorsFor } from "./sim/loadout";
import { coinGrantFromQuery, creditMatch, loadProfile, saveProfile } from "./app/profile";
import type { Profile } from "./app/profile";
import { createEarnings, matchEarnings, rangeEarnings } from "./sim/scoring";
import type { ResultsEarnings } from "./ui/screens/MatchResultsScreen";
import type { ArenaSource } from "./render/scene";
import { ClubhouseScreen } from "./ui/screens/ClubhouseScreen";
import type { MatchScreen } from "./ui/screens/MatchScreen";
import { TitleScreen } from "./ui/screens/TitleScreen";
import { gameAudio } from "./audio/audioEngine";
import { installUiSounds } from "./ui/uiSounds";
import { loadSettings, pageStorage, saveSettings } from "./app/settings";
import type { Settings } from "./app/settings";
import { SettingsScreen } from "./ui/screens/SettingsScreen";
import { mountPerfOverlay } from "./ui/perfOverlay";
import { matchSecondsFromQuery, runFromQuery } from "./app/matchQuery";
import { QUALITY_PRESETS, readDeviceSignals, resolveQuality } from "./render/quality";
import type { QualityName } from "./render/quality";
import { applyQuality, configureRenderer } from "./render/renderer";
import { PadMenuNavigator } from "./ui/padMenuNavigator";
import { StatusCard, describeError, nextPaint } from "./ui/statusCard";
import "@fontsource/shrikhand/latin-400.css";
import "@fontsource/rubik/latin-600.css";
import "@fontsource/rubik/latin-800.css";
import "./ui/screens/sunsetPanels.css";

type MatchPath = typeof import("./app/matchPath");

/**
 * Boot and routing. This file owns the things that outlive any one screen -- the renderer, the
 * loop, the course and the player's loadout -- and says which screen comes next. One WebGL context
 * is shared by the title backdrop, the match and the clubhouse; each screen builds and frees its
 * own scene around it.
 */

/** The course is authored; the seed drives only its seeded detail (bunkers, rough, trees). */
const COURSE_SEED = 2026;
const VERSION = "v0.1.0";
/** Seconds: longer than any run takes. A run ends itself (`sim/run/runDirector.ts`). */
const RUN_LIMIT_S = 3600;

type ScreenName = "title" | "match" | "matchResults" | "clubhouse" | "settings";

async function main(): Promise<void> {
  const container = document.getElementById("app");
  const screensRoot = document.getElementById("screens");
  const hudRoot = document.getElementById("hud");
  const nameplateRoot = document.getElementById("nameplates");
  if (!container || !screensRoot || !hudRoot || !nameplateRoot) {
    throw new Error("expected #app, #screens, #hud and #nameplates in index.html");
  }

  // Loading and failure, on screen (`ui/statusCard.ts`). The iOS app has no console to read, so an
  // error nobody catches is shown rather than left as a frozen title or a black canvas.
  const status = new StatusCard();
  const showError = (title: string, error: unknown): void => {
    console.error(error);
    status.error(title, describeError(error), { label: "CONTINUE", run: () => undefined });
  };
  window.addEventListener("error", (event) => {
    // Chrome reports a ResizeObserver that settles over two frames as an error; it is not one.
    if (/ResizeObserver loop/.test(event.message)) return;
    showError("SOMETHING WENT WRONG", event.error ?? event.message);
  });
  window.addEventListener("unhandledrejection", (event) => showError("SOMETHING WENT WRONG", event.reason));

  // Created once and shared. A context per screen would hit the browser's hard limit on live
  // WebGL contexts within a few transitions, and lose the title backdrop's whole reason to exist.
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  configureRenderer(renderer);
  renderer.setSize(window.innerWidth, window.innerHeight);
  container.appendChild(renderer.domElement);
  // A phone or tablet can take the GPU back (memory pressure, a stalled shader); the canvas then goes
  // black for good. Say so, and offer the one thing that brings it back.
  renderer.domElement.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    status.error("THE GRAPHICS STOPPED", "The device took back the game's graphics (WebGL context lost).", {
      label: "RELOAD",
      run: () => window.location.reload(),
    });
  });
  window.addEventListener("resize", () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
  // The preset the device gets unless the player picks one (render/quality.ts). Its pixel ratio
  // applies at once; the rest is read when a match builds its scene.
  const deviceSignals = readDeviceSignals(renderer.capabilities.maxTextureSize);
  // A touch-first device starts on the Beginner aim help, the rest on Bogey (sim/handicap.ts).
  let settings: Settings = loadSettings(pageStorage(), deviceSignals.coarsePointer);
  let quality: QualityName = resolveQuality(settings.quality, deviceSignals);
  applyQuality(renderer, QUALITY_PRESETS[quality], window.devicePixelRatio);
  const applySettings = (next: Settings): void => {
    settings = next;
    gameAudio.setLevels(settings);
    saveSettings(pageStorage(), settings);
    const nextQuality = resolveQuality(settings.quality, deviceSignals);
    if (nextQuality !== quality) {
      quality = nextQuality;
      applyQuality(renderer, QUALITY_PRESETS[quality], window.devicePixelRatio);
      renderer.setSize(window.innerWidth, window.innerHeight);
    }
  };
  // Browsers only start audio from a user gesture. Every gesture calls it, because a context can
  // also be suspended later (a hidden tab), and `unlock` resumes it.
  const unlockAudio = (): void => {
    gameAudio.unlock();
    gameAudio.setLevels(settings);
  };
  window.addEventListener("pointerdown", unlockAudio, { capture: true });
  window.addEventListener("keydown", unlockAudio, { capture: true });
  // Menu ticks and clicks on every screen (`ui/uiSounds.ts`).
  installUiSounds((s) => gameAudio.play({ cue: s.cue, gain: s.gain, pan: 0 }));

  const course = authoredCourse(COURSE_SEED);
  const screens = new ScreenManager<ScreenName>();

  /**
   * The match path -- sim, Rapier, course world, match screens -- is its own chunk (`matchPath.ts`).
   * Fetched once, the first time anything asks: the title asks as soon as it shows, so by the time
   * the player presses PLAY it has usually arrived.
   */
  let matchPath: MatchPath | null = null;
  let matchPathLoading: Promise<MatchPath> | null = null;
  const loadMatchPath = (): Promise<MatchPath> => {
    matchPathLoading ??= import("./app/matchPath").then((loaded) => {
      matchPath = loaded;
      return loaded;
    });
    return matchPathLoading;
  };
  const prefetchMatchPath = (): void => {
    loadMatchPath()
      .then((loaded) => loaded.warmPhysics())
      // A prefetch that fails is not an error yet: PLAY asks again and reports it then.
      .catch(() => {
        matchPathLoading = null;
      });
  };


  let sim: Sim | null = null;
  let matchScreen: MatchScreen | null = null;
  /**
   * Built on the first PLAY and kept for the page. Eighteen heightfields and the blended course
   * cost about a second, and the seed is fixed, so rebuilding per match could only arrive at
   * exactly the same course.
   */
  let courseWorld: CourseWorld | null = null;
  let arenaSource: ArenaSource | null = null;

  // The player's progress, saved after every purchase and every match (Stage 8, `app/profile.ts`).
  // A new profile has 0 coins. `?coins=N` is a play-tester's grant, added on load so the shop can
  // be tried without grinding matches; it is a dev convenience, not a feature.
  let profile: Profile = loadProfile(pageStorage());
  const grant = coinGrantFromQuery(window.location.search);
  if (grant > 0) {
    profile = { ...profile, coins: profile.coins + grant };
    saveProfile(pageStorage(), profile);
  }
  // The last finished match's earnings, for the results screen. Credited once per match, in
  // `onMatchOver`, which the match screen calls once.
  let lastEarnings: ResultsEarnings | undefined;

  // 120 Hz where the display allows, held to 60 for the rest of a match that cannot keep it (Stage 4b).
  const governor = new FrameGovernor();
  let lastDrawMs = -1;

  /** The last match's mode, so PLAY AGAIN after a level-up starts the same kind of match. */
  let lastMode: SimMode = "battle";
  // The nine-hole run's prototype, only with `?run=1`.
  const runQuery = runFromQuery(window.location.search);
  const startMatch = async (mode: SimMode = lastMode): Promise<void> => {
    lastMode = mode;
    // Every match tries 120 again.
    governor.reset();
    const path = await loadMatchPath();
    if (courseWorld === null) {
      courseWorld = path.buildCourseWorld(course, COURSE_SEED);
      arenaSource = {
        course: courseWorld.terrain,
        // With the cart paths on, so the woods, the tufts and the map keep to them (Stage 5).
        surfaces: path.withCartPaths(courseWorld.surfaces, path.rasterizeCartPaths(courseWorld.cartPaths, courseWorld.terrain.bounds)),
        cartPaths: courseWorld.cartPaths,
        southBoundary: courseWorld.southBoundary,
        seed: COURSE_SEED,
        clubhouse: path.AUTHORED_CLUBHOUSE,
        // Placed inside the arena zone, by the same call `arenaFromCourse` would make, so the
        // renderer's sites are the sim's.
        pickupSites: path.coursePickupSites(courseWorld),
        zone: path.courseArenaZone(courseWorld).polygon,
        // The sim derives the same list in `arenaFromCourse`, so the flags drawn are the flags fought for.
        captureSites: path.captureSites(courseWorld),
      };
      // The M map's holes, sampled now, while PLAY is already loading, rather than on first open
      // in the middle of a fight. Cached for the page, like the course.
      path.courseMapHoles(arenaSource);
    }
    // A Rapier world lives on the WASM heap, which the garbage collector cannot see: the previous
    // match's has to be freed by hand or every rematch leaks a whole course.
    sim?.dispose();
    // What the player bought is what the physics uses: tyre, armour, ammo, reload, the driver.
    sim = await path.Sim.create(path.arenaFromCourse(courseWorld, arenaSource?.pickupSites), {
      kit: kitFor(profile.loadout, profile.upgrades, profile.level),
      // The run has one rival, and ends when it is finished rather than on a clock.
      botCount: mode === "run" ? 1 : ARENA_BOTS,
      matchDurationS: mode === "run" ? RUN_LIMIT_S : matchSecondsFromQuery(window.location.search),
      runStartHole: runQuery?.startHole ?? 0,
      countdownS: MATCH_COUNTDOWN_S,
      difficulty: settings.difficulty,
      handicap: settings.handicap,
      mode,
    });
    screens.show("match");
  };

  /**
   * PLAY, with a card while the course and the sim are built -- several seconds on a tablet, all of
   * it on the main thread -- and the failure on screen if there is one. A failure inside the match
   * screen's `enter` happens after the title has gone, so the way out rebuilds the title.
   */
  const playMatch = async (mode?: SimMode): Promise<void> => {
    if (status.visible) return;
    status.busy("TEEING OFF", "Building the course. On a phone or tablet this takes a few seconds.");
    // Let the card paint before the build holds the main thread.
    await nextPaint();
    try {
      await startMatch(mode);
      status.hide();
    } catch (error) {
      console.error(error);
      status.error("THE MATCH DID NOT START", describeError(error), {
        label: "MAIN MENU",
        run: () => {
          if (screens.activeName !== "title") screens.show("title");
        },
      });
    }
  };

  screens.register("title", () => {
    prefetchMatchPath();
    return new TitleScreen({
      root: screensRoot,
      renderer,
      version: VERSION,
      showRun: runQuery !== null,
      actions: {
        play: (mode) => void playMatch(mode),
        clubhouse: () => screens.show("clubhouse"),
        // Still undefined, so it renders visibly disabled rather than absent.
        multiplayer: undefined,
        settings: () => screens.show("settings"),
      },
      difficulty: {
        get: () => settings.difficulty,
        set: (difficulty) => applySettings({ ...settings, difficulty }),
      },
    });
  });

  screens.register("match", () => {
    const live = sim;
    const arena = arenaSource;
    if (!live || !arena || !matchPath) throw new Error("match screen entered with no sim or no course");
    matchScreen = new matchPath.MatchScreen({
      renderer,
      sim: live,
      arena,
      hudRoot,
      nameplateRoot,
      onMatchOver: () => {
        // The run's prototype pays nothing, so it cannot unbalance the shop.
        if (live.mode === "run") {
          lastEarnings = undefined;
          screens.show("matchResults");
          return;
        }
        const earned =
          live.mode === "range"
            ? rangeEarnings(live.tally, live.match.pointsFor(0), live.match.topScorer(), 0, createEarnings())
            : matchEarnings(live.tally, live.match.winningTeam(), 0, createEarnings());
        const levelBefore = profile.level;
        profile = creditMatch(profile, earned);
        saveProfile(pageStorage(), profile);
        lastEarnings = { earned, levelBefore, level: profile.level, xp: profile.xp };
        screens.show("matchResults");
      },
      overlayRoot: screensRoot,
      settings,
      onSettingsChange: applySettings,
      onQuit: () => screens.show("title"),
      quality: QUALITY_PRESETS[quality],
      playerLook: slotColorsFor(profile.loadout),
    });
    return matchScreen;
  });

  screens.register("matchResults", () => {
    const live = sim;
    const behind = matchScreen;
    if (!live || !matchPath) throw new Error("results screen entered with no sim");
    return new matchPath.MatchResultsScreen({
      root: screensRoot,
      match: live.match,
      mode: live.mode,
      run: live.run ?? undefined,
      earnings: lastEarnings,
      // Keeps the finished match on screen under the scrim.
      drawBehind: behind ? () => behind.drawStill() : undefined,
      actions: {
        // The same Sim and the same cached course: `Sim.reset()` re-tees every cart, resets the
        // seeded streams and the clock, so a rematch replays rather than rebuilding eighteen holes.
        playAgain: () => {
          // A level-up can unlock the driver, and a kit is applied as a Sim is built, so the
          // rematch after one is a new match on the cached course rather than a reset.
          if (lastEarnings && lastEarnings.level > lastEarnings.levelBefore) {
            void playMatch();
            return;
          }
          live.reset();
          screens.show("match");
        },
        mainMenu: () => screens.show("title"),
      },
    });
  });

  screens.register("settings", () => {
    return new SettingsScreen({
      root: screensRoot,
      settings,
      onChange: applySettings,
      onBack: () => screens.show("title"),
    });
  });

  screens.register("clubhouse", () => {
    return new ClubhouseScreen({
      root: screensRoot,
      renderer,
      profile,
      onChange: (next) => {
        profile = next;
        saveProfile(pageStorage(), profile);
      },
      onBack: () => screens.show("title"),
    });
  });

  // Frame time and draw calls, for the dev hook's `perf` and the `?perf` overlay. The renderer's
  // counters are reset once per frame rather than per `render` call, so a frame drawn in several
  // passes (the High preset's post chain) reports all of them.
  const frameStats = new FrameStats();
  const frameReport = createFrameReport();
  renderer.info.autoReset = false;
  if (new URLSearchParams(window.location.search).has("perf")) {
    mountPerfOverlay(document.body, () => frameStats.report(frameReport), () => renderer.getPixelRatio(), () => governor.mode);
  }

  // Dev-only inspection hook for manual tuning in the browser console, and what tools/smoke.mjs
  // drives. Getters rather than fixed values: `sim` and the scene are rebuilt on every match.
  (window as unknown as { __teetimeturrets: unknown }).__teetimeturrets = {
    /** The last `FRAME_STATS_WINDOW` frames: frame and work times, draw calls, triangles. */
    get perf() {
      return { ...frameStats.report(createFrameReport()), pixelRatio: renderer.getPixelRatio(), quality };
    },
    get sim() {
      return sim;
    },
    get render() {
      return matchScreen?.scene ?? null;
    },
    get coins() {
      return profile.coins;
    },
    get screen() {
      return screens.activeName;
    },
    course,
    screens,
    // Exposed for the memory gate in tools/smoke.mjs: `renderer.info.memory` is the only honest way
    // to ask whether a screen gave its geometries and textures back.
    renderer,
  };

  // Work is timed from the frame's first step to the end of its draw: everything the loop does.
  let frameStartMs = -1;
  const loop = new GameLoop({
    fixedDt: FIXED_DT,
    step: () => {
      if (frameStartMs < 0) frameStartMs = performance.now();
      screens.step();
    },
    render: (alpha) => {
      // The interval is taken at the draw, once a frame, so it follows the display; the work
      // starts at the frame's first step when it had one.
      const drawAt = performance.now();
      if (!governor.shouldDraw(drawAt)) return;
      if (lastDrawMs >= 0) governor.record(drawAt, drawAt - lastDrawMs);
      lastDrawMs = drawAt;
      const workFrom = frameStartMs < 0 ? drawAt : frameStartMs;
      renderer.info.reset();
      screens.draw(alpha);
      frameStats.record(drawAt, performance.now() - workFrom, renderer.info.render.calls, renderer.info.render.triangles);
      frameStartMs = -1;
    },
  });

  screens.show("title");
  loop.start();
  // A gamepad on every menu (Stage 4b). Inert while a match is in play: nothing is focusable then.
  new PadMenuNavigator({ onInput: unlockAudio }).start();
}

main().catch((err: unknown) => {
  console.error(err);
  const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
  document.body.innerHTML = `<pre style="color:#f66;padding:2rem;font:14px monospace;white-space:pre-wrap">${message}</pre>`;
});
