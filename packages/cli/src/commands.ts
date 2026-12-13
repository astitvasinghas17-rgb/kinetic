import { spawnSync } from "node:child_process";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, extname, join, resolve } from "node:path";
import {
  compileScene,
  KineticError,
  type SceneIR,
  type SceneSampler,
  type SceneStateBuffer,
} from "kinetic-motion";

type ExportFormat = "png-sequence" | "gif" | "mp4";
const require = createRequire(typeof __filename === "string" ? __filename : import.meta.url);

/** I/O hooks used by the CLI and its tests. */
export interface CliOptions {
  /** Current working directory used to resolve input and output paths. */
  readonly cwd?: string;
  /** Environment passed to ffmpeg discovery and execution. */
  readonly env?: NodeJS.ProcessEnv;
  /** Write normal output. */
  readonly stdout?: (message: string) => void;
  /** Write errors and warnings. */
  readonly stderr?: (message: string) => void;
}

/**
 * Validate and execute one Kinetic CLI command.
 * @param args Command arguments after the executable name.
 * @param options Optional working directory and output streams.
 * @returns Process-style exit code: zero for success, one for failure.
 */
export async function runCli(args: readonly string[], options: CliOptions = {}): Promise<number> {
  const cwd = options.cwd ?? process.cwd();
  const stdout = options.stdout ?? ((message: string) => process.stdout.write(`${message}\n`));
  const stderr = options.stderr ?? ((message: string) => process.stderr.write(`${message}\n`));
  try {
    const [command, ...commandArgs] = args;
    if (command === "check") return await checkCommand(commandArgs, cwd, stdout);
    if (command === "compile") return await compileCommand(commandArgs, cwd, stdout);
    if (command === "export")
      return await exportCommand(commandArgs, cwd, options.env ?? process.env, stdout);
    throw new Error(usage());
  } catch (error) {
    stderr(formatError(error));
    return 1;
  }
}

async function checkCommand(
  args: readonly string[],
  cwd: string,
  stdout: (message: string) => void,
): Promise<number> {
  if (args.length !== 1) throw new Error("Usage: kinetic check file.kin");
  const inputPath = resolve(cwd, args[0]!);
  compileScene(await readFile(inputPath, "utf8"));
  stdout(`OK: ${inputPath}`);
  return 0;
}

