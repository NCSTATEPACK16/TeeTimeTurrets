import { CLUB_STATS, ClubType, FLUSH_WINDOW_S, launchSpeed } from "../../physics/Ballistics";
import type { Vec3 } from "../../physics/Ballistics";
import { TURRET_GEOMETRY, aimsRange, clampRange, muzzleReach, muzzleRise, powerForRange } from "../cannon";
import { BEGINNER_WAIT_S } from "../handicap";
import { createHealth, heal, setMaxHealth } from "../health";
import type { Health } from "../health";
import type { SurfaceTuning } from "../surfaces";
import { ARENA_MAX_HEALTH } from "../matchConfig";
import { cartSpeedScale } from "../mobility";

/**
 * The golf cart as tank chassis: chassis heading, an independently-aimed turret, an equipped
 * club with its own reload, and recoil that shoves the cart around.
 *
 * DOM-free and Rapier-free by design. This class turns intent into a *desired* translation for
 * this tick; moving a body through terrain (and everything vertical -- gravity, slopes,
 * step-up) is the KinematicCharacterController's job in world.ts. Two reasons for the split:
 * a KCC needs a whole physics world, which would make every rule below untestable; and Phase 5
 * replays intents on the server, which wants exactly this function and none of the rendering.
 *
 * Allocation-free after construction, per the AGENTS.md hot-loop rule: `recoil`,
 * `desiredTranslation` and `shot` are scratch objects mutated in place, never rebuilt.
 */

export interface Vec2XZ {
  x: number;
  z: number;
}

/**
 * Normalised intent for one tick, deliberately written against image 14's touch control
 * inventory rather than against a keyboard -- `throttle`/`steer` are axes, not key states, so a
 * thumbstick, a gamepad and a scripted test array are all first-class sources. `aimDelta` and
 * `aimRangeDelta` are deltas rather than an absolute aim for the same reason: a mouse reports
 * movement, a stick reports rate, and neither knows an absolute heading or distance.
 */
export interface CartIntent {
  /** Forward/reverse, -1..1. */
  throttle: number;
  /** Left/right, -1..1. */
  steer: number;
  brake: boolean;
  /** Turret yaw change this tick, radians. */
  aimDelta: number;
  /**
   * Change this tick in how far away the shot should land, metres (`Cart.aimRange`). Ignored by a
   * club with one shot (the putter).
   */
  aimRangeDelta: number;
  /**
   * True while the trigger is held. The putter fires on the press and streams while held; the iron
   * and driver fire on the release, and holding first fills the gauge for a flush.
   */
  fire: boolean;
  /**
   * Back off: drop the gauge without firing, or stop a stream. The trigger then has to be let go
   * before it does anything again, so a cancel with the button still down is not a fresh shot.
   */
  cancelCharge: boolean;
  /**
   * The aim help is still lining the shot up (Beginner, `sim/assist.ts`): a shot let go now waits
   * for it, up to `BEGINNER_WAIT_S`, and leaves on the first tick this is false. Only the player's
   * help sets it; left out, a shot leaves when it is let go.
   */
  waitForAim?: boolean;
}

export enum TireType {
  Street = "street",
  Knobby = "knobby",
  Turf = "turf",
}

export interface TireTuning {
  /** Multiplier on top speed on every surface. */
  readonly topSpeedScale: number;
  /**
   * How much of a surface's excess resistance (over the fairway's 1) this tire actually feels
   * (`mobility.ts`'s `tireResistance`).
   * 0 would be immune to sand, 1 suffers it in full, above 1 suffers worse than stock.
   */
  readonly offRoadPenalty: number;
  /** Multiplier on steering authority and acceleration. */
  readonly grip: number;
}

/**
 * A trade, not a ladder -- this is what makes tire type a purchasable *stat* rather than a
 * skin (roadmap Phase 2 / Phase 3.5 economy). Turf is the fastest, grippiest fairway tire and
 * the worst thing to own in a bunker; knobby gives up top speed to barely notice rough and
 * sand; street sits between them and is the default.
 */
export const TIRE_TUNING: Readonly<Record<TireType, TireTuning>> = {
  [TireType.Street]: { topSpeedScale: 1.0, offRoadPenalty: 1.0, grip: 1.0 },
  [TireType.Knobby]: { topSpeedScale: 0.88, offRoadPenalty: 0.4, grip: 0.95 },
  [TireType.Turf]: { topSpeedScale: 1.06, offRoadPenalty: 1.25, grip: 1.15 },
};

export const STARTING_AMMO = 30;
export const BUCKET_REFILL_AMMO = 30;
export const MAX_AMMO = 100;

/**
 * Death is a stroke against the team plus a wait -- long enough to be a real cost, short enough
 * that nobody is sat out of a three-minute match for long.
 */
export const RESPAWN_DELAY_S = 3;

