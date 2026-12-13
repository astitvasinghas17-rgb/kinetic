# Kinetic DSL

The parser accepts a scene, drawable object declarations, and one or more timelines. Compilation produces versioned JSON IR with resolved keyframe times and loop metadata.

```kinetic
scene hero 1280x720 {
  shape card = rect(w: 320, h: 200, radius: 16, fill: #111)
  text title = "Hello" (size: 48, fill: #fff)
  image mark = image(src: "logo.svg", w: 48, h: 48)

  timeline main(colorSpace: srgb) {
    label intro = 0s
    intro card : opacity 0 -> 1, y 40 -> 0 over 0.6s ease(outCubic)
    at(card.end + 0.3s) title : opacity 0 -> 1 over 0.4s
    loop(2, yoyo) { 0s card : rotate 0 -> 360 over 1.2s }
  }
}
```

## Syntax

- Scene dimensions use `scene name widthxheight { ... }`.
- Object forms are `shape id = rect(key: value, ...)`, `text id = "content" (key: value, ...)`, and `image id = image(src: "URL", w: width, h: height, ...)`.
- Animatable properties are `x`, `y`, `scale`, `rotate`, `opacity`, `fill`, `width`, `height`, `radius`, and `blur`. Numeric properties use numbers; `fill` accepts hex, comma-separated `rgb()` / `rgba()`, CSS named colors, or quoted CSS color strings.
- An animation is `time object : property from -> to, ... over duration [ease(curve)]`. Time and duration are seconds with an `s` suffix. Curves include `linear`, `in|out|inOut` combined with `Quad`, `Cubic`, `Quart`, `Expo`, or `Back`. Spring syntax is `ease(spring(stiffness: 180, damping: 14))`.
- A time may be a literal (`0.5s`), a timeline label, or `object.start` / `object.end`, optionally with a signed seconds offset.
- Labels use `label name = time`. Label positions are absolute timeline times.
- `group name { ... }` is organizational; it does not shift child times. `loop(count[, yoyo]) { ... }` stores loop metadata and samples local time with modulo. Loops use absolute local times. Finite loops may nest within finite loops and within a top-level infinite loop; infinite loops cannot be nested.
- `stagger([card, title], each: 0.05s) { 0s item : opacity 0 -> 1 over 0.3s }` expands once per listed object, binds `item` to that object, and offsets each copy by its list index times `each`. Nested staggers add offsets, and nested lists may use `item` to refer to the current enclosing object. Timeline labels declared outside the block can be used as stagger start times; labels cannot be declared inside loops or stagger blocks.

Relative object-boundary references are resolved from all animations of the referenced object in the same timeline. Cycles, missing objects/labels, invalid properties, and malformed syntax report a source line and column with a suggested fix.

## Current language limits

Nested time expressions and loop-body relative references are not implemented. Loop-body relative references are rejected rather than compiled with ambiguous duration semantics. Images are declared in the scene and rendered by the Canvas2D package.

Timeline options may set a bounded export/playback window or color interpolation space: `timeline main(duration: 5s, colorSpace: linear-srgb)`. The default color space is `srgb`; the two options can appear in either order. An explicit duration is valid only for a timeline containing an infinite loop.

## Core API

```ts
import { compileScene, parseScene } from "kinetic-motion";

const syntaxTree = parseScene(source);
const ir = compileScene(syntaxTree); // compileScene(source) is also supported
JSON.stringify(ir); // schemaVersion: 4
```

The typed builder uses the same compiler and supports the same timeline statements:

```ts
import { absoluteTime, animateAt, objectEnd, scene } from "kinetic-motion";

const ir = scene("hero", 1280, 720)
  .shape("card", { w: 320, h: 200, radius: 16, fill: "#111" })
  .text("title", "Hello", { size: 48, fill: "#fff" })
  .timeline(
    "main",
    [
      animateAt(absoluteTime(0), "card", { opacity: [0, 1], y: [40, 0] }, 0.6, {
        type: "named",
        name: "outCubic",
      }),
      animateAt(objectEnd("card", 0.3), "title", { opacity: [0, 1] }, 0.4),
    ],
    { colorSpace: "srgb" },
  )
  .compile();
```

