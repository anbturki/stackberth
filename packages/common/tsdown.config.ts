import { defineConfig } from "tsdown";
import manifest from "./package.json" with { type: "json" };

export default defineConfig({
  entry: Object.values(manifest.exports),
  root: ".",
  unbundle: true,
  format: ["esm"],
  platform: "neutral",
  dts: true,
  deps: { neverBundle: Object.keys(manifest.dependencies) },
});
