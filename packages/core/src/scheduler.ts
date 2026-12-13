import {
  createSceneSampler,
  type SampledSceneState,
  type SceneSampler,
  type SceneStateBuffer,
} from "./runtime.js";
import type { IRLoop, IRTimeline, SceneIR } from "./ir.js";

/** Injectable animation-frame source used by the scheduler and deterministic tests. */
export interface FrameDriver {
  /** Queue a callback and return its cancellation handle. */
  requestFrame(callback: (timestampMilliseconds: number) => void): number;
  /** Cancel a previously queued frame. */
  cancelFrame(handle: number): void;
}

/** Deterministic clock and frame configuration for a timeline scheduler. */
export interface SchedulerOptions {
  /** Select a named timeline; the first timeline is used by default. */
  readonly timelineName?: string;
  /** Fixed step used by {@link TimelineScheduler.step}. */
  readonly fixedTimestepSeconds?: number;
  /** Override browser animation frames with a host-provided driver. */
  readonly frameDriver?: FrameDriver;
}

/** Data delivered by a loop-boundary event. */
export interface LoopEvent {
  /** IR identifier of the completed loop. */
  readonly loopId: string;
  /** Zero-based iteration that just completed. */
  readonly iteration: number;
  /** Scene time at which this loop boundary was crossed. */
  readonly timeSeconds: number;
}

/** Data delivered when playback crosses a timeline label. */
export interface LabelEvent {
  /** Label identifier. */
  readonly name: string;
  /** Label position in seconds. */
  readonly timeSeconds: number;
}

type Listener<T> = (event: T) => void;
type Unsubscribe = () => void;

/** requestAnimationFrame scheduler with deterministic manual advancement. */
export class TimelineScheduler {
  /** Current sampled state backed by reusable typed arrays. */
  readonly state: SceneStateBuffer;
  private readonly sampler: SceneSampler;
  private readonly timeline: IRTimeline;
  private readonly driver: FrameDriver;
  private readonly timestep: number | undefined;
  private readonly labels: readonly LabelEvent[];
  private readonly loops: readonly IRLoop[];
  private readonly rootLoopIndexes: Int32Array;
  private readonly childLoopIndexes: readonly Int32Array[];
  private readonly startListeners: Listener<void>[] = [];
  private readonly completeListeners: Listener<void>[] = [];
  private readonly loopListeners: Listener<LoopEvent>[] = [];
  private readonly labelListeners: Listener<LabelEvent>[] = [];
  private readonly updateListeners: Listener<SampledSceneState>[] = [];
  private timeSeconds = 0;
  private direction = 1;
  private playbackSpeed = 1;
  private playing = false;
  private started = false;
  private completed = false;
  private requestHandle: number | undefined;
  private lastTimestamp: number | undefined;
  private accumulator = 0;
  private readonly frameCallback = (timestampMilliseconds: number): void => {
    this.requestHandle = undefined;
    if (!this.playing || this.playbackSpeed === 0) return;
    if (this.lastTimestamp === undefined) {
      this.lastTimestamp = timestampMilliseconds;
    } else {
      const elapsedSeconds = Math.max(0, (timestampMilliseconds - this.lastTimestamp) / 1000);
      this.lastTimestamp = timestampMilliseconds;
      if (this.timestep === undefined) {
        this.advance(elapsedSeconds);
      } else {
        this.accumulator += elapsedSeconds;
        while (this.accumulator >= this.timestep) {
          this.advance(this.timestep);
          this.accumulator -= this.timestep;
          if (!this.playing) break;
        }
      }
    }
    if (this.playing && this.playbackSpeed !== 0)
      this.requestHandle = this.driver.requestFrame(this.frameCallback);
  };

