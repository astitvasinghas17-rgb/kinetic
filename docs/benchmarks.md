# Runtime benchmarks

Measured `sampleInto()` throughput for a prepared sampler and a reusable state buffer. The benchmark includes resetting channel values, looking up each active keyframe, evaluating easing, and writing sampled values; it does not include compilation, rendering, or browser paint.

## Results

Three consecutive `corepack pnpm bench` invocations, with the per-run throughput and mean sample time:

| Animated objects | Samples/sec, runs 1 / 2 / 3          | Mean/sample, runs 1 / 2 / 3 (ms) |
| ---------------: | :----------------------------------- | :------------------------------- |
|              100 | 362,735.85 / 377,553.09 / 395,341.84 | 0.0028 / 0.0026 / 0.0025         |
|            1,000 | 40,149.22 / 34,200.58 / 40,505.74    | 0.0249 / 0.0292 / 0.0247         |
|           10,000 | 2,491.74 / 2,863.13 / 2,555.87       | 0.4013 / 0.3493 / 0.3913         |

These are sampler-only measurements, not end-to-end frame rates. Median throughput across the three invocations was 377,553.09 samples/s at 100 objects, 40,149.22 at 1,000, and 2,555.87 at 10,000.

## Allocation test

The allocation test runs `sampleInto()` 100,000 times on 1,000 objects, including one animated fill channel, and asserts retained heap growth stays below 512 KiB. Three consecutive uninstrumented runs reported test-body times of 2.94, 3.10, and 2.53 seconds; process wall times were 10.59, 4.36, and 3.77 seconds because the first run paid cold module-transform/import startup. It no longer yields to `setImmediate()` inside the measured loop.

The earlier 15,000-iteration result of 8.85 seconds was collected under V8 coverage instrumentation with an async yield on every iteration; it was not comparable to the sampler-only Vitest benchmark. Coverage counters and repeated event-loop scheduling dominated that short workload. The uninstrumented 100,000-iteration test is the allocation timing to use for this check.

## Test environment

- CPU: 12th Gen Intel Core i5-12450HX, 8 cores / 12 logical processors
- Memory: 15.7 GB visible RAM
- OS: Microsoft Windows 11 Home, build 26200
- Node.js: v24.18.0
- Vitest: 4.1.12
- Benchmark command: `corepack pnpm bench`
- Benchmark source: `packages/core/src/runtime.bench.ts`
- Run date: 2026-12-13

Vitest uses adaptive sample counts. Results vary with CPU load, runtime version, and hardware. Re-run the command on the target machine before making comparisons.
