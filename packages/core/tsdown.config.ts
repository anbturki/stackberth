import { defineConfig } from "tsdown";
import manifest from "./package.json" with { type: "json" };

export default defineConfig({
  entry: Object.values(manifest.exports),
  root: ".",
  unbundle: true,
  format: ["esm"],
  platform: "node",
  fixedExtension: false,
  dts: true,
});
