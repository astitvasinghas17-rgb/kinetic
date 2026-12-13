# Good first issues

These are scoped starter tasks. Each item includes context, acceptance criteria,
and likely files; implementation should preserve the pure sampler and versioned
IR contract.

## 1. Bind animated numbers into text

**Context:** Text object content is static, so the number-counter example uses a
fixed label and animated bar. The DSL roadmap identifies text binding as the
highest-priority missing language feature.

**Acceptance criteria**

- Add a typed text expression that reads a numeric sampled channel.
- Preserve seek determinism and define formatting/rounding behavior.
- Add parser, compiler, sampler, builder parity tests, and DSL/API documentation.

**Files to touch:** `packages/core/src/ast.ts`, `parser.ts`, `compiler.ts`,
`ir.ts`, `runtime.ts`, related tests, `docs/dsl.md`, `apps/docs/api.html`.

## 2. Add host-driven pointer triggers

**Context:** Timelines currently start from time; pointer and hover events are
not part of the DSL.

**Acceptance criteria**

- Accept trigger state or events from the host without reading DOM globals in
  core.
- Specify how trigger activation interacts with seeking and replay.
- Add deterministic tests and update the roadmap and DSL reference.

**Files to touch:** `packages/core/src/ast.ts`, `compiler.ts`, `ir.ts`,
`scheduler.ts`, tests, `docs/roadmap-dsl.md`.

## 3. Support modern CSS color syntax

**Context:** The compiler handles hex, comma-form rgb()/rgba(), and named
colors. CSS Color 4 space-separated syntax is not supported.

**Acceptance criteria**

- Parse `rgb(255 0 0 / 50%)` and equivalent percentage channels.
- Reject malformed forms with a located error and suggested fix.
- Keep premultiplied-alpha interpolation semantics and add parser/color tests.

**Files to touch:** `packages/core/src/color.ts`, `color.test.ts`,
`runtime.test.ts`, `docs/dsl.md`.

## 4. Add image fit modes

**Context:** Images currently draw into their declared width and height without
an explicit contain/cover policy.

**Acceptance criteria**

- Add a documented `fit` choice while preserving current stretching as the
  compatibility default.
- Cover aspect ratios, clipping, and both HTMLCanvasElement and OffscreenCanvas.
- Add a visual snapshot and a renderer unit/browser test.

**Files to touch:** `packages/core/src/ast.ts`, `parser.ts`, `compiler.ts`,
`ir.ts`, `packages/render-canvas/src/index.ts`, renderer tests, docs.

## 5. Benchmark adaptive dirty rendering in the real renderer

**Context:** Current adaptive dirty-rectangle numbers use raw rectangles rather
than `createCanvasRenderer()` and remain deferred.

**Acceptance criteria**

- Compare full redraw, dirty-only, and 50%-threshold adaptive paths on sparse
  and dense scenes.
- Assert pixel parity, report at least five runs, and retain adaptive behavior
  only if it wins sparsely without regressing densely.

**Files to touch:** `packages/render-canvas/renderer.bench.spec.ts`,
`renderer.e2e.bench.spec.ts`, `docs/renderer-benchmarks.md`,
`docs/decisions.md`.

## 6. Implement the CLI output-directory option

**Context:** CLI usage text mentions `--output`, but export argument parsing
does not currently accept that option.

**Acceptance criteria**

- Support `--output path` for PNG sequences and GIF/MP4 output.
- Resolve relative paths against the current working directory and reject
  conflicting or missing values with a non-zero exit code.
- Add tests for default and explicit paths and update CLI docs.

**Files to touch:** `packages/cli/src/commands.ts`,
`packages/cli/src/commands.test.ts`, `docs/cli.md`, `apps/docs/cli.html`.

## 7. Improve DSL syntax highlighting

**Context:** The playground highlighter is a lightweight stream parser and does
not share tokenizer behavior with the core parser.

**Acceptance criteria**

- Highlight labels, object references, properties, durations, and nested loop
  or stagger blocks consistently.
- Keep invalid input editable and retain compiler diagnostics.
- Add editor smoke coverage for representative syntax.

**Files to touch:** `apps/playground/src/main.ts`, playground tests,
`docs/playground.md`.

## 8. Add DPR and resize browser coverage

**Context:** The renderer handles resize and device-pixel ratio, but browser
coverage for DPR changes across multiple resize events is limited.

**Acceptance criteria**

- Verify logical dimensions, backing-store dimensions, and crisp drawing after
  DPR and resize changes.
- Ensure observers are disconnected by `dispose()`.
- Run in the pinned Playwright browser without changing Linux baselines unless
  pixels actually change.

**Files to touch:** `packages/render-canvas/renderer.visual.spec.ts`,
`packages/render-canvas/src/index.ts`, `docs/canvas-renderer.md`.

## 9. Document and test overlapping property transitions

**Context:** The latest-start transition wins, with declaration order breaking
ties, but authors may not notice when transitions overlap unexpectedly.

**Acceptance criteria**

- Add a non-fatal compiler diagnostic or documented lint helper for overlaps.
- Preserve current runtime winner semantics.
- Test equal-start, nested-loop, and completed-transition cases.

**Files to touch:** `packages/core/src/compiler.ts`, compiler tests,
`packages/core/src/ir.ts`, `docs/dsl.md`.

## 10. Add accessible theme and navigation checks to docs

**Context:** The documentation site is static and responsive; automated
accessibility checks are not part of its smoke tests.

**Acceptance criteria**

- Test semantic headings, visible keyboard focus, contrast for links, and
  narrow-screen navigation.
- Fix only confirmed accessibility issues and keep the site dependency-free.

**Files to touch:** `apps/docs/*.html`, `apps/docs/styles.css`, CI workflow.