async function compileCommand(
  args: readonly string[],
  cwd: string,
  stdout: (message: string) => void,
): Promise<number> {
  if (args.length !== 3 || args[1] !== "-o") {
    throw new Error("Usage: kinetic compile file.kin -o out.json");
  }
  const inputPath = resolve(cwd, args[0]!);
  const outputPath = resolve(cwd, args[2]!);
  const ir = compileScene(await readFile(inputPath, "utf8"));
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(ir, null, 2)}\n`, "utf8");
  stdout(`Wrote ${outputPath}`);
  return 0;
}

async function exportCommand(
  args: readonly string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  stdout: (message: string) => void,
): Promise<number> {
  const parsed = parseExportArguments(args);
  const inputPath = resolve(cwd, parsed.input);
  const ir = compileScene(await readFile(inputPath, "utf8"));
  if (ir.durationSeconds === "infinite" && parsed.durationSeconds === undefined) {
    throw new Error("Infinite timelines require --duration S for export.");
  }
  const durationSeconds = parsed.durationSeconds ?? ir.durationSeconds;
  if (durationSeconds === "infinite") throw new Error("Export duration must be finite.");
  const frameCount = Math.max(1, Math.ceil(durationSeconds * parsed.fps));
  const outputPath = defaultOutputPath(inputPath, parsed.format);

  if (parsed.format !== "png-sequence") ensureFfmpegAvailable(env);

  const sequenceDirectory = parsed.format === "png-sequence" ? outputPath : `${outputPath}.frames`;
  await renderPngSequence(ir, sequenceDirectory, parsed.fps, frameCount);
  if (parsed.format !== "png-sequence") {
    const ffmpegArgs = makeFfmpegArguments(
      parsed.format,
      sequenceDirectory,
      outputPath,
      parsed.fps,
    );
    const result = spawnSync("ffmpeg", ffmpegArgs, { encoding: "utf8", env });
    if (result.error !== undefined) throw result.error;
    if (result.status !== 0)
      throw new Error(`ffmpeg failed: ${result.stderr || `exit code ${result.status}`}`);
  }
  stdout(
    parsed.format === "png-sequence"
      ? `Rendered ${frameCount} PNG frames to ${sequenceDirectory}`
      : `Rendered ${frameCount} frames and encoded ${outputPath}`,
  );
  return 0;
}

interface ParsedExportArguments {
  readonly input: string;
  readonly format: ExportFormat;
  readonly fps: number;
  readonly durationSeconds: number | undefined;
}

function parseExportArguments(args: readonly string[]): ParsedExportArguments {
  const input = args[0];
  if (input === undefined || input.startsWith("--")) {
    throw new Error(
      "Usage: kinetic export file.kin --format png-sequence|gif|mp4 --fps N [--duration S] [--output path]",
    );
  }
  let format: ExportFormat | undefined;
  let fps: number | undefined;
  let durationSeconds: number | undefined;
  for (let index = 1; index < args.length; index += 2) {
    const flag = args[index]!;
    const value = args[index + 1];
    if (value === undefined || value.startsWith("--"))
      throw new Error(`Option ${flag} requires a value.`);
    if (flag === "--format") {
      if (value !== "png-sequence" && value !== "gif" && value !== "mp4") {
        throw new Error(`Unsupported export format "${value}". Use png-sequence, gif, or mp4.`);
      }
      format = value;
    } else if (flag === "--fps") {
      fps = parsePositiveNumber(value, "--fps");
    } else if (flag === "--duration") {
      durationSeconds = parseDuration(value);
    } else {
      throw new Error(`Unknown export option "${flag}".`);
    }
  }
  if (format === undefined) throw new Error("Export requires --format.");
  if (fps === undefined) throw new Error("Export requires --fps.");
  return { input, format, fps, durationSeconds };
}

function parsePositiveNumber(value: string, option: string): number {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0)
    throw new Error(`${option} must be a positive finite number.`);
  return number;
}

function parseDuration(value: string): number {
  const seconds = Number(value.endsWith("s") ? value.slice(0, -1) : value);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new Error("--duration must be a positive finite number of seconds.");
  }
  return seconds;
}

function defaultOutputPath(inputPath: string, format: ExportFormat): string {
  const base = join(dirname(inputPath), basename(inputPath, extname(inputPath)));
  return format === "png-sequence" ? `${base}-frames` : `${base}.${format}`;
}

function ensureFfmpegAvailable(env: NodeJS.ProcessEnv): void {
  const result = spawnSync("ffmpeg", ["-version"], { encoding: "utf8", env });
  if (result.error !== undefined && "code" in result.error && result.error.code === "ENOENT") {
    throw new Error(
      "FFmpeg is required for GIF/MP4 export but was not found on PATH. Install FFmpeg or use --format png-sequence.",
    );
  }
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0)
    throw new Error(`FFmpeg check failed: ${result.stderr || `exit code ${result.status}`}`);
}

function makeFfmpegArguments(
  format: Exclude<ExportFormat, "png-sequence">,
  sequenceDirectory: string,
  outputPath: string,
  fps: number,
): string[] {
  const inputPattern = join(sequenceDirectory, "frame-%06d.png");
  return format === "gif"
    ? [
        "-y",
        "-framerate",
        String(fps),
        "-i",
        inputPattern,
        "-filter_complex",
        "[0:v]split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse",
        outputPath,
      ]
    : [
        "-y",
        "-framerate",
        String(fps),
        "-i",
        inputPattern,
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        outputPath,
      ];
}

async function renderPngSequence(
  ir: SceneIR,
  outputDirectory: string,
  fps: number,
  frameCount: number,
): Promise<void> {
  await mkdir(outputDirectory, { recursive: true });
  const existingFiles = await readdir(outputDirectory, { withFileTypes: true });
  for (const entry of existingFiles) {
    if (entry.isFile() && /^frame-\d{6}\.png$/.test(entry.name)) {
      await rm(join(outputDirectory, entry.name));
    }
  }
  const chromium = await loadChromium();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: ir.width, height: ir.height },
      deviceScaleFactor: 1,
    });
    await page.setContent(`<canvas id="scene" width="${ir.width}" height="${ir.height}"></canvas>`);
    const bundlePath = require.resolve("kinetic-motion-render-canvas/browser");
    await page.addScriptTag({ path: bundlePath });
    await page.evaluate(async (sceneIR) => {
      const canvas = document.querySelector("canvas");
      if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Export canvas was not created.");
      const sampler = window.KineticCanvas.createSceneSampler(sceneIR);
      const state = sampler.createState();
      const renderer = window.KineticCanvas.createCanvasRenderer(canvas, sceneIR, {
        devicePixelRatio: 1,
        observeResize: false,
      });
      await renderer.waitForImages();
      window.__kineticExport = { sampler, state, renderer, canvas };
    }, ir);
    for (let frame = 0; frame < frameCount; frame += 1) {
      const dataUrl = await page.evaluate((timeSeconds) => {
        const output = window.__kineticExport;
        if (output === undefined) throw new Error("Export renderer was not initialized.");
        output.sampler.sampleInto(timeSeconds, output.state);
        output.renderer.render(output.state);
        return output.canvas.toDataURL("image/png");
      }, frame / fps);
      const payload = dataUrl.slice(dataUrl.indexOf(",") + 1);
      await writeFile(
        join(outputDirectory, `frame-${String(frame).padStart(6, "0")}.png`),
        Buffer.from(payload, "base64"),
      );
    }
    await page.evaluate(() => window.__kineticExport?.renderer.dispose());
    await page.close();
  } finally {
    await browser.close();
  }
}

async function loadChromium(): Promise<typeof import("playwright").chromium> {
  try {
    require.resolve("playwright");
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "MODULE_NOT_FOUND" &&
      error.message.includes("playwright")
    ) {
      throw new Error(
        'Playwright is an optional dependency required for export. Install it with "npm install playwright" or "pnpm add playwright".',
        { cause: error },
      );
    }
    throw error;
  }
  return (await import("playwright")).chromium;
}

function formatError(error: unknown): string {
  if (error instanceof KineticError) return error.message;
  if (error instanceof Error) return error.message;
  return String(error);
}

function usage(): string {
  return [
    "Usage:",
    "  kinetic check file.kin",
    "  kinetic compile file.kin -o out.json",
    "  kinetic export file.kin --format png-sequence|gif|mp4 --fps N [--duration S]",
  ].join("\n");
}

declare global {
  interface Window {
    KineticCanvas: {
      createCanvasRenderer: typeof import("kinetic-motion-render-canvas").createCanvasRenderer;
      createSceneSampler: typeof import("kinetic-motion").createSceneSampler;
      sampleScene: typeof import("kinetic-motion").sampleScene;
    };
    __kineticExport?: {
      readonly sampler: SceneSampler;
      readonly state: SceneStateBuffer;
      readonly renderer: import("kinetic-motion-render-canvas").CanvasRenderer;
      readonly canvas: HTMLCanvasElement;
    };
  }
}
