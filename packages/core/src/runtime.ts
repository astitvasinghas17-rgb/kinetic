import { evaluateEasing } from "./easing.js";
import { interpolateColorInto } from "./color.js";
import type { IRKeyframe, IRLoop, IRValue, IRTimeline, SceneIR } from "./ir.js";

/** Flat sampled state: each numeric or string channel is addressed by its channel index. */
export interface SampledSceneState {
  /** All scene objects, including those without a declared property channel. */
  readonly objectIds: readonly string[];
  /** Scene object identifier for every channel. */
  readonly channelObjectIds: readonly string[];
  /** Property name for every channel. */
  readonly channelProperties: readonly string[];
  /** Numeric property channels, with colors set to zero. */
  readonly numbers: Float64Array;
  /** sRGB RGBA values, four consecutive entries per channel. */
  readonly colors: Float64Array;
}

/** Mutable output storage allocated once and reusable by the sampler and scheduler. */
export type SceneStateBuffer = SampledSceneState;

interface PreparedLoop {
  readonly source: IRLoop;
  readonly parentIndex: number;
}

interface PreparedTrackGroup {
  readonly frames: readonly IRKeyframe[];
  readonly frameIndexes: Uint32Array;
  readonly startTimes: Float64Array;
  readonly loopChain: Int32Array;
  readonly channelIndex: number;
}

/** A reusable, pre-indexed sampler for one IR timeline. */
export interface SceneSampler {
  /** Selected timeline's duration, or "infinite" for an unbounded timeline. */
  readonly durationSeconds: number | "infinite";
  /** Allocate a state buffer with the sampler's stable channel layout. */
  createState(): SceneStateBuffer;
  /** Fill a caller-owned state buffer without allocating. */
  sampleInto(timeSeconds: number, output: SceneStateBuffer): void;
  /** Return a newly allocated state snapshot at the requested time. */
  sample(timeSeconds: number): SampledSceneState;
}

/** Build binary-search indexes and reusable sampling metadata for a compiled scene. */
export function createSceneSampler(ir: SceneIR, timelineName?: string): SceneSampler {
  const timeline = findTimeline(ir, timelineName);
  const loops = prepareLoops(timeline.loops);
  const channelMap = new Map<string, number>();
  const objectIds = ir.objects.map((object) => object.id);
  const channelObjectIds: string[] = [];
  const channelProperties: string[] = [];
  const defaultNumbers: number[] = [];
  const defaultColors: number[] = [];

  const ensureChannel = (objectId: string, property: string, initial: IRValue): number => {
    const key = `${objectId}\u0000${property}`;
    const existing = channelMap.get(key);
    if (existing !== undefined) return existing;
    const index = channelObjectIds.length;
    channelMap.set(key, index);
    channelObjectIds.push(objectId);
    channelProperties.push(property);
    if (typeof initial === "number") {
      defaultNumbers.push(initial);
      defaultColors.push(0, 0, 0, 0);
    } else {
      defaultNumbers.push(0);
      defaultColors.push(initial.r, initial.g, initial.b, initial.a);
    }
    return index;
  };

  for (const object of ir.objects) {
    for (const [property, value] of Object.entries(object.properties)) {
      ensureChannel(object.id, property, value);
    }
  }

  const groups: PreparedTrackGroup[] = [];
  for (const track of timeline.tracks) {
    if (track.keyframes.length === 0) continue;
    const channelIndex = ensureChannel(track.objectId, track.property, track.keyframes[0]!.from);
    const groupedFrames = new Map<string, IRKeyframe[]>();
    for (const keyframe of track.keyframes) {
      const key = keyframe.loopId ?? "";
      const frames = groupedFrames.get(key) ?? [];
      frames.push(keyframe);
      groupedFrames.set(key, frames);
    }
    for (const [loopId, frames] of groupedFrames) {
      frames.sort(
        (left, right) => left.startSeconds - right.startSeconds || left.order - right.order,
      );
      const loopChain = loopId === "" ? [] : getLoopChain(loops, loopId);
      groups.push({
        frames,
        frameIndexes: Uint32Array.from(frames.map((_frame, index) => index)),
        startTimes: Float64Array.from(frames.map((frame) => frame.startSeconds)),
        loopChain: Int32Array.from(loopChain),
        channelIndex,
      });
    }
  }

  const channelCount = channelObjectIds.length;
  const initialNumbers = Float64Array.from(defaultNumbers);
  const initialColors = Float64Array.from(defaultColors);
  const winningOrders = new Int32Array(channelCount);
  const createState = (): SceneStateBuffer => ({
    objectIds,
    channelObjectIds,
    channelProperties,
    numbers: initialNumbers.slice(),
    colors: initialColors.slice(),
  });

  const sampleInto = (timeSeconds: number, output: SceneStateBuffer): void => {
    if (Number.isNaN(timeSeconds)) throw new RangeError("Sample time must not be NaN.");
    if (
      output.channelObjectIds !== channelObjectIds ||
      output.objectIds !== objectIds ||
      output.numbers.length !== channelCount ||
      output.colors.length !== channelCount * 4
    ) {
      throw new RangeError("Output state buffer does not match this scene sampler.");
    }
    if (!Number.isFinite(timeSeconds)) throw new RangeError("Sample time must be finite.");
    const time = Math.max(
      0,
      timeline.durationSeconds === "infinite"
        ? timeSeconds
        : Math.min(timeSeconds, timeline.durationSeconds),
    );
    output.numbers.set(initialNumbers);
    output.colors.set(initialColors);
    winningOrders.fill(-1);

    for (let groupIndex = 0; groupIndex < groups.length; groupIndex += 1) {
      const group = groups[groupIndex]!;
      let localTime = time;
      let active = true;
      for (let chainIndex = 0; chainIndex < group.loopChain.length; chainIndex += 1) {
        const loopIndex = group.loopChain[chainIndex]!;
        const loop = loops[loopIndex]!;
        const loopSource = loop.source;
        const elapsed = localTime - loopSource.startSeconds;
        if (elapsed < 0) {
          active = false;
          break;
        }
        const totalDuration =
          loopSource.count === "infinite"
            ? Number.POSITIVE_INFINITY
            : loopSource.durationSeconds * loopSource.count;
        let iteration: number;
        let phase: number;
        if (elapsed >= totalDuration) {
          iteration = loopSource.count === "infinite" ? 0 : loopSource.count - 1;
          phase = loopSource.durationSeconds;
        } else {
          iteration = Math.floor(elapsed / loopSource.durationSeconds);
          phase = elapsed - iteration * loopSource.durationSeconds;
        }
        localTime =
          loopSource.yoyo && iteration % 2 === 1 ? loopSource.durationSeconds - phase : phase;
      }
      if (!active) continue;

      const sortedIndex = findLatestFrameIndex(group.startTimes, localTime);
      if (sortedIndex < 0) continue;
      const frameIndex = group.frameIndexes[sortedIndex]!;
      const frame = group.frames[frameIndex]!;
      const channel = group.channelIndex;
      if (frame.order < winningOrders[channel]!) continue;
      winningOrders[channel] = frame.order;

      const progress =
        frame.durationSeconds === 0
          ? 1
          : Math.min(1, Math.max(0, (localTime - frame.startSeconds) / frame.durationSeconds));
      const eased =
        progress === 0 || progress === 1
          ? progress
          : evaluateEasing(frame.easing, progress, frame.durationSeconds);
      if (typeof frame.from === "number" && typeof frame.to === "number") {
        output.numbers[channel] = frame.from + (frame.to - frame.from) * eased;
      } else if (typeof frame.from !== "number" && typeof frame.to !== "number") {
        const colorOffset = channel * 4;
        interpolateColorInto(
          frame.from,
          frame.to,
          eased,
          timeline.colorSpace,
          output.colors,
          colorOffset,
        );
        output.numbers[channel] = 0;
      } else {
        throw new RangeError("Animation endpoint types do not match.");
      }
    }
  };

  return {
    durationSeconds: timeline.durationSeconds,
    createState,
    sampleInto,
    sample(timeSeconds: number): SampledSceneState {
      const state = createState();
      sampleInto(timeSeconds, state);
      return state;
    },
  };
}

