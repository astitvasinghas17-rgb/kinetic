import type { EasingSpec, ObjectDefinition } from "./ast.js";
import type { IRColor } from "./color.js";

/** A compiled drawable object without source-only parser metadata. */
export type IRObject = Omit<ObjectDefinition, "location" | "properties"> & {
  readonly properties: Readonly<Record<string, IRValue>>;
};

/** A number or a pre-parsed color in straight-alpha sRGB. */
export type IRValue = number | IRColor;

/** Current version of the serialized Kinetic IR contract. */
export const IR_SCHEMA_VERSION = 4;

/** One resolved property transition on a compiled track. */
export interface IRKeyframe {
  /** Scene-time start, or loop-local start when loopId is present. */
  readonly startSeconds: number;
  /** Transition duration in seconds. */
  readonly durationSeconds: number;
  /** Starting property value. */
  readonly from: IRValue;
  /** Ending property value. */
  readonly to: IRValue;
  /** Interpolation curve retained for evaluation by the runtime. */
  readonly easing: EasingSpec;
  /** Source declaration order, used to break equal-start ties deterministically. */
  readonly order: number;
  /** Loop whose local clock controls this keyframe, if any. */
  readonly loopId?: string;
}

/** Runtime loop metadata; iteration expansion is deferred to sampling. */
export interface IRLoop {
  /** Stable loop identifier within this timeline. */
  readonly id: string;
  /** Parent-relative loop start in seconds. */
  readonly startSeconds: number;
  /** Duration of one loop iteration in seconds. */
  readonly durationSeconds: number;
  /** Number of iterations, or "infinite" for an unbounded loop. */
  readonly count: number | "infinite";
  /** Whether every other iteration runs in reverse. */
  readonly yoyo: boolean;
  /** Enclosing loop identifier for nested loops. */
  readonly parentId?: string;
}

/** A flat property track associated with one scene object. */
export interface IRTrack {
  /** Stable identifier within its timeline. */
  readonly id: string;
  /** Object receiving the property updates. */
  readonly objectId: string;
  /** Animated property name. */
  readonly property: string;
  /** Time-sorted transitions for this property. */
  readonly keyframes: readonly IRKeyframe[];
}

/** A compiled timeline with absolute labels and tracks. */
export interface IRTimeline {
  /** Timeline identifier. */
  readonly name: string;
  /** Color interpolation space used for fill transitions. */
  readonly colorSpace: "srgb" | "linear-srgb";
  /** Timeline labels in seconds. */
  readonly labels: Readonly<Record<string, number>>;
  /** Flat property tracks. */
  readonly tracks: readonly IRTrack[];
  /** Loop metadata evaluated by the runtime without expanding keyframes. */
  readonly loops: readonly IRLoop[];
  /** Latest keyframe end in seconds. */
  readonly durationSeconds: number | "infinite";
}

/** Versioned, JSON-serializable compiled scene representation. */
export interface SceneIR {
  /** The serialized IR contract version. */
  readonly schemaVersion: typeof IR_SCHEMA_VERSION;
  /** Scene identifier. */
  readonly name: string;
  /** Logical scene width. */
  readonly width: number;
  /** Logical scene height. */
  readonly height: number;
  /** Drawable objects and their initial properties. */
  readonly objects: readonly IRObject[];
  /** Compiled timelines. */
  readonly timelines: readonly IRTimeline[];
  /** Maximum duration across timelines. */
  readonly durationSeconds: number | "infinite";
}