/**
 * Physics capsule, not the visual shape. A rounded body slides off heightfield triangle seams
 * that a box catches on, and the KCC resolves contacts far better for it; the cart *looks* boxy
 * regardless. `groundOffset` is the drop from the capsule centre (the cart's authoritative
 * position) to the ground it rests on.
 */
export const CART_COLLIDER = {
  radius: 0.6,
  halfHeight: 0.35,
  get groundOffset(): number {
    return this.radius + this.halfHeight;
  },
} as const;

/**
 * The hitbox a fired ball strikes: a cylinder from the ground to just over the turret pivot.
 *
 * The capsule above is the shape the cart *drives* with and tops out at 1.9 m, but the muzzle is
 * 2.6 m up, so a flat shot at a nearby cart flew clean over it. The hull touches balls only (see
 * `collisionGroups.ts`), so it changes what a shot can hit without changing how a cart drives.
 * A cylinder rather than a box because the cart body is never rotated with its heading.
 */
export const CART_HULL = {
  radius: 0.9,
  height: 2.8,
  /** Hull centre above the capsule centre, which is the body's origin. */
  get centreOffset(): number {
    return this.height / 2 - CART_COLLIDER.groundOffset;
  },
} as const;

/**
 * The turret's mount, which is the Range Cannon's: `sim/cannon.ts` owns it, beside the range table
 * that depends on it. Re-exported here because the cart is where callers have always found it.
 */
export { TURRET_GEOMETRY };

/**
 * Where a cart aims before it has been told anything, m from the muzzle: a mid-length pitch.
 * Each club pulls it inside its own span.
 */
export const DEFAULT_AIM_RANGE_M = 25;

/** Starting values for playtesting, not measured constants -- tune by feel. */
export const CART_TUNING = {
  /**
   * Forward top speed on a surface with no penalty, m/s (~45 mph: "somewhat realistic but a lot
   * of action", the user's call on 2026-09-24). Rough takes it to ~14 m/s, so leaving the fairway
   * still costs something.
   */
  topSpeed: 20,
  /** Reverse is deliberately slow enough that turning around beats backing up. */
  reverseTopSpeed: 7,
  accel: 16,
  brakeDecel: 24,
  coastDecel: 3.5,
  /** Radians per second of chassis yaw at full grip and full steering authority. */
  steerRate: 2.4,
  /** Speed at which steering reaches full authority. */
  steerFullSpeed: 8,
  /** Steering authority floor, so a stopped cart can still pivot instead of locking up. */
  pivotAuthority: 0.25,
  /** Exponential decay rate of the recoil velocity, per second (~0.3 s half-life). */
  recoilDecay: 2.2,
  /** Lowest surface multiplier a tire choice can drag the cart down to. */
  minSurfaceScale: 0.05,
  /**
   * Throttle spool (#50): the fraction of the drive that arrives the instant the throttle opens. The
   * rest ramps in linearly over `spoolSeconds`, so a tap nudges and a held throttle pulls. Driving
   * *against* the current motion -- reverse throttle to slow down -- is not spooled: that is braking.
   */
  spoolInstant: 0.25,
  spoolSeconds: 0.6,
  /**
   * Turn speed-bleed (#50): at full steering authority and full lock, the forward cap drops by this
   * fraction, and speed above it scrubs off at `overspeedDecel`. A held turn at speed costs about
   * 3 m/s of the 20 rather than none.
   */
  turnBleed: 0.15,
  /**
   * Downhill bonus (#50): the forward cap rises by this much per unit of downhill grade (rise over
   * run along the heading), capped at `downhillMaxScale`. 1.0 reaches the cap on a 15% grade.
   */
  downhillPerGrade: 1.0,
  downhillMaxScale: 1.15,
  /**
   * How fast speed above the current cap bleeds away, m/s^2. The cap moves with the ground, the
   * turn and the grade, and a cart that snapped to each new cap would lose 3 m/s in one tick
   * cresting a hill. Leaving the fairway for rough now scrubs speed over about 0.7 s, not instantly.
   */
  overspeedDecel: 8,
} as const;

export interface CartOptions {
  tire?: TireType;
  club?: ClubType;
  position?: Vec3;
  heading?: number;
  /** Turret angle *relative to the chassis*. 0 aims straight over the bonnet. */
  turretOffset?: number;
  /** Size of the health bar. Defaults to `ARENA_MAX_HEALTH`. */
  maxHealth?: number;
}

/**
 * A fired shot, surfaced as a flag on a reused object rather than a returned value or an
 * emitted event -- returning an object would allocate every tick in the fixed loop. The caller
 * (`Sim`) drains it by reading the fields and setting `fired = false`.
 */
