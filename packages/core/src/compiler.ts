import type {
  AnimationStatement,
  AnimatableProperty,
  SceneDefinition,
  TimelineStatement,
  Value,
} from "./ast.js";
import { ANIMATABLE_PROPERTIES, NAMED_EASINGS } from "./ast.js";
import { parseColor, type IRColor } from "./color.js";
import { KineticError, type SourceLocation } from "./errors.js";
import {
  IR_SCHEMA_VERSION,
  type IRKeyframe,
  type IRLoop,
  type IRTrack,
  type IRTimeline,
  type SceneIR,
} from "./ir.js";
import { parseScene } from "./parser.js";

interface Interval {
  readonly start: number;
  readonly end: number;
}

interface CompiledSegment extends IRKeyframe {
  readonly order: number;
}

interface CompiledAnimation extends AnimationStatement {
  readonly compiledLoopId?: string;
}

/** Parse and compile DSL source or a parsed scene into deterministic, absolute-time IR. */
export function compileScene(source: string | SceneDefinition): SceneIR {
  const scene = typeof source === "string" ? parseScene(source) : source;
  validateScene(scene);
  const objectIds = new Set(scene.objects.map((object) => object.id));
  const timelines = scene.timelines.map((timeline): IRTimeline => {
    const labels: Record<string, number> = Object.create(null) as Record<string, number>;
    const expanded: CompiledAnimation[] = [];
    const loops: IRLoop[] = [];
    expandStatements(timeline.statements, expanded, labels, loops, 0, false);

    for (const animation of expanded) {
      if (!objectIds.has(animation.target)) {
        throw new KineticError(
          `Unknown animation target "${animation.target}"`,
          animation.location,
          "Declare this object in the scene or correct the target name.",
        );
      }
    }

    const indexesByObject = new Map<string, number[]>();
    expanded.forEach((animation, index) => {
      const indexes = indexesByObject.get(animation.target) ?? [];
      indexes.push(index);
      indexesByObject.set(animation.target, indexes);
    });

    const dependencies = expanded.map((animation) => {
      if (animation.time.type !== "object-boundary") return [];
      const indexes = indexesByObject.get(animation.time.objectId);
      if (indexes === undefined) {
        throw new KineticError(
          `Unknown object time reference "${animation.time.objectId}.${animation.time.boundary}"`,
          animation.location,
          "Reference an object that has at least one animation in this timeline.",
        );
      }
      return indexes;
    });
    const intervals = resolveIntervals(expanded, dependencies, labels);
    const grouped = new Map<string, CompiledSegment[]>();

    expanded.forEach((animation, index) => {
      const startSeconds = intervals[index]!.start;
      animation.properties.forEach((property) => {
        const fromValue = validateEndpoint(property.property, property.from, animation);
        const toValue = validateEndpoint(property.property, property.to, animation);
        const key = `${animation.target}\u0000${property.property}`;
        const segments = grouped.get(key) ?? [];
        segments.push({
          startSeconds,
          durationSeconds: animation.durationSeconds,
          from: animation.reversed ? toValue : fromValue,
          to: animation.reversed ? fromValue : toValue,
          easing: animation.easing,
          order: index,
          ...(animation.compiledLoopId === undefined ? {} : { loopId: animation.compiledLoopId }),
        });
        grouped.set(key, segments);
      });
    });

    const tracks: IRTrack[] = [];
    for (const [key, segments] of grouped) {
      const separatorIndex = key.indexOf("\u0000");
      const objectId = key.slice(0, separatorIndex);
      const property = key.slice(separatorIndex + 1);
      segments.sort(
        (left, right) => left.startSeconds - right.startSeconds || left.order - right.order,
      );
      tracks.push({
        id: `${timeline.name}/${objectId}/${property}`,
        objectId,
        property,
        keyframes: segments,
      });
    }
    tracks.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
    const trackDuration = tracks.reduce(
      (latest, track) =>
        track.keyframes.reduce(
          (trackLatest, frame) => Math.max(trackLatest, frame.startSeconds + frame.durationSeconds),
          latest,
        ),
      0,
    );
    const loopDuration = loops.reduce<number | "infinite">((latest, loop) => {
      if (loop.parentId !== undefined) return latest;
      if (loop.count === "infinite") return "infinite";
      if (latest === "infinite") return latest;
      return Math.max(latest, loop.startSeconds + loop.durationSeconds * loop.count);
    }, 0);
    if (timeline.durationSeconds !== undefined && loopDuration !== "infinite") {
      throw new KineticError(
        "An explicit timeline duration is only valid when the timeline contains an infinite loop",
        timeline.location,
        "Remove duration or add a top-level infinite loop.",
      );
    }
    if (
      timeline.durationSeconds !== undefined &&
      (!Number.isFinite(timeline.durationSeconds) || timeline.durationSeconds <= 0)
    ) {
      throw new KineticError(
        "Timeline duration must be a positive finite number",
        timeline.location,
        "Use an export duration greater than zero seconds.",
      );
    }
    const inferredDuration =
      loopDuration === "infinite" ? "infinite" : Math.max(trackDuration, loopDuration);
    const durationSeconds = timeline.durationSeconds ?? inferredDuration;
    return {
      name: timeline.name,
      colorSpace: timeline.colorSpace ?? "srgb",
      labels,
      tracks,
      loops,
      durationSeconds,
    };
  });

  return {
    schemaVersion: IR_SCHEMA_VERSION,
    name: scene.name,
    width: scene.width,
    height: scene.height,
    objects: scene.objects.map(({ location, ...object }) => ({
      ...object,
      properties: Object.fromEntries(
        Object.entries(object.properties).map(([property, value]) => [
          property,
          compileObjectValue(property, value, location),
        ]),
      ),
    })),
    timelines,
    durationSeconds: timelines.reduce<number | "infinite">((latest, timeline) => {
      if (latest === "infinite" || timeline.durationSeconds === "infinite") return "infinite";
      return Math.max(latest, timeline.durationSeconds);
    }, 0),
  };
}

