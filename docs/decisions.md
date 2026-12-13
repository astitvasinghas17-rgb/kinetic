# Design decisions

## Language and IR

- Times are expressed in seconds with an `s` suffix. Object time references use `object.start` and `object.end`, followed optionally by a signed seconds offset.
- Timeline labels are absolute positions and cannot alias another label. Labels are timeline-scoped and cannot be declared inside loops or stagger blocks.
- Animations of one object contribute to its aggregate start (minimum start) and end (maximum end). References depend on all animations of the referenced object; dependency cycles, including self-references, are errors.
- Groups are organizational and do not add timing offsets. Staggers expand once per listed object, bind `item` to that object, and add the list index times `each` to each start. Nested staggers add offsets.
- Loop keyframes are stored once in loop-local time. The runtime applies loop metadata, modulo time, and yoyo reflection instead of compiling repeated keyframes.
- Relative object-boundary references inside loop bodies remain unsupported because their dependencies make the loop duration ambiguous.
- DSL and typed-builder inputs share one scene definition and compiler; the JSON-serializable IR is the source of truth.

## Timeline and playback semantics

- Finite loops can nest within finite loops and within a top-level infinite loop. Infinite loops cannot be nested under any loop. A finite loop inside an infinite loop repeats on every outer iteration.
- A top-level infinite loop has duration `"infinite"` unless the timeline declares an explicit positive `duration`, which bounds playback and export.
- Overlapping transitions on a property select the latest start in that track's clock; ties select the last source declaration. If independently clocked groups are simultaneously active on one property, the later source declaration wins. Completed transitions hold their destination until superseded.
- Times below zero clamp to zero; finite timelines clamp samples to their end. Zero-duration keyframes take their destination at their start. Negative speed moves backward, `reverse()` flips direction without changing speed magnitude, and speed zero freezes time while preserving play state.
- The sampler is a pure function of IR and time. `createSceneSampler` precomputes typed start-time/index arrays, and `sampleInto` fills caller-owned output buffers. Scheduler frame APIs are accessed only by `play()`; deterministic hosts can inject a `FrameDriver` or use fixed-step `step()`/`advance()`.
- `sampleReducedMotionScene(ir)` is an explicit DOM-free helper for hosts that detect `prefers-reduced-motion`: finite timelines return their final state and unbounded timelines return time zero.

## Color interpolation

- IR schema version 4 stores colors as straight-alpha sRGB RGBA channels. Fill transitions default to premultiplied-alpha sRGB interpolation; a timeline may opt into premultiplied-alpha `linear-srgb` through `colorSpace`.
- Black-to-white at the sRGB midpoint yields channel values `0.5` and renders near `#808080`. In linear-sRGB mode, the same midpoint renders near `#bcbcbc`. Both modes avoid dark fringes when transparent colors fade into opaque colors.

## Canvas2D rendering

- The renderer reads sampled state without mutating it. Images use a renderer-local cache; while an image is loading, it is transparent unless a fill is defined. Load failures are reported through `onImageError` and reject `waitForImages()`.
- Production rendering uses full redraw. The renderer caches per-object channel indexes and CSS fills, skips identity transforms, and avoids repeated Canvas state changes while preserving object order.
- Three consecutive real-renderer benchmark invocations measured 10,000-rect render-only medians of 7.0750, 7.1350, and 7.1592 ms/frame, and combined medians of 7.3400, 7.6508, and 7.6283 ms/frame. The earlier 26.3608 ms render median was not reproducible; there is not enough evidence to attribute that slowdown to code or a specific machine condition. See [renderer-benchmarks.md](./renderer-benchmarks.md).
- The dirty-only strategy clips to the changed-bounds union and has no full-redraw fallback. A separate adaptive strategy that falls back above 50% dirty area was benchmarked on raw, non-overlapping rectangles, not through the real Canvas renderer. Adaptive dense medians were 0.0358 ms vs. 0.0325 ms full redraw at 100 objects, 0.3300 vs. 0.3217 ms at 1,000, and 9.7350 vs. 9.7583 ms at 10,000. It is not adopted because it regresses at the smaller dense workloads and the final case is effectively tied. See [renderer-benchmarks.md](./renderer-benchmarks.md).
- Visual snapshots use Playwright 1.55.1 / Chromium 140.0.7339.186 inside the matching `mcr.microsoft.com/playwright:v1.55.1-jammy` image, OS-independent snapshot names, and `maxDiffPixelRatio: 0.0005` (0.05%). Linux CI is authoritative and local Windows/macOS raster output can differ. The manual workflow removes old `*-win32.png` files, regenerates baselines in the pinned container, and opens a pull request.
- The bundled Roboto Latin Regular font fixture is licensed under the SIL Open Font License, Version 1.1; the installed `@fontsource/roboto` package declares `OFL-1.1`. The complete license text is in [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).

## CLI and playground

- CLI export samples frame `i` at `i / fps` through the Canvas2D renderer rather than advancing a wall clock. PNG sequences are the primary output; GIF/MP4 encoding uses FFmpeg and fails explicitly when it is unavailable.
- The published CLI and visual tests use Playwright 1.55.1, the first patched release for a browser-download certificate advisory. The visual suite runs that matching browser inside the 1.55.1 container.
- The playground is a small Vite/TypeScript browser app with CodeMirror 6. Share URLs use the browser's gzip `CompressionStream`/`DecompressionStream`; scene source is not uploaded.
- The DSL cannot bind an animated numeric value into text or respond to pointer/hover events. The number-counter example keeps its text fixed and animates a bar; the spring-card example is a time-based spring entrance. These constraints are listed in [examples.md](./examples.md) and [roadmap-dsl.md](./roadmap-dsl.md).
- The production dependency audit is clean. The full workspace audit still reports one low-severity Windows dev-server advisory in transitive esbuild 0.27.7; Vite 8.4.1 requires `^0.27.0`, so the patched 0.28.1 release is not forced across that range.

## Package naming

- Public registry queries return E404 for `kinetic-motion`, `kinetic-motion-render-canvas`, and `kinetic-motion-cli`; these unscoped names appear unclaimed. `@kinetic-motion/core` exists at version 0.3.0 and lists a different maintainer, so packages under `@kinetic-motion` cannot be assumed publishable. Keep the Kinetic product name and use the unscoped package names for public packages. Registry availability is not a reservation.