Use `.image(id, src, width, height, properties?)` to declare an image. Set an optional bounded playback duration on an infinite loop with the third timeline argument: `.timeline("main", statements, { durationSeconds: 5 })`.

Use the typed `stagger(objectIds, eachSeconds, statements)` helper to construct the same stagger node as the DSL form; each child animation can target the reserved `"item"` identifier.

## Runtime API

```ts
import {
  compileScene,
  createSceneSampler,
  createTimelineScheduler,
  sampleScene,
} from "kinetic-motion";

const ir = compileScene(source);
const stateAtHalf = sampleScene(ir, 0.5); // pure snapshot; first timeline by default
const sampler = createSceneSampler(ir, "main");
const reusableState = sampler.createState();
sampler.sampleInto(0.5, reusableState); // pre-indexed, reusable output buffers

const player = createTimelineScheduler(ir, { timelineName: "main", fixedTimestepSeconds: 1 / 60 });
player.onStart(() => console.log("started"));
player.onLabel(({ name }) => console.log("label", name));
player.onLoop(({ iteration }) => console.log("loop", iteration));
player.onComplete(() => console.log("complete"));
player.play();
player.pause();
player.seek(0.75);
player.reverse();
player.setSpeed(0); // freeze; negative speeds play backward
player.step(4); // four deterministic fixed steps
```

The Canvas2D renderer is available from `kinetic-motion-render-canvas`; see the [Canvas2D guide](./canvas-renderer.md) for image-loading behavior, device-pixel-ratio handling, and visual test instructions.

`sampleScene` clamps negative times to zero and finite timelines to their end. Zero-duration transitions take their destination at the start. In a property track, the latest-start transition wins; equal starts use the later declaration. A completed transition holds its destination. Fill interpolation uses premultiplied alpha in sRGB by default: black to white at halfway samples `[0.5, 0.5, 0.5, 1]` and renders near `#808080`. Choose `linear-srgb` on a timeline to interpolate in linear light; its black-to-white midpoint renders near `#bcbcbc`. CSS can use its own color-interpolation space; Kinetic's selected mode is serialized in the timeline IR. Loop keyframes are stored once and evaluated from metadata; infinite loops serialize with `count: "infinite"` and timeline duration `"infinite"`.

The default color mode is `srgb`. Opt into linear-light interpolation per timeline with `timeline main(colorSpace: linear-srgb) { ... }`, or in the builder with `.timeline("main", statements, { colorSpace: "linear-srgb" })`. The selected mode is stored in each timeline's IR; the current IR schema version is **4**. At the black-to-white midpoint, default sRGB interpolation samples `[0.5, 0.5, 0.5, 1]` and renders `#808080`; linear-sRGB samples approximately `[0.7354, 0.7354, 0.7354, 1]` and renders `#bcbcbc`.

For applications that ship precompiled IR and do not need source parsing or compilation, import the runtime-only entry: `import { sampleScene, createTimelineScheduler, parseColor } from "kinetic-motion/runtime"`. It exports the sampler, scheduler, easing and color helpers, and IR types/constants; it does not export the parser, compiler, or builder.

When the host detects `prefers-reduced-motion`, it can opt into a static pose with `sampleReducedMotionScene(ir)`: finite timelines return their final state, while unbounded timelines return their initial state rather than advancing loops. The helper does not read browser globals; the application decides when to call it.

For an infinite loop with a bounded playback or export window, use `timeline main(duration: 5s) { ... }` or the typed builder's `timeline(name, statements, { durationSeconds: 5 })`. The explicit duration is accepted only when the timeline has an infinite loop.

Install the workspace dependencies with `corepack pnpm install`, then run `corepack pnpm test`, `corepack pnpm typecheck`, and `corepack pnpm build` from the repository root.