function expandStatements(
  statements: readonly TimelineStatement[],
  animations: CompiledAnimation[],
  labels: Record<string, number>,
  loops: IRLoop[],
  offsetSeconds: number,
  inLoop: boolean,
  staggerOffsetSeconds = 0,
  staggerTarget?: string,
  reversed = false,
  inStagger = false,
  currentLoopId?: string,
): void {
  for (const statement of statements) {
    switch (statement.type) {
      case "animation": {
        validateAnimation(statement);
        const time = statement.time;
        if (inLoop && time.type !== "absolute") {
          throw new KineticError(
            "Loop animations must use absolute local times",
            statement.location,
            "Use a literal time such as 0s inside the loop, then reference the expanded animation outside it.",
          );
        }
        animations.push({
          ...statement,
          time:
            time.type === "absolute"
              ? { type: "absolute", seconds: time.seconds + offsetSeconds }
              : time,
          target:
            statement.target === "item"
              ? requireStaggerTarget(statement, staggerTarget)
              : statement.target,
          reversed: Boolean(statement.reversed) !== reversed,
          staggerOffsetSeconds: (statement.staggerOffsetSeconds ?? 0) + staggerOffsetSeconds,
          ...(currentLoopId === undefined ? {} : { compiledLoopId: currentLoopId }),
        });
        break;
      }
      case "label":
        if (inLoop || inStagger) {
          throw new KineticError(
            "Labels cannot be declared inside loops or stagger blocks",
            statement.location,
            "Declare the label outside the loop or stagger block.",
          );
        }
        if (statement.time.type !== "absolute") {
          throw new KineticError(
            "Labels must use an absolute time",
            statement.location,
            "Assign a literal time such as label intro = 0.5s.",
          );
        }
        if (Object.hasOwn(labels, statement.name)) {
          throw new KineticError(
            `Duplicate label "${statement.name}"`,
            statement.location,
            "Give each label in a timeline a unique name.",
          );
        }
        labels[statement.name] = statement.time.seconds;
        break;
      case "group":
        expandStatements(
          statement.statements,
          animations,
          labels,
          loops,
          offsetSeconds,
          inLoop,
          staggerOffsetSeconds,
          staggerTarget,
          reversed,
          inStagger,
          currentLoopId,
        );
        break;
      case "loop": {
        validateLoop(statement.count, statement.location);
        const iterationDuration = measureLoopDuration(statement.statements);
        if (!(iterationDuration > 0)) {
          throw new KineticError(
            "A loop body must have positive duration",
            statement.location,
            "Add an animation with a positive end time to the loop body.",
          );
        }
        if (inLoop && statement.count === "infinite") {
          throw new KineticError(
            "Infinite loops cannot be nested",
            statement.location,
            "Use a finite count for nested loops or move the infinite loop to the timeline level.",
          );
        }
        const id = `${loops.length}:${statement.location.offset}`;
        loops.push({
          id,
          startSeconds: offsetSeconds + staggerOffsetSeconds,
          durationSeconds: iterationDuration,
          count: statement.count,
          yoyo: statement.yoyo,
          ...(currentLoopId === undefined ? {} : { parentId: currentLoopId }),
        });
        expandStatements(
          statement.statements,
          animations,
          labels,
          loops,
          0,
          true,
          staggerOffsetSeconds,
          staggerTarget,
          reversed,
          inStagger,
          id,
        );
        break;
      }
      case "stagger": {
        validateStagger(statement);
        const resolvedTargets = new Set<string>();
        for (let index = 0; index < statement.objectIds.length; index += 1) {
          const listedObject = statement.objectIds[index]!;
          const objectId =
            listedObject === "item" ? requireStaggerTarget(statement, staggerTarget) : listedObject;
          if (resolvedTargets.has(objectId)) {
            throw new KineticError(
              `Stagger object "${objectId}" is listed more than once after item resolution`,
              statement.location,
              "Use each resolved object only once in the stagger list.",
            );
          }
          resolvedTargets.add(objectId);
          expandStatements(
            statement.statements,
            animations,
            labels,
            loops,
            offsetSeconds,
            inLoop,
            staggerOffsetSeconds + index * statement.eachSeconds,
            objectId,
            reversed,
            true,
            currentLoopId,
          );
        }
        break;
      }
    }
  }
}

