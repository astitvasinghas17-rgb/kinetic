# Canvas2D renderer

`kinetic-motion-render-canvas` draws a compiled Kinetic scene from a sampled state. It supports rectangles and rounded rectangles, text, and images; numeric `x`, `y`, `width`/`height`, `scale`, `rotate`, `opacity`, `radius`, and `blur`; and sRGB RGBA fill channels. Rotation is in degrees. Object positions are their untransformed top-left corners, with scale and rotation applied around the object's center.

```ts
import { compileScene, createSceneSampler } from "kinetic-motion";
import { createCanvasRenderer } from "kinetic-motion-render-canvas";

const ir = compileScene(source);
const sampler = createSceneSampler(ir, "main");
const canvas = document.querySelector("canvas");
if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Canvas element is missing.");

const renderer = createCanvasRenderer(canvas, ir);
const state = sampler.createState();
sampler.sampleInto(0.5, state);
renderer.render(state);
await renderer.waitForImages();
renderer.dispose();
```

Rendering reads the supplied sampled state and does not modify it. The renderer uses full redraw on each call, handles high-DPI backing-store sizing, observes HTML canvas resize by default, and also accepts `OffscreenCanvas`. For deterministic tests or explicit sizing, set `devicePixelRatio`, `observeResize: false`, or call `resize(width, height, dpr)`.

## Images

DSL declarations use `image id = image(src: "URL", w: 120, h: 80)`. The equivalent builder form is `.image(id, src, width, height, properties?)`. Initial properties may additionally specify `x`, `y`, `radius`, `opacity`, `scale`, `rotate`, `blur`, and `fill`.

The renderer shares a loaded image for repeated URLs within one renderer. Until loading completes an image with no fill is transparent; with a fill it draws the fill as a placeholder. A failed image remains blank (or keeps its fill), invokes `onImageError`, and causes `waitForImages()` to reject. The next `render(state)` call draws any loaded image; callers may pass the same state again without mutating or resampling it. `dispose()` releases resize observers and cached `ImageBitmap`s.

## Fill colors

Hex (`#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA`), comma-separated `rgb()` / `rgba()`, and CSS named colors are parsed during compilation. RGB channels may use numbers or percentages; alpha may use a unit interval number or percentage. IR stores four straight-alpha sRGB channels. Animated fills interpolate premultiplied alpha before returning straight-alpha RGBA channels to the renderer.

The default is premultiplied-alpha sRGB interpolation, so black to white at halfway samples `[0.5, 0.5, 0.5, 1]` and renders near `#808080`. Select linear-light interpolation for a timeline with `timeline main(colorSpace: linear-srgb) { ... }` or the builder option `.timeline(name, statements, { colorSpace: "linear-srgb" })`; its black-to-white midpoint renders near `#bcbcbc`. Both modes premultiply alpha before interpolation, preventing transparent colors from introducing dark fringes. CSS interpolation has its own selectable color-space rules; Kinetic's mode is fixed in the serialized timeline IR.

## Browser tests

Visual tests use Playwright 1.55.1 with Chromium 140.0.7339.186, installed inside the matching pinned `mcr.microsoft.com/playwright:v1.55.1-jammy` container. They also use the repository's Roboto Latin Regular WOFF2 fixture, licensed under the SIL Open Font License, Version 1.1 (the installed `@fontsource/roboto` package declares `OFL-1.1`). The complete license is in [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md). Tests compare six example scenes at fixed timestamps. Snapshot names omit the OS; `maxDiffPixelRatio: 0.0005` (0.05%) allows minor raster-edge variation without masking visible changes.

The full visual suite runs in `mcr.microsoft.com/playwright:v1.55.1-jammy` on every push and pull request. This Linux/CI run is authoritative; local runs on Windows or macOS can produce different rasterization and are not baseline-authoritative. To regenerate baselines, trigger **Canvas visual tests → Run workflow** in GitHub Actions. Inside the pinned container, the workflow runs `corepack pnpm exec playwright test -c packages/render-canvas/playwright.config.ts --update-snapshots`, removes old `*-win32.png` files, uploads the Linux results, and opens a pull request. Windows and macOS users should trigger this workflow rather than run snapshot generation locally. No local Docker recipe is provided, so regeneration cannot replace the host's `node_modules`.

Run the browser suite locally with `corepack pnpm test:visual`. Property coverage is explicit: `loading-spinner` covers rotate, radius, fill, and opacity; `staggered-cards` covers opacity, radius, and fill; `spring-card` covers scale, radius, and fill; `text-reveal` covers text, opacity, fill, and radius; `image-product` covers image, scale, opacity, text, fill, and radius; `blur-glow` covers blur, fill, and radius.