export interface CartShot {
  fired: boolean;
  hasBall: boolean;
  club: ClubType;
  /** Where in the club's speed span the shot left, 0..1: the aimed distance, through the range table. */
  power01: number;
  yaw: number;
  /** Let go within `FLUSH_WINDOW_S` of a full gauge: the ball does `FLUSH_BONUS_DAMAGE` more. */
  flush: boolean;
  /**
   * The ring was held on a spot on the ground through the shot (`Cart.ringHeld`): `spotX`, `spotZ`.
   * The ball goes there from wherever the turret is when it leaves, not where the aim was a tick
   * before (`shots.ts`).
   */
  held: boolean;
  spotX: number;
  spotZ: number;
}

export class Cart {
  /** World position. Owned here, but written by the character controller after it resolves. */
  readonly position: Vec3;
  /** Chassis yaw, radians. 0 points down world +X, matching terrain.ts and Ballistics.ts. */
  heading: number;
  /**
   * Turret yaw *relative to the chassis*, radians. 0 aims straight over the bonnet.
   *
   * Relative rather than absolute so that aiming is optional: a player who never touches the aim
   * control fires exactly where the cart is pointing, and one who does aim keeps that angle
   * through every turn instead of re-aiming after each one. Read `turretYaw` for world space.
   */
  turretOffset: number;
  /** Signed speed along `heading`, m/s. Negative is reverse. */
  speed: number;
  /**
   * How fast the chassis turned on the last tick, rad/s, positive as `heading` grows. With `speed`
   * and `heading`, it is what the lead (`sim/lead.ts`) predicts this cart's path from: constant
   * speed, constant turn. Written by the drive; 0 after a respawn.
   */
  turnRate: number;
  tire: TireType;
  /** Recoil velocity in world XZ, decaying every tick. Added to the desired translation. */
  readonly recoil: Vec2XZ;
  /**
   * Velocity in world XZ from being shunted by another cart, decaying exactly like `recoil`.
   *
   * A shove has to be a velocity term rather than an impulse because the cart is a kinematic
   * character controller and a KCC receives no impulses -- docs/DECISIONS.md's physics-ownership
   * table calls out "same for being shunted by another cart" by name. Kept separate from
   * `recoil` so the two read independently in a HUD or a replay, not because they behave
   * differently.
   */
  readonly shuntVelocity: Vec2XZ;
  /** HP. Damage is applied by sim/combat.ts; the cart only owns the number. */
  readonly health: Health;
  /** True while awaiting respawn. `world.ts` freezes intent and position for the duration. */
  dead: boolean;
  /** Seconds until respawn. Meaningful only while `dead`. */
  respawnTimer: number;
  /**
   * Seconds of spawn protection left. While above zero a ball does the cart no damage and earns
   * its shooter no credit -- `combat.ts`'s `ballHitsCart` guards on it exactly as it guards on
   * `dead`.
   *
   * Granted by `Sim.stepRespawn` and by nothing else: protection is a property of *respawning*,
   * not of being alive, so starting a fresh hole does not hand out shields. `revive()` clears it,
   * which is what keeps `Sim.reset` from leaving one behind.
   *
   * **Firing gives it up**, in `fire()` below. Without that the strongest opening move in the
   * mode is to sit on a tee and shoot out from behind it.
   */
  protectedFor: number;
  /**
   * Shield plates, 0..2, from a drink (`sim/pickups.ts`). Each absorbs one hit or ram whole
   * (`combat.ts`), and one decays by itself every `shieldDecayIn` seconds. Cleared by `revive()`,
   * so neither a death nor a rematch carries one over.
   */
  shield: number;
  /** Seconds until the next plate decays. Meaningful only while `shield > 0`. */
  shieldDecayIn: number;
  /**
   * Enemy kills since this cart last died (Stage 3.5c). `Sim.killCart` counts it and zeroes it,
   * and a rematch's `rearm` clears it; a respawn does not, because the death already did.
   */
  killStreak: number;
  /**
   * Mulligan Mortars held, 0 or 1: earned at every third kill of a streak, spent by calling one.
   * Kept through a death (`revive` leaves it), cleared by a rematch's `rearm`.
   */
  mortars: number;
  /**
   * True while this cart is standing on a hazard surface. The edge into water is what costs a
   * stroke, not the state -- a cart parked in the shallows must not be drained every tick.
   * Owned here rather than in a parallel array in `world.ts` so it cannot fall out of step with
   * the cart it describes when carts are added or removed.
   */
  wasInWater: boolean;
  /**
   * Seconds this cart has been outside the arena zone, 0 while inside (#52). Above 0 is the HUD's
   * warning, from the first tick out.
   */
  outOfZoneS: number;
  /** Seconds until the zone next drains a point of health. Meaningful only while `outOfZoneS > 0`. */
  zoneDrainIn: number;
  /** The last non-hazard spot this cart occupied: where it is dropped after driving into water. */
  readonly lastSafePosition: Vec3;
  /** Where the cart wants to move this tick. The controller decides where it actually goes. */
  readonly desiredTranslation: Vec3;
  readonly shot: CartShot;
  ammo: number;
  // Stage 8's purchased stats, written only by `applyKit` (through `sim/upgrades.ts`'s
  // `applyLoadout`). The defaults are the unupgraded cart, which every bot is.
  /** Ammo capacity: what `addAmmo` clamps to. `MAX_AMMO` until an AMMO BAG is bought. */
  maxAmmo = MAX_AMMO;
  /** Multiplies every club's `reloadSeconds` in `fire`. */
  reloadScale = 1;
  /** Below the unlock level: `selectClub(Driver)` is ignored. */
  driverLocked = false;
  /**
   * How far from the muzzle the shot should land, m: the landing ring. The cannon picks the speed
   * that puts the ball there (`sim/cannon.ts`). Kept inside the equipped club's span, and left
   * alone while the club has no span to aim (the putter), so it comes back when the club does.
   */
  aimRange = DEFAULT_AIM_RANGE_M;