function measureLoopDuration(statements: readonly TimelineStatement[]): number {
  let latest = 0;
  for (const statement of statements) {
    switch (statement.type) {
      case "animation":
        validateAnimation(statement);
        if (statement.time.type !== "absolute") {
          throw new KineticError(
            "Loop duration cannot be determined from a relative time reference",
            statement.location,
            "Use absolute local times inside a loop.",
          );
        }
        latest = Math.max(latest, statement.time.seconds + statement.durationSeconds);
        break;
      case "group":
        latest = Math.max(latest, measureLoopDuration(statement.statements));
        break;
      case "loop":
        validateLoop(statement.count, statement.location);
        if (statement.count === "infinite") {
          throw new KineticError(
            "Infinite loops cannot be nested",
            statement.location,
            "Use a finite count for nested loops or move the infinite loop to the timeline level.",
          );
        }
        latest = Math.max(latest, measureLoopDuration(statement.statements) * statement.count);
        break;
      case "stagger":
        validateStagger(statement);
        latest = Math.max(
          latest,
          measureLoopDuration(statement.statements) +
            (statement.objectIds.length - 1) * statement.eachSeconds,
        );
        break;
      case "label":
        throw new KineticError(
          "Labels cannot be declared inside loops or stagger blocks",
          statement.location,
          "Declare the label outside the loop or stagger block.",
        );
    }
  }
  return latest;
}