/** Sample a compiled scene without changing the IR or retaining playback history. */
export function sampleScene(
  ir: SceneIR,
  timeSeconds: number,
  timelineName?: string,
): SampledSceneState {
  return createSceneSampler(ir, timelineName).sample(timeSeconds);
}

/**
 * Return a static reduced-motion pose: the final state for finite timelines or
 * the initial state for unbounded timelines, without advancing loop animations.
 */
export function sampleReducedMotionScene(ir: SceneIR, timelineName?: string): SampledSceneState {
  const sampler = createSceneSampler(ir, timelineName);
  return sampler.sample(sampler.durationSeconds === "infinite" ? 0 : sampler.durationSeconds);
}

function findTimeline(ir: SceneIR, timelineName?: string): IRTimeline {
  if (ir.schemaVersion !== 4)
    throw new RangeError(`Unsupported Kinetic IR schema version "${ir.schemaVersion}".`);
  const timeline =
    timelineName === undefined
      ? ir.timelines[0]
      : ir.timelines.find((candidate) => candidate.name === timelineName);
  if (timeline === undefined) {
    throw new RangeError(
      timelineName === undefined
        ? "Scene IR does not contain a timeline."
        : `Scene IR does not contain timeline "${timelineName}".`,
    );
  }
  return timeline;
}

function prepareLoops(source: readonly IRLoop[]): PreparedLoop[] {
  const indexes = new Map<string, number>();
  const prepared = source.map((loop, index): PreparedLoop => {
    if (
      loop.id.length === 0 ||
      !Number.isFinite(loop.startSeconds) ||
      !Number.isFinite(loop.durationSeconds) ||
      loop.durationSeconds <= 0 ||
      (loop.count !== "infinite" && (!Number.isInteger(loop.count) || loop.count < 1))
    ) {
      throw new RangeError(`Loop "${loop.id}" has invalid metadata.`);
    }
    if (indexes.has(loop.id)) throw new RangeError(`Duplicate loop identifier "${loop.id}".`);
    indexes.set(loop.id, index);
    return { source: loop, parentIndex: loop.parentId === undefined ? -1 : -2 };
  });
  for (let index = 0; index < source.length; index += 1) {
    const parentId = source[index]!.parentId;
    if (parentId === undefined) continue;
    const parentIndex = indexes.get(parentId);
    if (parentIndex === undefined || parentIndex >= index) {
      throw new RangeError(`Loop "${source[index]!.id}" references a missing or forward parent.`);
    }
    prepared[index] = { source: source[index]!, parentIndex };
  }
  return prepared;
}

function getLoopChain(loops: readonly PreparedLoop[], loopId: string): number[] {
  let index = loops.findIndex((loop) => loop.source.id === loopId);
  if (index < 0) throw new RangeError(`Keyframe references unknown loop "${loopId}".`);
  const reverseChain: number[] = [];
  while (index >= 0) {
    reverseChain.push(index);
    index = loops[index]!.parentIndex;
  }
  reverseChain.reverse();
  return reverseChain;
}

function findLatestFrameIndex(startTimes: Float64Array, timeSeconds: number): number {
  let low = 0;
  let high = startTimes.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (startTimes[middle]! <= timeSeconds) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}