  /**
   * Create a scheduler for a compiled scene.
   * @param ir Compiled scene IR.
   * @param options Timeline, fixed-step, and frame-driver configuration.
   */
  constructor(ir: SceneIR, options: SchedulerOptions = {}) {
    this.sampler = createSceneSampler(ir, options.timelineName);
    this.timeline = ir.timelines.find((timeline) =>
      options.timelineName === undefined
        ? timeline === ir.timelines[0]
        : timeline.name === options.timelineName,
    )!;
    if (
      options.fixedTimestepSeconds !== undefined &&
      (!Number.isFinite(options.fixedTimestepSeconds) || options.fixedTimestepSeconds <= 0)
    ) {
      throw new RangeError("Fixed timestep must be a positive finite duration.");
    }
    this.timestep = options.fixedTimestepSeconds;
    this.driver = options.frameDriver ?? createBrowserFrameDriver();
    this.state = this.sampler.createState();
    this.sampler.sampleInto(0, this.state);
    this.labels = Object.entries(this.timeline.labels).map(([name, timeSeconds]) => ({
      name,
      timeSeconds,
    }));
    this.loops = this.timeline.loops;
    const loopIndexes = new Map<string, number>();
    const rootIndexes: number[] = [];
    const children: number[][] = this.loops.map(() => []);
    for (let index = 0; index < this.loops.length; index += 1) {
      const loop = this.loops[index]!;
      loopIndexes.set(loop.id, index);
      if (loop.parentId === undefined) {
        rootIndexes.push(index);
      } else {
        const parentIndex = loopIndexes.get(loop.parentId);
        if (parentIndex === undefined || parentIndex >= index) {
          throw new RangeError(`Loop "${loop.id}" references an unknown or forward parent.`);
        }
        children[parentIndex]!.push(index);
      }
    }
    this.rootLoopIndexes = Int32Array.from(rootIndexes);
    this.childLoopIndexes = children.map((indexes) => Int32Array.from(indexes));
  }

  /** Current playhead position, clamped to timeline bounds. */
  get currentTime(): number {
    return this.timeSeconds;
  }

  /** Whether the scheduler is actively requesting frames. */
  get isPlaying(): boolean {
    return this.playing;
  }

  /** Current signed playback direction. */
  get playbackDirection(): 1 | -1 {
    return this.direction === 1 ? 1 : -1;
  }

  /** Current playback speed; negative values run backward and zero freezes playback. */
  getSpeed(): number {
    return this.playbackSpeed;
  }

  /** Set playback speed. Negative values run backward; zero pauses time without pausing playback. */
  setSpeed(speed: number): void {
    if (!Number.isFinite(speed)) throw new RangeError("Playback speed must be finite.");
    const wasFrozen = this.playbackSpeed === 0;
    this.playbackSpeed = speed;
    if (speed === 0) {
      this.cancelFrame();
      this.lastTimestamp = undefined;
      this.accumulator = 0;
    } else if (wasFrozen && this.playing) {
      this.scheduleFrame();
    }
  }

  /** Start or resume requestAnimationFrame playback. */
  play(): void {
    if (this.playing) return;
    if (this.completed) {
      this.timeSeconds =
        this.direction > 0
          ? 0
          : this.sampler.durationSeconds === "infinite"
            ? this.timeSeconds
            : this.sampler.durationSeconds;
      this.completed = false;
      this.updateState();
    }
    this.playing = true;
    try {
      if (this.playbackSpeed !== 0) this.scheduleFrame();
    } catch (error) {
      this.playing = false;
      this.lastTimestamp = undefined;
      throw error;
    }
    if (!this.started) {
      this.started = true;
      this.emit(this.startListeners, undefined);
    }
  }

  /** Pause playback and cancel any pending animation frame. */
  pause(): void {
    this.playing = false;
    this.lastTimestamp = undefined;
    this.accumulator = 0;
    this.cancelFrame();
  }

  /** Seek to an absolute timeline time and emit crossed labels and loop boundaries. */
  seek(timeSeconds: number): void {
    if (Number.isNaN(timeSeconds)) throw new RangeError("Seek time must not be NaN.");
    const next = this.clampTime(timeSeconds);
    const previous = this.timeSeconds;
    this.completed = false;
    this.timeSeconds = next;
    this.emitCrossedEvents(previous, next);
    this.updateState();
    this.finishAtBoundary();
  }

  /** Reverse playback direction without changing speed magnitude. */
  reverse(): void {
    this.direction *= -1;
    if (this.completed) this.completed = false;
  }