function resolveIntervals(
  animations: readonly CompiledAnimation[],
  dependencies: readonly (readonly number[])[],
  labels: Readonly<Record<string, number>>,
): Interval[] {
  const status = new Array<0 | 1 | 2>(animations.length).fill(0);
  const intervals = new Array<Interval | undefined>(animations.length);
  const stack: number[] = [];
  const resolve = (index: number): Interval => {
    const animation = animations[index]!;
    if (status[index] === 2) return intervals[index]!;
    if (status[index] === 1) {
      const cycleStart = stack.indexOf(index);
      const cycle = [...stack.slice(cycleStart), index];
      const isSelf = cycle.length === 2 && cycle[0] === cycle[1];
      const reference =
        animation.time.type === "object-boundary"
          ? `${animation.time.objectId}.${animation.time.boundary}`
          : animation.target;
      throw new KineticError(
        isSelf
          ? `Cyclic time reference: ${reference} depends on itself`
          : `Cyclic time reference involving ${cycle.map((item) => animations[item]!.target).join(" -> ")}`,
        animation.location,
        "Anchor one of these animations to an absolute time to break the cycle.",
      );
    }
    status[index] = 1;
    stack.push(index);
    for (const dependency of dependencies[index] ?? []) resolve(dependency);

    const startSeconds =
      resolveStart(animation, dependencies[index] ?? [], intervals, labels) +
      (animation.staggerOffsetSeconds ?? 0);
    const interval = { start: startSeconds, end: startSeconds + animation.durationSeconds };
    intervals[index] = interval;
    stack.pop();
    status[index] = 2;
    return interval;
  };

  animations.forEach((_animation, index) => resolve(index));
  return intervals.map((interval) => interval!);
}

function resolveStart(
  animation: AnimationStatement,
  dependencyIndexes: readonly number[],
  intervals: readonly (Interval | undefined)[],
  labels: Readonly<Record<string, number>>,
): number {
  const time = animation.time;
  switch (time.type) {
    case "absolute":
      return time.seconds;
    case "label": {
      const value = labels[time.name];
      if (value === undefined) {
        throw new KineticError(
          `Unknown timeline label "${time.name}"`,
          animation.location,
          "Declare the label in this timeline before referencing it.",
        );
      }
      return value;
    }
    case "object-boundary": {
      const resolved = dependencyIndexes.map((index) => {
        const interval = intervals[index];
        if (interval === undefined) {
          throw new Error(
            "Compiler invariant violated: dependency was not resolved before its dependent.",
          );
        }
        return interval;
      });
      if (resolved.length === 0) return time.offsetSeconds;
      const boundary =
        time.boundary === "start"
          ? Math.min(...resolved.map((interval) => interval.start))
          : Math.max(...resolved.map((interval) => interval.end));
      return boundary + time.offsetSeconds;
    }
  }
}

function validateEndpoint(
  property: string,
  value: Value,
  animation: AnimationStatement,
): number | IRColor {
  if (!ANIMATABLE_PROPERTIES.includes(property as AnimatableProperty)) {
    throw new KineticError(
      `Unsupported animated property "${property}"`,
      animation.location,
      `Use one of: ${ANIMATABLE_PROPERTIES.join(", ")}.`,
    );
  }
  if (property === "fill") {
    if (typeof value !== "string") {
      throw new KineticError(
        `Invalid ${property} endpoint`,
        animation.location,
        "Use a color string such as #fff.",
      );
    }
    return requireColor(value, animation.location);
  }
  if (typeof value !== "number") {
    throw new KineticError(
      `Invalid ${property} endpoint`,
      animation.location,
      "Use a numeric value for this property.",
    );
  }
  return value;
}

function requireColor(value: string, location: AnimationStatement["location"]): IRColor {
  const color = parseColor(value);
  if (color === undefined) {
    throw new KineticError(
      `Invalid color "${value}"`,
      location,
      "Use #RGB, #RGBA, #RRGGBB, #RRGGBBAA, rgb(), rgba(), or a CSS named color.",
    );
  }
  return color;
}

