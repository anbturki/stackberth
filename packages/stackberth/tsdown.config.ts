import { cp, rm } from "node:fs/promises";
import { defineConfig } from "tsdown";
import { COMPOSE_FILE } from "./src/compose-files.ts";

const REPOSITORY = "../..";

export default defineConfig({
  entry: ["src/cli.ts"],
  format: ["esm"],
  platform: "node",
  target: "node20.12",
  dts: false,
  async onSuccess() {
    await rm("assets", { recursive: true, force: true });
    for (const file of Object.values(COMPOSE_FILE)) {
      await cp(`${REPOSITORY}/${file}`, `assets/${file}`);
    }
    await rm("page", { recursive: true, force: true });
    await cp(`${REPOSITORY}/apps/setup/dist`, "page", { recursive: true });
  },
});
