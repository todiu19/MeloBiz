// Vinext starts from .js paths even when Vite emits ESM .mjs entries.
import { existsSync, symlinkSync } from "node:fs";
for (const dir of ["dist/server", "dist/server/ssr"]) {
  if (existsSync(dir + "/index.mjs") && !existsSync(dir + "/index.js")) {
    symlinkSync("index.mjs", dir + "/index.js");
  }
}
