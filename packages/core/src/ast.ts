import type { SourceLocation } from "./errors.js";

/** A serializable value accepted by object declarations and animation endpoints. */
export type Value = number | string;

/** Color interpolation space used for fill transitions. */
export type ColorSpace = "srgb" | "linear-srgb";

/** Properties accepted by Kinetic animation declarations. */
export const ANIMATABLE_PROPERTIES = [
  "x",
  "y",
  "scale",
  "rotate",
  "opacity",
  "fill",
  "width",
  "height",
  "radius",
  "blur",
] as const;

/** A property that can be animated. */
export type AnimatableProperty = (typeof ANIMATABLE_PROPERTIES)[number];

/** Named easing curves accepted by the DSL and typed scene builder. */
export const NAMED_EASINGS = [
  "linear",
  "inQuad",
  "outQuad",
  "inOutQuad",
  "inCubic",
  "outCubic",
  "inOutCubic",
  "inQuart",
  "outQuart",
  "inOutQuart",
  "inExpo",
  "outExpo",
  "inOutExpo",
  "inBack",
  "outBack",
  "inOutBack",
] as const;

/** A named easing curve or analytically evaluated spring configuration. */
export type EasingSpec =
  | { readonly type: "named"; readonly name: string }
  | { readonly type: "spring"; readonly stiffness: number; readonly damping: number };

/** A timeline start expressed as an absolute time, label, or object boundary. */
export type TimeExpression =
  | { readonly type: "absolute"; readonly seconds: number }
  | { readonly type: "label"; readonly name: string }
  | {
      readonly type: "object-boundary";
      readonly objectId: string;
      readonly boundary: "start" | "end";
      readonly offsetSeconds: number;
    };

/** An object declared in the scene. */
export interface ObjectDefinition {
  readonly id: string;
  readonly kind: "shape" | "text" | "image";
  readonly shape?: "rect";
  readonly text?: string;
  readonly src?: string;
  readonly properties: Readonly<Record<string, Value>>;
  readonly location: SourceLocation;
}

/** One animated property and its endpoints. */
export interface PropertyAnimation {
  readonly property: AnimatableProperty;
  readonly from: Value;
  readonly to: Value;
}

/** An animation declaration before compilation. */
export interface AnimationStatement {
  readonly type: "animation";
  readonly time: TimeExpression;
  readonly target: string;
  readonly properties: readonly PropertyAnimation[];
  readonly durationSeconds: number;
  readonly easing: EasingSpec;
  readonly location: SourceLocation;
  readonly reversed?: boolean;
  readonly staggerOffsetSeconds?: number;
}

/** A timeline label declaration. */
export interface LabelStatement {
  readonly type: "label";
  readonly name: string;
  readonly time: TimeExpression;
  readonly location: SourceLocation;
}

/** An organizational group whose children share their parent's timing origin. */
export interface GroupStatement {
  readonly type: "group";
  readonly name: string;
  readonly statements: readonly TimelineStatement[];
  readonly location: SourceLocation;
}

/** A finite repeated block, optionally reversing endpoints on alternate iterations. */
export interface LoopStatement {
  readonly type: "loop";
  readonly count: number | "infinite";
  readonly yoyo: boolean;
  readonly statements: readonly TimelineStatement[];
  readonly location: SourceLocation;
}

/** A block replicated across object identifiers with increasing time offsets. */
export interface StaggerStatement {
  readonly type: "stagger";
  readonly objectIds: readonly string[];
  readonly eachSeconds: number;
  readonly statements: readonly TimelineStatement[];
  readonly location: SourceLocation;
}

/** Any statement accepted in a timeline block. */
export type TimelineStatement =
  AnimationStatement | LabelStatement | GroupStatement | LoopStatement | StaggerStatement;

/** A parsed named timeline. */
export interface TimelineDefinition {
  readonly name: string;
  readonly durationSeconds?: number;
  readonly colorSpace?: ColorSpace;
  readonly statements: readonly TimelineStatement[];
  readonly location: SourceLocation;
}

/** The syntax tree produced by parsing a complete scene. */
export interface SceneDefinition {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly objects: readonly ObjectDefinition[];
  readonly timelines: readonly TimelineDefinition[];
}
