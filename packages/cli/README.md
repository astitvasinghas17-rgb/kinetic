# kinetic-motion-cli

Command-line tools for validating and compiling Kinetic scenes and exporting
deterministic frames.

```sh
npm install --global kinetic-motion-cli
kinetic check scene.kin
kinetic compile scene.kin -o scene.json
kinetic export scene.kin --format png-sequence --fps 30 --duration 2s
```

PNG sequence is the primary export format. GIF and MP4 encoding are experimental
and require FFmpeg on `PATH`. Export uses fixed frame timestamps; it does not
advance a wall clock. An infinite loop requires `--duration`.

The package requires Node.js 20+. Playwright is an optional peer used only by
`export`; install it with `npm install --global kinetic-motion-cli playwright`
for a global CLI, or `npm install --save-dev playwright` in a local project.
Install Playwright's Chromium browser before exporting. `check` and `compile`
work without Playwright. If export cannot find Playwright, it prints an install
hint. See the [CLI guide](https://github.com/astitvasinghas17-rgb/kinetic/blob/main/docs/cli.md).
