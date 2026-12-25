const NORMAL_INTERVAL = 1000 / 60;
const LIMITED_INTERVAL = 1000 / 30;
const RAF_TOLERANCE = 1.5;

/** Limits expensive Canvas passes, not simulation ticks or backing resolution. */
export class FramePacer {
  private last?: number;
  private deadline = 0;
  private lastInterval = NORMAL_INTERVAL;
  private expensive = 0;
  private inexpensive = 0;
  private limited = false;

  private interval(idle: boolean) { return idle || this.limited ? LIMITED_INTERVAL : NORMAL_INTERVAL; }

  due(time: number, idle: boolean) {
    const interval = this.interval(idle);
    if (this.last === undefined || time < this.last) return true;
    const deadline = interval === this.lastInterval ? this.deadline : this.last + interval;
    return time >= deadline - RAF_TOLERANCE && time - this.last >= interval / 2;
  }

  painted(time: number, cost: number, idle: boolean, forced = false) {
    const last = this.last;
    const intervalBefore = this.interval(idle);
    if (!idle) this.recordCost(cost);
    const interval = this.interval(idle);
    // Schedule against a rolling target, not the last (possibly late) vblank. This
    // fills the skipped paints on 90/144 Hz without increasing the 60/30 targets.
    // A forced early paint replaces that slot; a stall drops missed slots, never replays them.
    this.deadline = forced || last === undefined || time < last || interval !== this.lastInterval || interval !== intervalBefore ||
      time < this.deadline - RAF_TOLERANCE ? time + interval :
      this.deadline + interval * (1 + Math.floor((time + RAF_TOLERANCE - this.deadline) / interval));
    this.lastInterval = interval;
    this.last = time;
  }

  private recordCost(cost: number) {
    // Hysteresis avoids flipping rates on an occasional cannon hit or garbage collection.
    if (this.limited) {
      this.inexpensive = cost < 8 ? this.inexpensive + 1 : 0;
      if (this.inexpensive >= 90) { this.limited = false; this.expensive = 0; }
    } else {
      this.expensive = cost > 13 ? this.expensive + 1 : 0;
      if (this.expensive >= 4) { this.limited = true; this.inexpensive = 0; }
    }
  }
}
