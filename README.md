# Kinetic

Kinetic is a deterministic, seekable, tooling-friendly motion engine that compiles a small animation DSL or typed builder into a serializable timeline and samples it without a wall clock.

![Kinetic demo placeholder](./docs/assets/demo-placeholder.svg)

Generate a 10-second GIF from the loading-spinner example with `corepack pnpm build && corepack pnpm demo`. The script requires FFmpeg and writes `docs/assets/kinetic-demo.gif`.

## Install

```sh
npm install kinetic-motion
```

For Canvas2D rendering or the CLI, also install `kinetic-motion-render-canvas` or `kinetic-motion-cli`.

## Quickstart (30 lines)

Install `kinetic-motion`, save this as `quickstart.mjs`, then run `node quickstart.mjs`:

```js
import { compileScene, createSceneSampler } from "kinetic-motion";

const source = `
scene quickstart 320x180 {
  shape card = rect(
    x: 0,
    y: 40,
    w: 80,
    h: 60,
    radius: 12,
    fill: #4f46e5
  )
  timeline intro {
    label settled = 1s
    0s card : x 0 -> 100,
      opacity 0 -> 1 over 1s ease(outCubic)
  }
}
`;

const ir = compileScene(source);
const sampler = createSceneSampler(ir, "intro");
const state = sampler.sample(0.5);

const xChannel = state.channelProperties.indexOf("x");
console.log({
  schemaVersion: ir.schemaVersion,
  object: "card",
  x: state.numbers[xChannel],
});
```

The same scene can be created with the typed builder; both inputs compile to the same IR. Use `sampleInto(time, reusableState)` in a frame loop to reuse typed-array storage.

## DSL cheat sheet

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

Animatable properties are `x`, `y`, `scale`, `rotate`, `opacity`, `fill`, `width`, `height`, `radius`, and `blur`. Timelines support labels, object start/end references, nested groups, finite loops, yoyo, and nested `stagger(list, each: time)` blocks. See the [DSL reference](./docs/dsl.md).

## Comparison and tradeoffs

This table reports Kinetic's measured behavior and limits. Competitor behavior and bundle sizes were not benchmarked in this repository; no speed comparison is implied.

| Project       | Authoring model (high level)              | Determinism / seeking verified here | Serializable representation              | Bundle size measured here                 | Known tradeoff                                   |
| :------------ | :---------------------------------------- | :---------------------------------- | :--------------------------------------- | :---------------------------------------- | :----------------------------------------------- |
| Kinetic       | Scene DSL or typed builder                | Pure sampling and explicit seek     | Versioned JSON IR                        | Core 13.89 KB gzip; Canvas2D 3.23 KB gzip | No pointer triggers or animated text binding yet |
| GSAP          | JavaScript animation and timeline toolkit | Not assessed in this project        | No Kinetic-style IR comparison performed | Not measured                              | Different authoring/runtime model                |
| Framer Motion | React-focused motion APIs                 | Not assessed in this project        | No Kinetic-style IR comparison performed | Not measured                              | React-focused integration                        |
| Lottie        | Playback of exported animation assets     | Not assessed in this project        | JSON animation assets; not Kinetic IR    | Not measured                              | Primarily an asset playback workflow             |

Kinetic's current DSL gaps and their priority are listed in the [DSL roadmap](./docs/roadmap-dsl.md). Bundle figures use minified ESM plus gzip; see [renderer benchmarks](./docs/renderer-benchmarks.md) for Kinetic-only measurements.

## Docs and examples

- [Static documentation site](https://astitvasinghas17-rgb.github.io/kinetic/docs/)
- [Concepts](./apps/docs/concepts.html), [DSL reference](./apps/docs/dsl.html), [JS API](./apps/docs/api.html), [CLI](./apps/docs/cli.html)
- [Recipes](./apps/docs/recipes.html), [how it works](./apps/docs/how-it-works.html)
- [Ten `.kin` examples](./examples/README.md)
- [Roadmap](./docs/roadmap-dsl.md)
- [Contributing](./CONTRIBUTING.md) and [good first issues](./docs/good-first-issues.md)
- [Release process](./docs/releasing.md)

## Development

```sh
corepack enable
corepack pnpm install
corepack pnpm build
corepack pnpm test:coverage
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm format:check
corepack pnpm test:visual
corepack pnpm test:playground
corepack pnpm size:check
```

Visual baselines are authoritative only in Linux CI using Playwright 1.55.1 inside the matching pinned `mcr.microsoft.com/playwright:v1.55.1-jammy` image. Local Windows and macOS raster output can differ. The manual [visual workflow](https://github.com/astitvasinghas17-rgb/kinetic/actions/workflows/visual.yml) regenerates Linux snapshots and proposes them in a pull request.

## Roadmap

Kinetic is MIT-licensed. Current gaps include pointer-triggered timelines, animated values bound into text, and a WebGL renderer. See the [roadmap](./docs/roadmap-dsl.md); WebGL remains a future extension and is not included in this release.
