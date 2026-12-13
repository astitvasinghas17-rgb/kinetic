# Kinetic Playground

The Vite playground combines a CodeMirror 6 DSL editor, live Canvas2D preview, and a scrubbable timeline.

## Run locally

```sh
corepack pnpm install
corepack pnpm build
corepack pnpm dev:playground
```

Open `http://127.0.0.1:5173/apps/playground/`. Select a scene from the example menu, edit the DSL, scrub or play the timeline, and change playback speed. Labels are shown as clickable timeline markers. Invalid edits display an inline compiler diagnostic and suggested fix while retaining the last successfully compiled preview.

The share button compresses the current source with the browser's `CompressionStream` and stores it in the URL hash. Opening that URL decompresses and restores the scene. The playground does not upload source code to a sharing service.

Use the theme button for light/dark mode; the layout adapts to narrow viewports. The editor uses a small stream-based Kinetic syntax highlighter and compiler-generated CodeMirror diagnostics.

## Tests

Run the browser smoke suite with:

```sh
corepack pnpm test:playground
```

The tests cover initial load, example listing, edits and retained valid preview, squiggles with source locations and repair hints, seeking, share URL round-trips, theme, playback, and speed controls.
