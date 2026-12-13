import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const temporaryDirectory = await mkdtemp(join(tmpdir(), "kinetic-packed-smoke-"));
const packagesDirectory = join(temporaryDirectory, "packages");
const projectDirectory = join(temporaryDirectory, "project");
const packageDirectories = ["packages/core", "packages/render-canvas", "packages/cli"];

function run(command, args, cwd, expectedStatus = 0) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    shell: process.platform === "win32" && command !== process.execPath,
  });
  if (result.status !== expectedStatus) {
    throw new Error(
      `${command} ${args.join(" ")} exited ${result.status}; expected ${expectedStatus}.\n${result.stdout}\n${result.stderr}`,
    );
  }
  return result;
}

try {
  await Promise.all([
    mkdir(packagesDirectory, { recursive: true }),
    mkdir(projectDirectory, { recursive: true }),
  ]);
  for (const packageDirectory of packageDirectories) {
    run(
      "corepack",
      ["pnpm", "pack", "--pack-destination", packagesDirectory],
      join(root, packageDirectory),
    );
  }

  const tarballs = (await readdir(packagesDirectory))
    .filter((name) => name.endsWith(".tgz"))
    .map((name) => join(packagesDirectory, name));
  assert.equal(tarballs.length, 3, "expected a tarball for each published package");
  await writeFile(
    join(projectDirectory, "package.json"),
    JSON.stringify({ name: "kinetic-packed-smoke", private: true, type: "module" }, null, 2),
  );
  run(
    "npm",
    ["install", "--ignore-scripts", "--no-audit", "--no-fund", ...tarballs],
    projectDirectory,
  );

  const require = createRequire(join(projectDirectory, "package.json"));
  const runtimeApi = require("kinetic-motion/runtime");
  assert.equal(runtimeApi.IR_SCHEMA_VERSION, 4);
  assert.equal(typeof runtimeApi.sampleScene, "function");
  assert.equal(typeof runtimeApi.createTimelineScheduler, "function");
  assert.equal(typeof runtimeApi.parseColor, "function");
  assert.equal("compileScene" in runtimeApi, false);
  const cliPath = join(projectDirectory, "node_modules", "kinetic-motion-cli", "dist", "cli.js");
  const sourcePath = join(projectDirectory, "scene.kin");
  const irPath = join(projectDirectory, "scene.json");
  const outputDirectory = join(projectDirectory, "scene-frames");
  await writeFile(
    sourcePath,
    `scene smoke 64x64 {
  shape card = rect(x: 0, y: 0, w: 16, h: 16, fill: #f00)
  timeline main {
    0s card : x 0 -> 40 over 1s
  }
}
`,
  );

  const checkResult = run(process.execPath, [cliPath, "check", sourcePath], projectDirectory);
  assert.match(checkResult.stdout, /OK:/);
  const compileResult = run(
    process.execPath,
    [cliPath, "compile", sourcePath, "-o", irPath],
    projectDirectory,
  );
  assert.match(compileResult.stdout, /Wrote/);
  assert.equal(exists(require, "playwright"), false, "Playwright should remain optional");

  const missingPeer = run(
    process.execPath,
    [cliPath, "export", sourcePath, "--format", "png-sequence", "--fps", "2"],
    projectDirectory,
    1,
  );
  assert.match(missingPeer.stderr, /optional dependency required for export/i);
  assert.match(missingPeer.stderr, /install playwright/i);

  run(
    "npm",
    ["install", "--ignore-scripts", "--no-audit", "--no-fund", "playwright@1.55.1"],
    projectDirectory,
  );
  run(
    process.execPath,
    [cliPath, "export", sourcePath, "--format", "png-sequence", "--fps", "2"],
    projectDirectory,
  );
  const frames = (await readdir(outputDirectory))
    .filter((name) => /^frame-\d{6}\.png$/.test(name))
    .sort();
  assert.equal(frames.length, 2, "one-second export at 2 fps should produce two frames");

  const { chromium } = require("playwright");
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 64, height: 64 },
      deviceScaleFactor: 1,
    });
    await page.setContent(
      '<!doctype html><html><body><canvas width="64" height="64"></canvas></body></html>',
    );
    await page.addScriptTag({
      path: require.resolve("kinetic-motion-render-canvas/browser"),
    });
    const ir = JSON.parse(await readFile(irPath, "utf8"));
    const redPixel = await page.evaluate(async (sceneIR) => {
      const canvas = document.querySelector("canvas");
      if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Missing browser-smoke canvas.");
      const sampler = window.KineticCanvas.createSceneSampler(sceneIR);
      const state = sampler.sample(0.5);
      const renderer = window.KineticCanvas.createCanvasRenderer(canvas, sceneIR, {
        devicePixelRatio: 1,
        observeResize: false,
      });
      renderer.render(state);
      const pixel = Array.from(canvas.getContext("2d").getImageData(22, 2, 1, 1).data);
      renderer.dispose();
      return pixel;
    }, ir);
    assert.deepEqual(
      redPixel,
      [255, 0, 0, 255],
      "packaged browser bundle should render a red pixel",
    );

    const framesAsBase64 = await Promise.all(
      frames.map(async (frame) =>
        (await readFile(join(outputDirectory, frame))).toString("base64"),
      ),
    );
    const renderedFrames = await page.evaluate(async (base64Frames) => {
      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 64;
      const context = canvas.getContext("2d");
      if (context === null) throw new Error("Unable to create export-frame comparison context.");
      const results = [];
      for (const base64 of base64Frames) {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0);
        results.push(Array.from(context.getImageData(0, 0, 64, 64).data));
      }
      return results;
    }, framesAsBase64);
    assert.notDeepEqual(renderedFrames[0], renderedFrames[renderedFrames.length - 1]);
    console.log(
      "Packed browser and CLI export smoke passed: red pixel, optional-peer behavior, 2 distinct PNG frames.",
    );
  } finally {
    await browser.close();
  }
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}

function exists(require, packageName) {
  try {
    require.resolve(packageName);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "MODULE_NOT_FOUND")
      return false;
    throw error;
  }
}
