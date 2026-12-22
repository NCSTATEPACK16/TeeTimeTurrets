import { RIDES, type Ride, type RideId } from "./titleConfig";

export type TitleView = "title" | "ride";

/**
 * Title -> Choose Your Ride -> go, with no DOM, so it runs in the Node test environment. The
 * TitleScreen renders whatever this says and forwards clicks and keys to it; `start` hands back
 * the chosen ride and the screen decides what that means (the arena, or free drive).
 */
export class TitleFlow {
  view: TitleView = "title";
  ride: RideId;
  private readonly listeners: (() => void)[] = [];

  private readonly rides: readonly Ride[];

  constructor(ride: RideId = "turrets", rides: readonly Ride[] = RIDES) {
    this.ride = ride;
    this.rides = rides;
  }

  onChange(fn: () => void): void {
    this.listeners.push(fn);
  }

  private changed(): void {
    for (const fn of this.listeners) fn();
  }

  /** The title's TEE OFF: on to ride select. */
  teeOff(): void {
    if (this.view !== "title") return;
    this.view = "ride";
    this.changed();
  }

  pick(ride: RideId): void {
    if (this.ride === ride || !this.rides.some((r) => r.id === ride)) return;
    this.ride = ride;
    this.changed();
  }

  /** Step through the rides (arrow keys), wrapping. */
  nudge(dir: -1 | 1): void {
    const i = this.rides.findIndex((r) => r.id === this.ride);
    this.pick(this.rides[(i + dir + this.rides.length) % this.rides.length]!.id);
  }

  /** Esc: back to the title from ride select. False when there is nowhere further back. */
  back(): boolean {
    if (this.view !== "ride") return false;
    this.view = "title";
    this.changed();
    return true;
  }

  /** Ride select's TEE OFF: the ride to start, or null when not on ride select. */
  start(): Ride | null {
    if (this.view !== "ride") return null;
    return this.rides.find((r) => r.id === this.ride)!;
  }
}