  private club: ClubType;
  /** The club this cart was built with, which a rematch goes back to. See `rearm`. */
  private startingClub: ClubType;
  private reload = 0;
  /** Seconds the throttle has been held open in one direction, for the spool. See `CART_TUNING`. */
  private throttleHeld = 0;
  /** The sign of the throttle `throttleHeld` is counting: a flip restarts the spool. */
  private throttleSign = 0;
  /** The pressure gauge, 0..1. See `ClubStats.chargeSeconds`. */
  private chargeHeld = 0;
  /** Seconds the gauge has sat full with the trigger still held, for the flush window. */
  private gaugeFullFor = 0;
  private wasFiring = false;
  /** Set by a cancel; cleared when the trigger is let go. See `CartIntent.cancelCharge`. */
  private cancelled = false;
  /** See `ringHeld`. The spot is world XZ over flat ground, where `ringSpot` measures the ring. */
  private held = false;
  private spotX = 0;
  private spotZ = 0;
  /** See `waitingToFire`: how long it has waited, and whether it was let go flushed. */
  private waiting = false;
  private waitedFor = 0;
  private waitingFlush = false;

  constructor(options: CartOptions = {}) {
    const start = options.position ?? { x: 0, y: 0, z: 0 };
    this.position = { x: start.x, y: start.y, z: start.z };
    this.heading = options.heading ?? 0;
    this.turretOffset = options.turretOffset ?? 0;
    this.speed = 0;
    this.turnRate = 0;
    this.tire = options.tire ?? TireType.Street;
    this.club = options.club ?? ClubType.Putter;
    this.startingClub = this.club;
    this.recoil = { x: 0, z: 0 };
    this.shuntVelocity = { x: 0, z: 0 };
    this.desiredTranslation = { x: 0, y: 0, z: 0 };
    this.ammo = STARTING_AMMO;
    this.health = createHealth(options.maxHealth ?? ARENA_MAX_HEALTH);
    this.dead = false;
    this.respawnTimer = 0;
    this.protectedFor = 0;
    this.killStreak = 0;
    this.mortars = 0;
    this.shield = 0;
    this.shieldDecayIn = 0;
    this.wasInWater = false;
    this.outOfZoneS = 0;
    this.zoneDrainIn = 0;
    this.lastSafePosition = { x: start.x, y: start.y, z: start.z };
    this.shot = {
      fired: false,
      hasBall: false,
      club: this.club,
      power01: 0,
      yaw: 0,
      flush: false,
      held: false,
      spotX: 0,
      spotZ: 0,
    };
    if (aimsRange(this.club)) this.aimRange = clampRange(this.club, this.aimRange);
  }

  get equippedClub(): ClubType {
    return this.club;
  }

  /** Where the turret points in world space. Derived, so it tracks the chassis for free. */
  get turretYaw(): number {
    return this.heading + this.turretOffset;
  }

  get reloadRemaining(): number {
    return this.reload;
  }

  get canFire(): boolean {
    return this.reload <= 0;
  }

  /** The pressure gauge, 0..1, for the HUD meter and the cannon's needle. */
  get charge(): number {
    return this.chargeHeld;
  }

  /** True while letting go now would flush the shot: the gauge is full and the window is open. */
  get flushReady(): boolean {
    return this.chargeHeld >= 1 && this.gaugeFullFor <= FLUSH_WINDOW_S + 1e-9;
  }

  /** The power, 0..1 of the equipped club's speed span, that lands a shot at `aimRange`. */
  get aimPower(): number {
    return powerForRange(this.club, this.aimRange);
  }

  /**
   * True while a shot in hand holds the landing ring on its spot on the ground (shooting spec §5):
   * from the moment the gauge starts filling until the shot leaves or is backed off. The cart can
   * drive meanwhile; `holdRing` turns the turret and sets the distance after every move so the ring
   * stays where it was marked, and an aim input nudges the spot. The putter fires as it is pressed
   * and never holds.
   */
  get ringHeld(): boolean {
    return this.held;
  }