function compileObjectValue(
  property: string,
  value: Value,
  location: SourceLocation,
): number | IRColor {
  if (property === "fill") {
    if (typeof value !== "string") {
      throw new KineticError(
        "Invalid initial fill value",
        location,
        "Use a color string for fill.",
      );
    }
    return requireColor(value, location);
  }
  if (typeof value !== "number") {
    throw new KineticError(
      `Invalid initial value for object property "${property}"`,
      location,
      "Use a numeric value for this property.",
    );
  }
  return value;
}

function validateScene(scene: SceneDefinition): void {
  const sceneLocation = scene.objects[0]?.location ??
    scene.timelines[0]?.location ?? {
      offset: 0,
      line: 1,
      column: 1,
    };
  if (
    !Number.isFinite(scene.width) ||
    scene.width <= 0 ||
    !Number.isFinite(scene.height) ||
    scene.height <= 0
  ) {
    throw new KineticError(
      "Scene dimensions must be positive",
      sceneLocation,
      "Use positive finite width and height values.",
    );
  }
  if (scene.timelines.length === 0) {
    throw new KineticError(
      "A scene must contain at least one timeline",
      sceneLocation,
      "Add a timeline to the scene.",
    );
  }
  const objects = new Set<string>();
  for (const object of scene.objects) {
    if (objects.has(object.id)) {
      throw new KineticError(
        `Duplicate scene object "${object.id}"`,
        object.location,
        "Give each scene object a unique name.",
      );
    }
    objects.add(object.id);
    const allowedProperties =
      object.kind === "shape"
        ? new Set([
            "x",
            "y",
            "w",
            "h",
            "width",
            "height",
            "radius",
            "fill",
            "opacity",
            "scale",
            "rotate",
            "blur",
          ])
        : object.kind === "text"
          ? new Set([
              "x",
              "y",
              "width",
              "height",
              "size",
              "fill",
              "opacity",
              "scale",
              "rotate",
              "blur",
            ])
          : new Set([
              "x",
              "y",
              "w",
              "h",
              "width",
              "height",
              "radius",
              "fill",
              "opacity",
              "scale",
              "rotate",
              "blur",
            ]);
    if (object.kind === "image" && (typeof object.src !== "string" || object.src.length === 0)) {
      throw new KineticError(
        "Image src must be a non-empty string",
        object.location,
        "Provide a URL or path for this image.",
      );
    }
    if (object.kind === "image") {
      const width = object.properties.width ?? object.properties.w;
      const height = object.properties.height ?? object.properties.h;
      if (typeof width !== "number" || width <= 0 || typeof height !== "number" || height <= 0) {
        throw new KineticError(
          "Image width and height must be positive",
          object.location,
          "Set positive width and height values for this image.",
        );
      }
    }
    for (const property of Object.keys(object.properties)) {
      if (!allowedProperties.has(property)) {
        throw new KineticError(
          `Unknown object property "${property}"`,
          object.location,
          `Use one of: ${[...allowedProperties].join(", ")}.`,
        );
      }
      const value = object.properties[property];
      if (
        (property === "fill" && typeof value !== "string") ||
        (property !== "fill" && typeof value !== "number")
      ) {
        throw new KineticError(
          `Invalid initial value for object property "${property}"`,
          object.location,
          property === "fill"
            ? "Use a color string for fill."
            : "Use a numeric value for this property.",
        );
      }
      if (property === "fill") requireColor(String(value), object.location);
    }
  }
  const timelines = new Set<string>();
  for (const timeline of scene.timelines) {
    if (timelines.has(timeline.name)) {
      throw new KineticError(
        `Duplicate timeline "${timeline.name}"`,
        timeline.location,
        "Give each timeline a unique name.",
      );
    }
    timelines.add(timeline.name);
  }
}

