import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { compileScene } from "./index.js";

const examplesDirectory = resolve(import.meta.dirname, "../../../examples");

describe("top-level example scenes", () => {
  it("compiles all ten documented scenes", async () => {
    const files = (await readdir(examplesDirectory)).filter((file) => file.endsWith(".kin")).sort();

    expect(files).toHaveLength(10);
    for (const file of files) {
      const source = await readFile(resolve(examplesDirectory, file), "utf8");
      expect(() => compileScene(source), file).not.toThrow();
    }
  });
});