  /**
   * True while a shot that was let go waits for the aim help to line it up (`CartIntent.waitForAim`).
   * It keeps the flush it was let go with, the ring stays held, and a cancel or a club change drops it.
   */
  get waitingToFire(): boolean {
    return this.waiting;
  }

  /**
   * Where the landing ring is over flat ground, world XZ: the turret's pivot, then the muzzle's reach
   * and `aimRange` along the turret. The aim arc reads the real ground and may end nearer or
   * farther on a slope; this is the point the range table aims at.
   */
  ringSpot(out: Vec2XZ): Vec2XZ {
    const forward = TURRET_GEOMETRY.pivotForward;
    const along = muzzleReach(this.club) + this.aimRange;
    out.x = this.position.x + Math.cos(this.heading) * forward + Math.cos(this.turretYaw) * along;
    out.z = this.position.z + Math.sin(this.heading) * forward + Math.sin(this.turretYaw) * along;
    return out;
  }

  /**
   * Turns the turret and sets the distance that put the ring on (`x`, `z`) over flat ground, from
   * where the cart is now. The distance stops at the club's span, so a spot inside the iron's
   * 10 m is aimed at but fallen short of. The turret turns the short way.
   */
  aimAt(x: number, z: number): void {
    const forward = TURRET_GEOMETRY.pivotForward;
    const px = this.position.x + Math.cos(this.heading) * forward;
    const pz = this.position.z + Math.sin(this.heading) * forward;
    this.turretOffset += wrapAngle(Math.atan2(z - pz, x - px) - this.turretYaw);
    if (aimsRange(this.club)) {
      this.aimRange = clampRange(this.club, Math.hypot(x - px, z - pz) - muzzleReach(this.club));
    }
  }

  /** The cart has moved: a held ring goes back onto its spot. `Sim` calls it after every move. */
  holdRing(): void {
    if (this.held) this.aimAt(this.spotX, this.spotZ);
  }

  /** The ring holds where it is now. */
  private markSpot(): void {
    const spot = this.ringSpot(spotScratch);
    this.spotX = spot.x;
    this.spotZ = spot.z;
  }

  /**
   * Swapping clubs deliberately does NOT clear the reload: otherwise the fastest fire rate in
   * the game is "swap away and back", and every `reloadSeconds` value becomes decorative. The
   * gauge does reset, and the aimed distance is pulled inside the new club's span.
   */
  selectClub(club: ClubType): void {
    if (club === this.club) return;
    if (club === ClubType.Driver && this.driverLocked) return;
    this.club = club;
    this.chargeHeld = 0;
    this.gaugeFullFor = 0;
    this.held = false;
    this.waiting = false;
    if (aimsRange(club)) this.aimRange = clampRange(club, this.aimRange);
  }

  /**
   * Back to full HP, alive, and standing still. Called on respawn and on a new hole -- health is
   * a per-encounter stat that a fresh start resets, unlike ammo, which is a round-spanning
   * resource and is deliberately left alone here.
   *
   * Momentum is cleared too: arriving at the tee still carrying the speed and the shove that
   * killed you would fire you straight back off it.
   */
  revive(): void {
    this.health.hp = this.health.max;
    this.dead = false;
    this.respawnTimer = 0;
    // Cleared, not granted. `Sim.stepRespawn` grants protection after calling this; `Sim.reset`
    // calls it too, and a fresh hole must not start behind a shield left over from a death.
    this.protectedFor = 0;
    this.shield = 0;
    this.shieldDecayIn = 0;
    this.speed = 0;
    this.turnRate = 0;
    this.held = false;
    this.waiting = false;
    this.throttleHeld = 0;
    this.throttleSign = 0;
    // Back on the pad, inside the zone: the drain clock starts again from the next time out.
    this.outOfZoneS = 0;
    this.zoneDrainIn = 0;
    this.recoil.x = 0;
    this.recoil.z = 0;
    this.shuntVelocity.x = 0;
    this.shuntVelocity.z = 0;
    // A cart comes back able to fight. Topped up, not reset: dying never costs a cart the ammo it
    // had gathered above the starting load.
    this.ammo = Math.max(this.ammo, STARTING_AMMO);
  }