function validateAnimation(animation: AnimationStatement): void {
  if (!Number.isFinite(animation.durationSeconds) || animation.durationSeconds < 0) {
    throw new KineticError(
      "Animation duration must be a non-negative finite number",
      animation.location,
      "Use a finite duration of zero or more seconds.",
    );
  }
  if (
    animation.time.type === "absolute" &&
    (!Number.isFinite(animation.time.seconds) || animation.time.seconds < 0)
  ) {
    throw new KineticError(
      "Animation start time must be a non-negative finite number",
      animation.location,
      "Use a finite absolute time of zero or more seconds.",
    );
  }
  if (
    animation.time.type === "object-boundary" &&
    (!Number.isFinite(animation.time.offsetSeconds) ||
      (animation.time.boundary !== "start" && animation.time.boundary !== "end"))
  ) {
    throw new KineticError(
      "Invalid object boundary time reference",
      animation.location,
      'Use ".start" or ".end" with a finite seconds offset.',
    );
  }
  if (animation.time.type === "label" && animation.time.name.length === 0) {
    throw new KineticError(
      "Invalid label time reference",
      animation.location,
      "Use a named timeline label.",
    );
  }
  if (
    !Number.isFinite(animation.staggerOffsetSeconds ?? 0) ||
    (animation.staggerOffsetSeconds ?? 0) < 0
  ) {
    throw new KineticError(
      "Stagger offset must be a non-negative finite duration",
      animation.location,
      "Use a finite offset of zero or more seconds.",
    );
  }
  if (animation.properties.length === 0) {
    throw new KineticError(
      "An animation must contain at least one property",
      animation.location,
      "Add a property transition to this animation.",
    );
  }
  const seen = new Set<string>();
  for (const property of animation.properties) {
    if (seen.has(property.property)) {
      throw new KineticError(
        `Property "${property.property}" is animated twice in one declaration`,
        animation.location,
        "Keep one transition for each property in an animation.",
      );
    }
    seen.add(property.property);
  }
  if (
    animation.easing.type === "named" &&
    !NAMED_EASINGS.includes(animation.easing.name as (typeof NAMED_EASINGS)[number])
  ) {
    throw new KineticError(
      `Unknown easing "${animation.easing.name}"`,
      animation.location,
      `Use one of: ${NAMED_EASINGS.join(", ")}, or spring(...).`,
    );
  }
  if (
    animation.easing.type === "spring" &&
    (!Number.isFinite(animation.easing.stiffness) ||
      !Number.isFinite(animation.easing.damping) ||
      animation.easing.stiffness <= 0 ||
      animation.easing.damping <= 0)
  ) {
    throw new KineticError(
      "Spring stiffness and damping must be positive",
      animation.location,
      "Use positive finite values for both spring parameters.",
    );
  }
}

function validateLoop(count: number | "infinite", location: AnimationStatement["location"]): void {
  if (count !== "infinite" && (!Number.isInteger(count) || count < 1)) {
    throw new KineticError(
      "Loop count must be a positive integer",
      location,
      "Use a whole number greater than zero.",
    );
  }
}

function validateStagger(statement: Extract<TimelineStatement, { type: "stagger" }>): void {
  if (!Number.isFinite(statement.eachSeconds) || statement.eachSeconds < 0) {
    throw new KineticError(
      "Stagger interval must be a non-negative finite duration",
      statement.location,
      "Use a finite duration of zero or more seconds.",
    );
  }
  if (statement.objectIds.length === 0 || statement.statements.length === 0) {
    throw new KineticError(
      "A stagger requires at least one object and one statement",
      statement.location,
      "Add an object to the list and an animation to the block.",
    );
  }
  if (new Set(statement.objectIds).size !== statement.objectIds.length) {
    throw new KineticError(
      "Stagger object names must be unique",
      statement.location,
      "Remove duplicate object names from the list.",
    );
  }
}

function requireStaggerTarget(
  statement: Extract<TimelineStatement, { type: "stagger" }> | AnimationStatement,
  staggerTarget: string | undefined,
): string {
  if (staggerTarget !== undefined) return staggerTarget;
  throw new KineticError(
    '"item" can only be used inside a stagger block',
    statement.location,
    "Declare a stagger block or use an explicit object name.",
  );
}
