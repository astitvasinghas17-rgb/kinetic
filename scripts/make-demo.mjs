import { spawnSync } from "node:child_process";
import { copyFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import process from "node:process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const input = resolve(root, "examples/loading-spinner.kin");
const cli = resolve(root, "packages/cli/dist/cli.js");
const result = spawnSync(
  process.execPath,
  [cli, "export", input, "--format", "gif", "--fps", "24", "--duration", "10s"],
  { cwd: root, stdio: "inherit" },
);

if (result.error) throw result.error;
if (result.status !== 0) {
  process.exitCode = result.status ?? 1;
} else {
  await copyFile(
    resolve(root, "examples/loading-spinner.gif"),
    join(root, "docs/assets/kinetic-demo.gif"),
  );
  process.stdout.write("Wrote docs/assets/kinetic-demo.gif\n");
}