  /** Advance deterministically by a signed amount of wall-clock seconds. */
  advance(deltaSeconds: number): void {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds < 0) {
      throw new RangeError("Advance delta must be a non-negative finite duration.");
    }
    if (deltaSeconds === 0 || this.playbackSpeed === 0) return;
    const previous = this.timeSeconds;
    this.timeSeconds = this.clampTime(
      previous + deltaSeconds * this.playbackSpeed * this.direction,
    );
    this.emitCrossedEvents(previous, this.timeSeconds);
    this.updateState();
    this.finishAtBoundary();
  }

  /** Advance a fixed number of configured deterministic steps. */
  step(steps = 1): void {
    if (this.timestep === undefined) {
      throw new Error("Configure fixedTimestepSeconds before calling step().");
    }
    if (!Number.isInteger(steps) || steps < 0) {
      throw new RangeError("Step count must be a non-negative integer.");
    }
    for (let index = 0; index < steps && !this.completed; index += 1) {
      this.advance(this.timestep);
    }
  }

  /** Subscribe to the first transition into playback. */
  onStart(listener: Listener<void>): Unsubscribe {
    return this.subscribe(this.startListeners, listener);
  }

  /** Subscribe to playback completion at the forward or reverse boundary. */
  onComplete(listener: Listener<void>): Unsubscribe {
    return this.subscribe(this.completeListeners, listener);
  }

  /** Subscribe to completed loop iterations. */
  onLoop(listener: Listener<LoopEvent>): Unsubscribe {
    return this.subscribe(this.loopListeners, listener);
  }

  /** Subscribe to labels crossed by playhead movement. */
  onLabel(listener: Listener<LabelEvent>): Unsubscribe {
    return this.subscribe(this.labelListeners, listener);
  }

  /** Subscribe to sampled state updates. */
  onUpdate(listener: Listener<SampledSceneState>): Unsubscribe {
    return this.subscribe(this.updateListeners, listener);
  }

  private scheduleFrame(): void {
    if (this.requestHandle === undefined && this.playing && this.playbackSpeed !== 0) {
      this.requestHandle = this.driver.requestFrame(this.frameCallback);
    }
  }

  private cancelFrame(): void {
    if (this.requestHandle !== undefined) {
      this.driver.cancelFrame(this.requestHandle);
      this.requestHandle = undefined;
    }
  }

  private clampTime(timeSeconds: number): number {
    const nonNegative = Math.max(0, timeSeconds);
    return this.sampler.durationSeconds === "infinite"
      ? nonNegative
      : Math.min(nonNegative, this.sampler.durationSeconds);
  }

  private updateState(): void {
    this.sampler.sampleInto(this.timeSeconds, this.state);
    this.emit(this.updateListeners, this.state);
  }

  private finishAtBoundary(): void {
    const duration = this.sampler.durationSeconds;
    const atEnd = this.direction > 0 && duration !== "infinite" && this.timeSeconds >= duration;
    const atStart = this.direction < 0 && this.timeSeconds <= 0;
    if (!this.completed && (atEnd || atStart)) {
      this.completed = true;
      this.pause();
      this.emit(this.completeListeners, undefined);
    }
  }

  private emitCrossedEvents(previous: number, next: number): void {
    if (previous === next) return;
    const forward = next > previous;
    for (let index = 0; index < this.labels.length; index += 1) {
      const label = this.labels[index]!;
      if (
        forward
          ? previous < label.timeSeconds && label.timeSeconds <= next
          : next <= label.timeSeconds && label.timeSeconds < previous
      ) {
        this.emit(this.labelListeners, label);
      }
    }
    for (let index = 0; index < this.rootLoopIndexes.length; index += 1) {
      const rootIndex = this.rootLoopIndexes[index]!;
      const root = this.loops[rootIndex]!;
      this.emitLoopBoundaries(root, previous, next, previous, next);
      this.emitNestedLoopEvents(rootIndex, previous, next);
    }
  }

  private emitLoopBoundaries(
    loop: IRLoop,
    clockFrom: number,
    clockTo: number,
    sceneFrom: number,
    sceneTo: number,
  ): void {
    const total = loop.count === "infinite" ? Number.POSITIVE_INFINITY : loop.count;
    if (clockFrom < clockTo) {
      const first = Math.max(0, Math.floor((clockFrom - loop.startSeconds) / loop.durationSeconds));
      for (let iteration = first; iteration < total; iteration += 1) {
        const boundary = loop.startSeconds + loop.durationSeconds * (iteration + 1);
        if (boundary > clockTo) break;
        if (clockFrom < boundary)
          this.emitLoopAt(loop, iteration, boundary, clockFrom, clockTo, sceneFrom, sceneTo);
      }
    } else if (clockFrom > clockTo) {
      const first = Math.min(
        total - 1,
        Math.ceil((clockFrom - loop.startSeconds) / loop.durationSeconds) - 1,
      );
      for (let iteration = first; iteration >= 0; iteration -= 1) {
        const boundary = loop.startSeconds + loop.durationSeconds * (iteration + 1);
        if (boundary < clockTo) break;
        if (clockTo <= boundary && boundary < clockFrom) {
          this.emitLoopAt(loop, iteration, boundary, clockFrom, clockTo, sceneFrom, sceneTo);
        }
      }
    }
  }

  private emitNestedLoopEvents(rootIndex: number, sceneFrom: number, sceneTo: number): void {
    const root = this.loops[rootIndex]!;
    if (sceneFrom === sceneTo) return;
    const lower = Math.max(Math.min(sceneFrom, sceneTo), root.startSeconds);
    const upper = Math.min(
      Math.max(sceneFrom, sceneTo),
      root.count === "infinite"
        ? Number.POSITIVE_INFINITY
        : root.startSeconds + root.durationSeconds * root.count,
    );
    if (lower >= upper) return;
    const first = Math.max(0, Math.floor((lower - root.startSeconds) / root.durationSeconds));
    const last =
      root.count === "infinite"
        ? Math.floor((upper - root.startSeconds) / root.durationSeconds)
        : Math.min(root.count - 1, Math.floor((upper - root.startSeconds) / root.durationSeconds));
    if (sceneTo > sceneFrom) {
      for (let iteration = first; iteration <= last; iteration += 1) {
        this.emitNestedRootIteration(rootIndex, root, iteration, sceneFrom, sceneTo);
      }
    } else {
      for (let iteration = last; iteration >= first; iteration -= 1) {
        this.emitNestedRootIteration(rootIndex, root, iteration, sceneFrom, sceneTo);
      }
    }
  }

  private emitNestedRootIteration(
    rootIndex: number,
    root: IRLoop,
    iteration: number,
    sceneFrom: number,
    sceneTo: number,
  ): void {
    const cycleStart = root.startSeconds + iteration * root.durationSeconds;
    const forward = sceneTo > sceneFrom;
    const clipFrom = forward
      ? Math.max(sceneFrom, cycleStart)
      : Math.min(sceneFrom, cycleStart + root.durationSeconds);
    const clipTo = forward
      ? Math.min(sceneTo, cycleStart + root.durationSeconds)
      : Math.max(sceneTo, cycleStart);
    if (forward ? clipFrom >= clipTo : clipFrom <= clipTo) return;
    const phaseFrom = clipFrom - cycleStart;
    const phaseTo = clipTo - cycleStart;
    const localFrom =
      root.yoyo && iteration % 2 === 1 ? root.durationSeconds - phaseFrom : phaseFrom;
    const localTo = root.yoyo && iteration % 2 === 1 ? root.durationSeconds - phaseTo : phaseTo;
    this.emitNestedChildren(rootIndex, localFrom, localTo, clipFrom, clipTo);
  }

  private emitNestedChildren(
    parentIndex: number,
    clockFrom: number,
    clockTo: number,
    sceneFrom: number,
    sceneTo: number,
  ): void {
    const children = this.childLoopIndexes[parentIndex]!;
    for (let childPosition = 0; childPosition < children.length; childPosition += 1) {
      const childIndex = children[childPosition]!;
      const child = this.loops[childIndex]!;
      this.emitLoopBoundaries(child, clockFrom, clockTo, sceneFrom, sceneTo);
      if (child.count === "infinite") {
        throw new RangeError("Infinite loops cannot be nested.");
      }
      if (clockFrom === clockTo) continue;
      const low = Math.min(clockFrom, clockTo);
      const high = Math.max(clockFrom, clockTo);
      const first = Math.max(0, Math.floor((low - child.startSeconds) / child.durationSeconds));
      const last = Math.min(
        child.count - 1,
        Math.floor((high - child.startSeconds) / child.durationSeconds),
      );
      if (first > last) continue;
      if (clockTo > clockFrom) {
        for (let iteration = first; iteration <= last; iteration += 1) {
          this.emitNestedChildIteration(
            childIndex,
            child,
            iteration,
            clockFrom,
            clockTo,
            sceneFrom,
            sceneTo,
          );
        }
      } else {
        for (let iteration = last; iteration >= first; iteration -= 1) {
          this.emitNestedChildIteration(
            childIndex,
            child,
            iteration,
            clockFrom,
            clockTo,
            sceneFrom,
            sceneTo,
          );
        }
      }
    }
  }

  private emitNestedChildIteration(
    childIndex: number,
    child: IRLoop,
    iteration: number,
    clockFrom: number,
    clockTo: number,
    sceneFrom: number,
    sceneTo: number,
  ): void {
    const iterationStart = child.startSeconds + iteration * child.durationSeconds;
    const forward = clockTo > clockFrom;
    const clippedFrom = forward
      ? Math.max(clockFrom, iterationStart)
      : Math.min(clockFrom, iterationStart + child.durationSeconds);
    const clippedTo = forward
      ? Math.min(clockTo, iterationStart + child.durationSeconds)
      : Math.max(clockTo, iterationStart);
    if (forward ? clippedFrom >= clippedTo : clippedFrom <= clippedTo) return;
    const phaseFrom = clippedFrom - iterationStart;
    const phaseTo = clippedTo - iterationStart;
    const localFrom =
      child.yoyo && iteration % 2 === 1 ? child.durationSeconds - phaseFrom : phaseFrom;
    const localTo = child.yoyo && iteration % 2 === 1 ? child.durationSeconds - phaseTo : phaseTo;
    const sceneStart =
      sceneFrom + ((clippedFrom - clockFrom) / (clockTo - clockFrom)) * (sceneTo - sceneFrom);
    const sceneEnd =
      sceneFrom + ((clippedTo - clockFrom) / (clockTo - clockFrom)) * (sceneTo - sceneFrom);
    this.emitNestedChildren(childIndex, localFrom, localTo, sceneStart, sceneEnd);
  }

  private emitLoopAt(
    loop: IRLoop,
    iteration: number,
    boundary: number,
    clockFrom: number,
    clockTo: number,
    sceneFrom: number,
    sceneTo: number,
  ): void {
    const fraction = (boundary - clockFrom) / (clockTo - clockFrom);
    this.emit(this.loopListeners, {
      loopId: loop.id,
      iteration,
      timeSeconds: sceneFrom + (sceneTo - sceneFrom) * fraction,
    });
  }

  private subscribe<T>(listeners: Listener<T>[], listener: Listener<T>): Unsubscribe {
    listeners.push(listener);
    return () => {
      const index = listeners.indexOf(listener);
      if (index >= 0) listeners.splice(index, 1);
    };
  }

  private emit<T>(listeners: readonly Listener<T>[], event: T): void {
    for (let index = 0; index < listeners.length; index += 1) listeners[index]!(event);
  }
}

/** Create a requestAnimationFrame-backed scheduler without reading browser globals until play(). */
export function createTimelineScheduler(
  ir: SceneIR,
  options: SchedulerOptions = {},
): TimelineScheduler {
  return new TimelineScheduler(ir, options);
}

function createBrowserFrameDriver(): FrameDriver {
  return {
    requestFrame(callback) {
      if (typeof globalThis.requestAnimationFrame !== "function") {
        throw new Error(
          "requestAnimationFrame is unavailable; provide a FrameDriver or use deterministic advance().",
        );
      }
      return globalThis.requestAnimationFrame(callback);
    },
    cancelFrame(handle) {
      if (typeof globalThis.cancelAnimationFrame === "function")
        globalThis.cancelAnimationFrame(handle);
    },
  };
}
