# Canvas2D renderer benchmarks

These are real browser measurements from Chromium on an 800 × 600 canvas. Every workload reports the minimum, median, and maximum of five runs. End-to-end runs warm the sampler and renderer, then time 120 frames for each measurement; strategy comparisons use the same five-run approach. Values are milliseconds per frame, not end-to-end application guarantees.

## End-to-end sample and render split

This benchmark uses the real `createSceneSampler()` / `sampleInto()` and `createCanvasRenderer()` APIs. Each workload separately times sampling, rendering a fixed sampled state, and alternating sampling plus rendering. Measurement order rotates between runs.

| Workload                        | Objects | Sampling min / median / max | Render min / median / max | Combined min / median / max |
| :------------------------------ | ------: | :-------------------------- | :------------------------ | :-------------------------- |
| Plain rects                     |     100 | 0.0025 / 0.0025 / 0.0083    | 0.0667 / 0.0683 / 0.0742  | 0.0692 / 0.0733 / 0.0800    |
| Plain rects                     |   1,000 | 0.0225 / 0.0242 / 0.0300    | 0.6225 / 0.6500 / 0.6800  | 0.6533 / 0.6617 / 0.7025    |
| Plain rects                     |  10,000 | 0.3383 / 0.3492 / 0.3842    | 7.0092 / 7.1350 / 7.2608  | 7.5242 / 7.6508 / 7.7842    |
| Rounded rects, text, and images |     100 | 0.0017 / 0.0033 / 0.0033    | 0.2375 / 0.2483 / 0.2583  | 0.2442 / 0.2517 / 0.2567    |
| Blurred rects                   |     100 | 0.0017 / 0.0025 / 0.0058    | 0.2125 / 0.2208 / 0.3992  | 0.2167 / 0.2533 / 0.2817    |

This canonical table is the second of three consecutive invocations of the committed benchmark command, with each cell summarizing five runs. At 10,000 plain rectangles, the canonical render-only median is 7.1350 ms/frame (7.0092–7.2608) and the combined median is 7.6508 ms/frame (7.5242–7.7842).

The three consecutive invocations produced these 10,000-rect medians (each over five timed repetitions): render-only 7.0750, 7.1350, and 7.1592 ms/frame; combined 7.3400, 7.6508, and 7.6283 ms/frame. One invocation had a 31.1808 ms render-only maximum while its median was 7.1592 ms, consistent with a transient runtime/GC or machine-load outlier rather than a repeatable slowdown. The initial 26.3608 ms render median was not reproduced in any of the three runs; the present evidence does not establish a renderer code regression or identify the exact external cause. The 10,000-rect median is below 16 ms, although a noisy single repetition can exceed it.

## Chrome DevTools CPU profile: 10,000 plain rects

Playwright's Chromium CDP `Profiler` sampled 120 calls to `createCanvasRenderer().render()` on the 10,000-rect scene. These are sampled JavaScript self-time estimates, in milliseconds per frame:

| Profiled work                                            | Estimated self-time |
| :------------------------------------------------------- | ------------------: |
| Canvas `fillRect` calls                                  |           3.8315 ms |
| `setFillStyle` (including Canvas fill-style assignments) |           2.7794 ms |
| `render` orchestration                                   |           0.5500 ms |
| Main program callback                                    |           0.2253 ms |
| Garbage collection during profile                        |           0.1346 ms |
| Canvas `clearRect`                                       |           0.1227 ms |
| Profile callback / idle                                  |           0.1077 ms |

The profiled renderer wall time was 7.4883 ms/frame. Profiler estimates are not additive wall-clock timings and include sampling overhead. The scene uses 10,000 distinct fill colors, so 10,000 `fillRect` calls and corresponding fill-style changes dominate; grouping them would change overlap order and compositing for general scenes. The renderer caches color strings until sampled channels change, skips identity transforms, uses `fillRect` for square-corner rectangles, avoids per-object `save()`/`restore()` except for rounded image clipping, and only writes Canvas state when it changes.