  /**
   * The weapon back to how a new cart of this loadout has it: its starting club and load, no
   * reload pending, nothing charged, the trigger up. `Sim.reset`'s half of a rematch for the cart.
   *
   * Not part of `revive()`, on purpose. Coming back from a death is not a new match: a cart keeps
   * the club it chose and the ammo it gathered above the starting load (see `revive`).
   */
  rearm(): void {
    this.club = this.startingClub;
    this.killStreak = 0;
    this.mortars = 0;
    this.ammo = STARTING_AMMO;
    this.reload = 0;
    this.chargeHeld = 0;
    this.gaugeFullFor = 0;
    this.wasFiring = false;
    this.cancelled = false;
    this.held = false;
    this.spotX = 0;
    this.spotZ = 0;
    this.waiting = false;
    this.waitedFor = 0;
    this.waitingFlush = false;
    this.aimRange = aimsRange(this.club) ? clampRange(this.club, DEFAULT_AIM_RANGE_M) : DEFAULT_AIM_RANGE_M;
    this.shot.fired = false;
    this.shot.hasBall = false;
    this.shot.club = this.club;
    this.shot.power01 = 0;
    this.shot.yaw = 0;
    this.shot.flush = false;
    this.shot.held = false;
    this.shot.spotX = 0;
    this.shot.spotZ = 0;
  }

  /** Resize the health bar -- an armour upgrade. Refills, so the change never leaves a half bar. */
  setMaxHealth(max: number): void {
    setMaxHealth(this.health, max);
  }

  /** Restores HP, never past the bar. A hot dog's effect. */
  heal(amount: number): void {
    heal(this.health, amount);
  }

  /** A drink: the shield topped up to `plates`, and the decay clock restarted. */
  grantShield(plates: number, decayS: number): void {
    this.shield = plates;
    this.shieldDecayIn = decayS;
  }

  /**
   * A hit or a ram landed. With a plate up, the plate takes it whole and this returns true: no
   * damage. The decay clock runs on regardless, so a plate knocked off does not buy the other one
   * time.
   */
  absorbHit(): boolean {
    if (this.shield <= 0) return false;
    this.shield -= 1;
    return true;
  }

  /**
   * Counts the shield's decay down; true on the tick a plate decays by itself, restarting the
   * clock for the next one. `world.ts` steps it, so it can log the break.
   */
  stepShield(dt: number, decayS: number): boolean {
    if (this.shield <= 0) return false;
    this.shieldDecayIn -= dt;
    if (this.shieldDecayIn > 1e-9) return false;
    this.shield -= 1;
    this.shieldDecayIn = decayS;
    return true;
  }

  /** Clamps to `maxAmmo`. Used by bucket refills and landed-ball pickups alike. */
  addAmmo(n: number): void {
    this.ammo = Math.min(this.maxAmmo, this.ammo + n);
  }

  /**
   * The purchased stats, all at once. Only `applyLoadout` (`sim/upgrades.ts`) calls this, once,
   * as the cart is built: it is the one place a purchase becomes a stat. The health bar is resized
   * and refilled; a locked driver in hand is swapped for the iron, which is then the club a
   * rematch goes back to.
   */
  applyKit(tire: TireType, maxHealth: number, maxAmmo: number, reloadScale: number, driver: boolean): void {
    this.tire = tire;
    setMaxHealth(this.health, maxHealth);
    this.maxAmmo = maxAmmo;
    this.reloadScale = reloadScale;
    this.driverLocked = !driver;
    if (this.driverLocked && this.club === ClubType.Driver) {
      this.club = ClubType.Iron;
      this.startingClub = ClubType.Iron;
      this.aimRange = clampRange(ClubType.Iron, this.aimRange);
    }
  }

  /**
   * Fire at the aimed distance. Returns false and does nothing if still reloading, so the caller
   * can distinguish "shot taken" from "click ignored" without reading the timer itself.
   *
   * Recoil opposes the shot -- a forward-facing driver shoves the cart backwards. Image 04
   * appears to show the opposite; UI-SPEC.md §7 reads that frame as a rear-end squat under
   * recoil rather than a forward boost.
   */
  fire(flush = false): boolean {
    if (!this.canFire) return false;

    // Shooting gives up spawn protection. One line, and it is the whole rule that stops the
    // best opening move being to camp a tee behind the shield.
    this.protectedFor = 0;

    const stats = CLUB_STATS[this.club];
    const power = this.aimPower;

    this.reload = stats.reloadSeconds * this.reloadScale;
    this.chargeHeld = 0;
    this.gaugeFullFor = 0;

    const hasBall = this.ammo > 0;
    if (hasBall) {
      this.ammo -= 1;
      // The club's own kick, scaled by how hard the ball left. A blank throws nothing, so it
      // pushes against nothing.
      const kick = (stats.recoil * launchSpeed(this.club, power)) / stats.maxSpeed;
      this.recoil.x -= Math.cos(this.turretYaw) * kick;
      this.recoil.z -= Math.sin(this.turretYaw) * kick;
    }

    this.shot.fired = true;
    this.shot.hasBall = hasBall;
    this.shot.club = this.club;
    this.shot.power01 = power;
    this.shot.yaw = this.turretYaw;
    this.shot.flush = flush;
    this.shot.held = this.held;
    this.shot.spotX = this.spotX;
    this.shot.spotZ = this.spotZ;
    this.held = false;
    return true;
  }

