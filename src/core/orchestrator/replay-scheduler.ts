/**
 * 10-frame coalescing scheduler for model/scene parameter changes.
 * Pure and deterministic: a frame clock is injected so tests can advance
 * frames without timers. Latest parameter values win within the coalescing
 * window, and view-only interactions never enter this scheduler.
 */

/** Monotonic frame index provider; defaults to a manual clock at frame 0. */
export interface FrameClock {
  now(): number;
}

/** Pending replay request accumulated within a coalescing window. */
export interface PendingReplay {
  readonly reason: string;
  readonly dirtyResources: readonly string[];
  readonly params: Readonly<Record<string, unknown>>;
  readonly startedFrame: number;
}

/** Configuration for the coalescing scheduler. */
export interface ReplaySchedulerConfig {
  readonly frameWindow?: number;
  readonly clock?: FrameClock;
}

/** Coalesces repeated dirty notifications into one replay after 10 frames. */
export class ReplayScheduler {
  readonly frameWindow: number;
  private readonly clock: FrameClock;
  private pending: PendingReplay | undefined;

  /** Creates a scheduler with the default 10-frame window and an optional clock. */
  constructor(config: ReplaySchedulerConfig = {}) {
    this.frameWindow = config.frameWindow ?? 10;
    this.clock = config.clock ?? { now: () => 0 };
  }

  /** True when a replay request is waiting for its coalescing window to elapse. */
  get hasPending(): boolean {
    return this.pending !== undefined;
  }

  /** Current pending request (read-only), if any. */
  get pendingRequest(): PendingReplay | undefined {
    return this.pending;
  }

  /**
   * Records a replay request. Within a window, dirty resources and parameter
   * values are merged so the latest value wins.
   */
  schedule(
    reason: string,
    dirtyResources: readonly string[],
    params?: Record<string, unknown>,
  ): void {
    const frame = this.clock.now();
    const mergedParams = { ...this.pending?.params, ...params };
    const mergedDirty = new Set([
      ...(this.pending?.dirtyResources ?? []),
      ...dirtyResources,
    ]);
    this.pending = {
      reason,
      dirtyResources: [...mergedDirty],
      params: mergedParams,
      startedFrame: this.pending?.startedFrame ?? frame,
    };
  }

  /**
   * Called once per frame. Returns the pending request when its window has
   * elapsed, or `null` when nothing is due.
   */
  tick(frame: number = this.clock.now()): PendingReplay | null {
    if (!this.pending) return null;
    if (frame - this.pending.startedFrame < this.frameWindow) return null;
    const due = this.pending;
    this.pending = undefined;
    return due;
  }

  /** Consumes the pending request immediately (used for initial dataset load). */
  flush(): PendingReplay | undefined {
    const due = this.pending;
    this.pending = undefined;
    return due;
  }

  /** Drops pending work (used on dispose). */
  cancel(): void {
    this.pending = undefined;
  }
}