## Full redraw, dirty rectangles, and adaptive fallback

The dirty-only strategy clips to the changed-bounds union and redraws intersecting objects; it has no full-redraw fallback. The adaptive strategy separately falls back to full redraw when the dirty union exceeds 50% of the canvas. These are raw, opaque, non-overlapping rectangle loops, not the real `createCanvasRenderer()` implementation. Pixel output matched byte-for-byte for all compared cases.

| Objects | Moving fraction | Full redraw min / median / max | Dirty-only min / median / max | Adaptive min / median / max |
| ------: | --------------: | :----------------------------- | :---------------------------- | :-------------------------- |
|     100 |            0.01 | 0.0317 / 0.0333 / 0.0367       | 0.0008 / 0.0017 / 0.0050      | 0.0008 / 0.0017 / 0.0042    |
|     100 |            1.00 | 0.0300 / 0.0325 / 0.0358       | 0.0342 / 0.0575 / 0.2950      | 0.0308 / 0.0358 / 0.0375    |
|   1,000 |           0.001 | 0.3125 / 0.3208 / 0.3317       | 0.0025 / 0.0025 / 0.0033      | 0.0025 / 0.0033 / 0.0067    |
|   1,000 |            1.00 | 0.3158 / 0.3217 / 0.3317       | 0.6758 / 0.7258 / 0.7433      | 0.3217 / 0.3300 / 0.3392    |
|  10,000 |          0.0001 | 3.2483 / 3.5833 / 9.1917       | 0.0167 / 0.0200 / 0.0558      | 0.0167 / 0.0225 / 0.0550    |
|  10,000 |            1.00 | 9.1317 / 9.7583 / 10.1700      | 17.3708 / 17.6367 / 18.4683   | 9.0225 / 9.7350 / 10.2533   |

The adaptive benchmark wins by a wide margin in the sparse cases, but its dense medians regress at 100 objects (0.0358 vs. 0.0325 ms) and 1,000 objects (0.3300 vs. 0.3217 ms); its 10,000-object dense median is effectively tied (9.7350 vs. 9.7583 ms). It is therefore not adopted. This remains a raw-loop benchmark, not a test of the real renderer; the dirty-only strategy has no full-redraw fallback. Follow-up criteria are tracked in [roadmap-dsl.md](./roadmap-dsl.md).

## Environment and reproduction

- Benchmark code: `renderer.e2e.bench.spec.ts` uses an 800 × 600 canvas and renderer DPR 1; each workload gets 30 warm-up frames, then five measurements of 120 frames per mode, and the CPU profile records 120 render calls. Playwright's context viewport is 360 × 220 with `deviceScaleFactor: 1`; Chromium is headless with no custom launch flags. The only benchmark-spec adjustment for this measurement series was raising its test timeout to 120 seconds; the Playwright config's viewport, scale, and launch settings were unchanged.
- Browser versions before / current: Playwright 1.55.0 / Chromium 140.0.7339.16; Playwright 1.55.1 / Chromium 140.0.7339.186 (build 1193).
- CPU: 12th Gen Intel Core i5-12450HX, 8 cores / 12 logical processors
- Memory: 15.7 GB visible RAM
- OS: Microsoft Windows 11 Home, build 26200
- Node.js: v24.18.0
- Playwright: 1.55.1
- Chromium: 140.0.7339.186 (Playwright build 1193)
- Run date: 2026-12-13
- Command: `corepack pnpm bench:renderer`
- Sources: `packages/render-canvas/renderer.e2e.bench.spec.ts` (end-to-end split and CDP profile) and `packages/render-canvas/renderer.bench.spec.ts` (raw redraw strategy comparison)
- Snapshot font: Roboto Latin Regular under the SIL Open Font License, Version 1.1 (`OFL-1.1`); see [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).
