import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "./commands.js";

const sceneSource = `scene cli 24x24 {
  shape box = rect(x: 2, y: 2, w: 20, h: 20, fill: #f00)
  timeline main { 0s box : x 2 -> 4 over 1s }
}`;

const infiniteSceneSource = `scene infinite-cli 24x24 {
  shape box = rect(x: 2, y: 2, w: 20, h: 20, fill: #f00)
  timeline main { loop(infinite) { 0s box : x 2 -> 4 over 1s } }
}`;

let temporaryDirectory = "";

async function prepareScene(source = sceneSource): Promise<string> {
  temporaryDirectory = await mkdtemp(join(tmpdir(), "kinetic-cli-"));
  const inputPath = join(temporaryDirectory, "scene.kin");
  await writeFile(inputPath, source, "utf8");
  return inputPath;
}

afterEach(async () => {
  if (temporaryDirectory !== "") {
    await rm(temporaryDirectory, { recursive: true, force: true });
    temporaryDirectory = "";
  }
});

describe("kinetic CLI commands", () => {
  it("checks a valid scene", async () => {
    const inputPath = await prepareScene();
    const stdout: string[] = [];

    await expect(
      runCli(["check", inputPath], { stdout: (line) => stdout.push(line) }),
    ).resolves.toBe(0);
    expect(stdout[0]).toContain("OK:");
  });

  it("returns a non-zero check code with located compiler errors and suggested fixes", async () => {
    const inputPath = await prepareScene("scene broken 24x24 { timeline main {");
    const stderr: string[] = [];

    await expect(
      runCli(["check", inputPath], { stderr: (line) => stderr.push(line) }),
    ).resolves.toBe(1);
    expect(stderr[0]).toMatch(/line 1, column \d+.*Suggested fix:/);
  });

  it("reports missing inputs and invalid command arguments as errors", async () => {
    const inputPath = await prepareScene();
    const stderr: string[] = [];

    await expect(
      runCli(["check", join(temporaryDirectory, "missing.kin")], {
        stderr: (line) => stderr.push(line),
      }),
    ).resolves.toBe(1);
    await expect(
      runCli(["compile", inputPath], { stderr: (line) => stderr.push(line) }),
    ).resolves.toBe(1);
    await expect(
      runCli(["export", inputPath, "--format"], { stderr: (line) => stderr.push(line) }),
    ).resolves.toBe(1);

    expect(stderr[0]).toContain("ENOENT");
    expect(stderr[1]).toContain("Usage: kinetic compile");
    expect(stderr[2]).toContain("requires a value");
  });

  it("reports output filesystem errors instead of claiming compilation succeeded", async () => {
    const inputPath = await prepareScene();
    const blockerPath = join(temporaryDirectory, "not-a-directory");
    await writeFile(blockerPath, "file");
    const stderr: string[] = [];

    await expect(
      runCli(["compile", inputPath, "-o", join(blockerPath, "scene.json")], {
        stderr: (line) => stderr.push(line),
      }),
    ).resolves.toBe(1);

    expect(stderr[0]).toMatch(/EEXIST|ENOTDIR/);
  });

  it("propagates success and error exit codes through the executable bin", async () => {
    const inputPath = await prepareScene();
    const invalidPath = join(temporaryDirectory, "invalid.kin");
    await writeFile(invalidPath, "scene broken 24x24 { timeline main {", "utf8");
    const cliPath = resolve(import.meta.dirname, "../dist/cli.js");
    const validResult = spawnSync(process.execPath, [cliPath, "check", inputPath], {
      encoding: "utf8",
    });
    const invalidResult = spawnSync(process.execPath, [cliPath, "check", invalidPath], {
      encoding: "utf8",
    });

    expect(validResult.status).toBe(0);
    expect(invalidResult.status).toBe(1);
    expect(invalidResult.stderr).toMatch(/line 1, column \d+.*Suggested fix:/);
  });

  it("loads the CommonJS command entry", async () => {
    const inputPath = await prepareScene();
    const commonJs = createRequire(import.meta.url)(
      "../dist/commands.cjs",
    ) as typeof import("./commands.js");

    await expect(commonJs.runCli(["check", inputPath], { stdout: () => undefined })).resolves.toBe(
      0,
    );
  });

  it("compiles IR to the requested JSON output", async () => {
    const inputPath = await prepareScene();
    const outputPath = join(temporaryDirectory, "compiled", "scene.json");
    const stdout: string[] = [];

    await expect(
      runCli(["compile", inputPath, "-o", outputPath], { stdout: (line) => stdout.push(line) }),
    ).resolves.toBe(0);
    const ir = JSON.parse(await readFile(outputPath, "utf8")) as {
      schemaVersion: number;
      name: string;
    };
    expect(ir.schemaVersion).toBe(4);
    expect(ir.name).toBe("cli");
    expect(stdout[0]).toContain(outputPath);
  });

  it("rejects exports missing required duration for infinite loops", async () => {
    const inputPath = await prepareScene(infiniteSceneSource);
    const stderr: string[] = [];

    await expect(
      runCli(["export", inputPath, "--format", "png-sequence", "--fps", "1"], {
        stderr: (line) => stderr.push(line),
      }),
    ).resolves.toBe(1);
    expect(stderr[0]).toContain("Infinite timelines require --duration");
  });

  it("rejects invalid frame rates and unsupported export formats", async () => {
    const inputPath = await prepareScene();
    const stderr: string[] = [];

    await expect(
      runCli(["export", inputPath, "--format", "png-sequence", "--fps", "0"], {
        stderr: (line) => stderr.push(line),
      }),
    ).resolves.toBe(1);
    await expect(
      runCli(["export", inputPath, "--format", "webm", "--fps", "24"], {
        stderr: (line) => stderr.push(line),
      }),
    ).resolves.toBe(1);
    expect(stderr.join("\n")).toContain("positive finite number");
    expect(stderr.join("\n")).toContain("Unsupported export format");
  });

  it("prints a clear message when FFmpeg is unavailable", async () => {
    const inputPath = await prepareScene();
    const stderr: string[] = [];
    const env = { ...process.env, PATH: temporaryDirectory };

    await expect(
      runCli(["export", inputPath, "--format", "gif", "--fps", "24"], {
        env,
        stderr: (line) => stderr.push(line),
      }),
    ).resolves.toBe(1);
    expect(stderr[0]).toContain("FFmpeg is required");
  });

  it("exports deterministic PNG frames through Playwright", async () => {
    const inputPath = await prepareScene();
    const outputDirectory = join(temporaryDirectory, "scene-frames");

    await expect(
      runCli(["export", inputPath, "--format", "png-sequence", "--fps", "2", "--duration", "1s"], {
        cwd: temporaryDirectory,
      }),
    ).resolves.toBe(0);
    const files = await readdir(outputDirectory);
    expect(files).toEqual(["frame-000000.png", "frame-000001.png"]);
    const firstFrame = await readFile(join(outputDirectory, files[0]!));
    const secondFrame = await readFile(join(outputDirectory, files[1]!));
    expect(firstFrame.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(firstFrame.equals(secondFrame)).toBe(false);

    await runCli([
      "export",
      inputPath,
      "--format",
      "png-sequence",
      "--fps",
      "2",
      "--duration",
      "1s",
    ]);
    expect(await readFile(join(outputDirectory, files[0]!))).toEqual(firstFrame);
    expect(await readFile(join(outputDirectory, files[1]!))).toEqual(secondFrame);
  }, 120_000);
});
