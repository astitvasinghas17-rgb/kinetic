# Kinetic CLI

The CLI validates and compiles `.kin` files and can export deterministic PNG frame sequences. Build the workspace first with `corepack pnpm build`.

## Validate

```sh
node packages/cli/dist/cli.js check examples/loading-spinner.kin
```

Successful validation prints the input path. Parse and compile failures include the source line, column, and suggested fix, and return a non-zero exit code.

## Compile to IR

```sh
node packages/cli/dist/cli.js compile examples/product-demo-walkthrough.kin -o out/scene.json
```

The output is the versioned JSON IR consumed by the runtime and renderers.

## Export (experimental)

```sh
node packages/cli/dist/cli.js export examples/loading-spinner.kin --format png-sequence --fps 30 --duration 3s
```

PNG sequence is the primary export format. Frames are sampled at deterministic times `frameIndex / fps`; export never uses wall-clock playback. If a timeline contains an infinite loop, `--duration S` is required. Finite timelines default to their compiled duration; `--duration` can override that window. The default PNG output directory is `<input>-frames`.

GIF and MP4 are experimental encodings of the same PNG sequence and require `ffmpeg` on `PATH`:

```sh
node packages/cli/dist/cli.js export examples/product-demo-walkthrough.kin --format gif --fps 24 --duration 2s
node packages/cli/dist/cli.js export examples/product-demo-walkthrough.kin --format mp4 --fps 30
```

If FFmpeg is unavailable, the CLI prints an installation hint and exits non-zero. PNG frames go to `<input>-frames`; GIF/MP4 files use the input basename and target extension. Image assets should use a URL or an embeddable `data:` URL for headless rendering.

Install the pinned Chromium browser if Playwright reports that its executable is missing:

```sh
corepack pnpm exec playwright install chromium
```