  /**
   * `grade` is the ground's slope along the heading, rise over run, positive uphill. `Sim` samples it
   * from the ground; leaving it out is level ground.
   */
  step(intent: CartIntent, dt: number, surface: SurfaceTuning, grade = 0): void {
    if (this.reload > 0) this.reload = Math.max(0, this.reload - dt);
    if (this.protectedFor > 0) this.protectedFor = Math.max(0, this.protectedFor - dt);

    this.turretOffset += intent.aimDelta;
    if (aimsRange(this.club)) this.aimRange = clampRange(this.club, this.aimRange + intent.aimRangeDelta);
    // A held ring can still be nudged: the spot moves with the aim.
    if (this.held && (intent.aimDelta !== 0 || intent.aimRangeDelta !== 0)) this.markSpot();

    this.stepTrigger(intent, dt);
    this.stepDrive(intent, dt, surface, grade);

    // Recoil decays exponentially rather than linearly: a linear ramp reads as the cart being
    // dragged to a stop, an exponential one as a shove that runs out. A shunt from another cart
    // is the same kind of shove and shares the rate.
    const decay = Math.exp(-CART_TUNING.recoilDecay * dt);
    this.recoil.x *= decay;
    this.recoil.z *= decay;
    this.shuntVelocity.x *= decay;
    this.shuntVelocity.z *= decay;

    const driftX = this.recoil.x + this.shuntVelocity.x;
    const driftZ = this.recoil.z + this.shuntVelocity.z;
    this.desiredTranslation.x = (Math.cos(this.heading) * this.speed + driftX) * dt;
    this.desiredTranslation.y = 0;
    this.desiredTranslation.z = (Math.sin(this.heading) * this.speed + driftZ) * dt;
  }

  /**
   * The trigger. The putter fires on the press and again every reload while it is held: a stream.
   * The iron and driver fire on the release: a tap is a shot, and holding first fills the gauge,
   * which flushes the shot if let go within `FLUSH_WINDOW_S` of full. Nothing fills or fires while
   * reloading. A shot let go while the aim help is still lining it up waits for it (`waitingToFire`).
   */
  private stepTrigger(intent: CartIntent, dt: number): void {
    if (intent.cancelCharge) {
      this.chargeHeld = 0;
      this.gaugeFullFor = 0;
      this.cancelled = true;
      this.held = false;
      this.waiting = false;
    }
    if (this.cancelled) {
      if (!intent.fire) this.cancelled = false;
      this.wasFiring = intent.fire;
      return;
    }
    if (this.waiting) {
      // The 1e-9 lets the last tick of the wait count as all of it, whatever the sum of the steps.
      this.waitedFor += dt;
      if (intent.waitForAim !== true || this.waitedFor >= BEGINNER_WAIT_S - 1e-9) {
        this.waiting = false;
        this.fire(this.waitingFlush);
      }
      this.wasFiring = intent.fire;
      return;
    }
    const stats = CLUB_STATS[this.club];
    if (stats.stream) {
      if (intent.fire && this.canFire) this.letGo(intent, false);
    } else if (intent.fire) {
      if (this.canFire) {
        if (this.chargeHeld >= 1) {
          this.gaugeFullFor += dt;
        } else {
          // The shot has started: the ring holds the spot it marks now.
          if (this.chargeHeld === 0) {
            this.held = true;
            this.markSpot();
          }
          // Snapped to exactly 1 at the last step, so float error cannot cost a tick of fill.
          const next = this.chargeHeld + dt / stats.chargeSeconds;
          this.chargeHeld = next >= 1 - 1e-9 ? 1 : next;
        }
      }
    } else if (this.wasFiring && this.chargeHeld > 0) {
      this.letGo(intent, this.flushReady);
    }
    this.wasFiring = intent.fire;
  }

  /** The trigger let a shot go: it leaves now, or waits for the aim help to line it up. */
  private letGo(intent: CartIntent, flush: boolean): void {
    if (intent.waitForAim !== true) {
      this.fire(flush);
      return;
    }
    this.waiting = true;
    this.waitedFor = 0;
    this.waitingFlush = flush;
  }

