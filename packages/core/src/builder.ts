import type {
  AnimatableProperty,
  AnimationStatement,
  ColorSpace,
  EasingSpec,
  GroupStatement,
  LabelStatement,
  LoopStatement,
  ObjectDefinition,
  SceneDefinition,
  StaggerStatement,
  TimeExpression,
  TimelineDefinition,
  TimelineStatement,
  Value,
} from "./ast.js";
import { ANIMATABLE_PROPERTIES } from "./ast.js";
import { compileScene } from "./compiler.js";
import type { SceneIR } from "./ir.js";

const BUILDER_LOCATION = { offset: 0, line: 1, column: 1 } as const;
const DEFAULT_EASING: EasingSpec = { type: "named", name: "linear" };

/** Typed property endpoint map accepted by {@link animateAt}. */
export type AnimationValues = Partial<
  Readonly<Record<AnimatableProperty, readonly [from: Value, to: Value]>>
>;

/** Optional metadata for a timeline. */
export interface TimelineOptions {
  /** Explicit playback/export window required when the timeline contains an infinite loop. */
  readonly durationSeconds?: number;
  /** Fill interpolation space; defaults to sRGB. */
  readonly colorSpace?: ColorSpace;
}

/** Create a chainable typed scene definition builder. */
export function scene(name: string, width: number, height: number): SceneBuilder {
  return new SceneBuilder(name, width, height);
}

/** A minimal fluent builder that compiles through the same pipeline as DSL input. */
export class SceneBuilder {
  private readonly objects: ObjectDefinition[] = [];
  private readonly timelines: TimelineDefinition[] = [];

  /**
   * Create a scene builder.
   * @param name Scene identifier.
   * @param width Logical scene width.
   * @param height Logical scene height.
   */
  constructor(
    private readonly name: string,
    private readonly width: number,
    private readonly height: number,
  ) {}

  /**
   * Add a rectangle object.
   * @param id Unique scene object identifier.
   * @param properties Initial drawable properties.
   * @returns This builder for chaining.
   */
  shape(id: string, properties: Readonly<Record<string, Value>>): this {
    this.objects.push({
      id,
      kind: "shape",
      shape: "rect",
      properties: { ...properties },
      location: BUILDER_LOCATION,
    });
    return this;
  }

  /**
   * Add a text object.
   * @param id Unique scene object identifier.
   * @param content Text content.
   * @param properties Initial drawable properties.
   * @returns This builder for chaining.
   */
  text(id: string, content: string, properties: Readonly<Record<string, Value>>): this {
    this.objects.push({
      id,
      kind: "text",
      text: content,
      properties: { ...properties },
      location: BUILDER_LOCATION,
    });
    return this;
  }

  /**
   * Add an image object.
   * @param id Unique scene object identifier.
   * @param src Image URL or path.
   * @param width Logical image width.
   * @param height Logical image height.
   * @param properties Additional initial transform and appearance properties.
   * @returns This builder for chaining.
   */
  image(
    id: string,
    src: string,
    width: number,
    height: number,
    properties: Readonly<Record<string, Value>> = {},
  ): this {
    this.objects.push({
      id,
      kind: "image",
      src,
      properties: { width, height, ...properties },
      location: BUILDER_LOCATION,
    });
    return this;
  }

  /**
   * Add a named timeline.
   * @param name Timeline identifier.
   * @param statements Timeline declarations.
   * @returns This builder for chaining.
   */
  timeline(
    name: string,
    statements: readonly TimelineStatement[],
    options: TimelineOptions = {},
  ): this {
    this.timelines.push({
      name,
      statements: [...statements],
      location: BUILDER_LOCATION,
      ...(options.durationSeconds === undefined
        ? {}
        : { durationSeconds: options.durationSeconds }),
      ...(options.colorSpace === undefined ? {} : { colorSpace: options.colorSpace }),
    });
    return this;
  }

  /** Return an immutable scene definition suitable for compilation. */
  build(): SceneDefinition {
    return {
      name: this.name,
      width: this.width,
      height: this.height,
      objects: [...this.objects],
      timelines: [...this.timelines],
    };
  }

  /** Compile this builder's scene to the versioned Kinetic IR. */
  compile(): SceneIR {
    return compileScene(this.build());
  }
}

/** Create an absolute timeline time in seconds. */
export function absoluteTime(seconds: number): TimeExpression {
  return { type: "absolute", seconds };
}

/** Reference a declared timeline label. */
export function labelTime(name: string): TimeExpression {
  return { type: "label", name };
}

/** Reference the earliest animation start for an object, with an optional offset. */
export function objectStart(objectId: string, offsetSeconds = 0): TimeExpression {
  return { type: "object-boundary", objectId, boundary: "start", offsetSeconds };
}

/** Reference the latest animation end for an object, with an optional offset. */
export function objectEnd(objectId: string, offsetSeconds = 0): TimeExpression {
  return { type: "object-boundary", objectId, boundary: "end", offsetSeconds };
}

/** Create one typed animation statement from property endpoint pairs. */
export function animateAt(
  time: TimeExpression,
  target: string,
  values: AnimationValues,
  durationSeconds: number,
  easing: EasingSpec = DEFAULT_EASING,
): AnimationStatement {
  const properties = ANIMATABLE_PROPERTIES.flatMap((property) => {
    const endpoints = values[property];
    return endpoints === undefined ? [] : [{ property, from: endpoints[0], to: endpoints[1] }];
  });
  return {
    type: "animation",
    time,
    target,
    properties,
    durationSeconds,
    easing,
    location: BUILDER_LOCATION,
  };
}

/** Create a timeline label statement. */
export function label(name: string, time: TimeExpression): LabelStatement {
  return { type: "label", name, time, location: BUILDER_LOCATION };
}

/** Create an organizational timeline group. */
export function group(name: string, statements: readonly TimelineStatement[]): GroupStatement {
  return { type: "group", name, statements: [...statements], location: BUILDER_LOCATION };
}

/** Create a finite repeated timeline block, optionally reversing alternate iterations. */
export function loop(
  count: number | "infinite",
  statements: readonly TimelineStatement[],
  yoyo = false,
): LoopStatement {
  return { type: "loop", count, yoyo, statements: [...statements], location: BUILDER_LOCATION };
}

/** Create a block replicated across objects with a per-object time offset. */
export function stagger(
  objectIds: readonly string[],
  eachSeconds: number,
  statements: readonly TimelineStatement[],
): StaggerStatement {
  return {
    type: "stagger",
    objectIds: [...objectIds],
    eachSeconds,
    statements: [...statements],
    location: BUILDER_LOCATION,
  };
}
