# Contributing

Contributions to Kinetic are welcome. For bugs, proposals, and security reports,
use the issue templates or the private process in [SECURITY.md](./SECURITY.md).

## Setup

Requirements: Node.js 20 or newer and pnpm 9.

```sh
corepack enable
corepack pnpm install
corepack pnpm build
```

## Useful scripts

| Command                         | Purpose                                      |
| :------------------------------ | :------------------------------------------- |
| `corepack pnpm build`           | Build all packages and the playground        |
| `corepack pnpm typecheck`       | Type-check the workspace                     |
| `corepack pnpm lint`            | Run ESLint                                   |
| `corepack pnpm format:check`    | Verify Prettier formatting                   |
| `corepack pnpm test:coverage`   | Run unit tests and collect core/CLI coverage |
| `corepack pnpm test:visual`     | Run the complete Canvas2D Playwright suite   |
| `corepack pnpm test:playground` | Run playground browser smoke tests           |
| `corepack pnpm size:check`      | Check published ESM gzip budgets             |
| `corepack pnpm bench:renderer`  | Measure Canvas2D and redraw workloads        |
| `corepack pnpm dev:playground`  | Start the local playground                   |

Install Playwright's pinned Chromium when needed:

```sh
corepack pnpm exec playwright install chromium
```

Visual baselines are authoritative only in Linux CI using
`mcr.microsoft.com/playwright:v1.55.1-jammy`. Local Windows and macOS results
may vary. To regenerate baselines, trigger **Canvas visual tests → Run workflow**
in GitHub Actions; the workflow opens a pull request with the Linux snapshots.

## Architecture

- `packages/core` owns the tokenizer, parser, typed builder, compiler, versioned
  JSON IR, pure sampler, and scheduler.
- `packages/render-canvas` draws sampled states to Canvas2D and owns its
  Playwright visual and performance tests.
- `packages/cli` validates, compiles, and deterministically exports `.kin`
  scenes.
- `apps/playground` is a Vite/CodeMirror browser editor and preview.
- `apps/docs` contains the static documentation site.

Keep the core independent of the DOM and runtime dependencies. The IR is the
shared contract between the DSL, builder, sampler, renderers, CLI, and tools.

## Adding language support

- **Example:** add a `.kin` file under `examples/`, begin its header with
  `Faithful` or `Workaround`, state any missing feature, add it to
  `examples/README.md`, and extend `packages/core/src/examples.test.ts`.
- **Easing:** update `packages/core/src/easing.ts`, its focused test, and the DSL
  reference. Prefer closed-form evaluation that remains seekable.
- **Property:** update `packages/core/src/ast.ts`, parser/compiler/IR/runtime
  handling as needed, tests, renderer behavior, and the DSL/API docs.
- **Renderer behavior:** add browser tests in `packages/render-canvas/` and
  update the Canvas2D guide and visual property-coverage table.

Every behavior change should have a focused test and docs update. Run the
smallest relevant test during development, then run typecheck, lint, formatting,
unit coverage, build, size checks, playground smoke tests, and visual tests
before opening a pull request.

## Releases

Add a changeset with `corepack pnpm changeset` for publishable package changes.
The Changesets workflow opens a version PR from the default branch. After the
version PR is merged and a matching `v*` tag is pushed, the release workflow
performs a dry run. To publish, dispatch **Publish packages** on that tag with
`dry_run` disabled. npm provenance is enabled; the workflow requires the
repository's `NPM_TOKEN` secret.

## Pull requests

Keep changes focused, explain user-visible behavior and validation, and include
screenshots or benchmark output when changing visuals or performance. Do not
commit generated `dist/`, coverage, Playwright result, secret, or personal files.