  private stepDrive(intent: CartIntent, dt: number, surface: SurfaceTuning, grade: number): void {
    const tire = TIRE_TUNING[this.tire];

    // The tyre and the ground together, through the mobility table: the tyre scales how much of the
    // ground's resistance it feels, and speed is the inverse of what it feels. On a fairway every
    // tyre feels 1 and only topSpeedScale separates them.
    const scale = cartSpeedScale(tire, surface.cartSpeedScale, CART_TUNING.minSurfaceScale);
    const steer = clampSigned(intent.steer);
    const authority = steerAuthority(this.speed);
    const maxForward =
      CART_TUNING.topSpeed * scale * downhillScale(grade) * (1 - CART_TUNING.turnBleed * Math.abs(steer) * authority);
    const maxReverse = -CART_TUNING.reverseTopSpeed * scale;

    const throttle = clampSigned(intent.throttle);
    const sign = Math.sign(throttle);
    if (sign === 0 || sign !== this.throttleSign) this.throttleHeld = 0;
    this.throttleSign = sign;
    if (sign !== 0) this.throttleHeld += dt;

    const before = this.speed;
    if (intent.brake) {
      this.speed = decayToward(this.speed, 0, CART_TUNING.brakeDecel * tire.grip * dt);
    } else if (throttle !== 0) {
      // Against the motion it is a brake and bites at once; with it, the drive spools up.
      const against = this.speed * throttle < 0;
      const drive = against ? 1 : spool(this.throttleHeld);
      this.speed += throttle * CART_TUNING.accel * tire.grip * drive * dt;
    } else {
      this.speed = decayToward(this.speed, 0, CART_TUNING.coastDecel * dt);
    }
    // Over the cap -- a new surface, a turn, the end of a hill -- scrubs off rather than snapping,
    // and the drive cannot push it back up: the limit is the cap, or where the scrub has got to.
    const overspeed = CART_TUNING.overspeedDecel * dt;
    this.speed = Math.min(this.speed, Math.max(maxForward, before - overspeed));
    this.speed = Math.max(this.speed, Math.min(maxReverse, before + overspeed));

    // Authority from the speed this tick ends on, as it always has been.
    const turnAuthority = steerAuthority(this.speed);
    const reversing = this.speed < -0.1 ? -1 : 1;
    const turn = steer * CART_TUNING.steerRate * tire.grip * turnAuthority * reversing * dt;
    this.heading += turn;
    this.turnRate = turn / dt;
  }
}

/**
 * World position of the equipped barrel kit's muzzle -- where a fired ball comes from.
 *
 * The cannon pitches to the equipped club's own `loftDeg`, which is what makes it read: the
 * Putt-Putt gatling dips at the turf, the lob mortar cocks up steeply, and the shot that leaves the
 * muzzle matches the angle you can see. One number driving both the silhouette and the ballistics
 * means they cannot disagree (`sim/cannon.ts`).
 *
 * Two angles, not one. The barrel points along `turretYaw`, but the ring it turns on is bolted
 * to the roof `pivotForward` ahead of the chassis origin, so where that ring *is* follows
 * `heading`. They are equal only while the turret is centred, which is why the agreement test in
 * `GolfClub.test.ts` insists on a case where they are not.
 *
 * Writes into `out` rather than returning, because this runs inside the fixed tick.
 */
export function computeMuzzle(cart: Cart, out: Vec3): void {
  const reach = muzzleReach(cart.equippedClub);
  const rise = muzzleRise(cart.equippedClub);
  const yaw = cart.turretYaw;
  const forward = TURRET_GEOMETRY.pivotForward;

  out.x = cart.position.x + Math.cos(cart.heading) * forward + Math.cos(yaw) * reach;
  out.y = cart.position.y - CART_COLLIDER.groundOffset + TURRET_GEOMETRY.pivotHeight + rise;
  out.z = cart.position.z + Math.sin(cart.heading) * forward + Math.sin(yaw) * reach;
}

/**
 * Steering authority rises with speed but never reaches zero, so a stopped cart can still pivot -- a
 * golf cart that cannot turn on the spot feels broken long before it feels realistic.
 */
function steerAuthority(speed: number): number {
  return Math.min(1, Math.max(CART_TUNING.pivotAuthority, Math.abs(speed) / CART_TUNING.steerFullSpeed));
}

/** The fraction of the drive available `heldS` seconds after the throttle opened. */
export function spool(heldS: number): number {
  const ramp = Math.min(1, heldS / CART_TUNING.spoolSeconds);
  return CART_TUNING.spoolInstant + (1 - CART_TUNING.spoolInstant) * ramp;
}

/** Forward-cap multiplier on a grade (rise over run along the heading): above 1 only downhill. */
export function downhillScale(grade: number): number {
  return Math.min(CART_TUNING.downhillMaxScale, 1 + CART_TUNING.downhillPerGrade * Math.max(0, -grade));
}

function clampSigned(v: number): number {
  return Math.min(1, Math.max(-1, v));
}

/** Folds an angle into [-PI, PI], so a turn either side of the wrap goes the short way. */
function wrapAngle(radians: number): number {
  return Math.atan2(Math.sin(radians), Math.cos(radians));
}

/** `markSpot`'s scratch: the fixed tick allocates nothing. */
const spotScratch: Vec2XZ = { x: 0, z: 0 };

function decayToward(value: number, target: number, maxDelta: number): number {
  if (value > target) return Math.max(target, value - maxDelta);
  return Math.min(target, value + maxDelta);
}
