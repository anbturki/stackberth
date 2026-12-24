import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { SHARE_IMAGE_SIZE } from "../lib/metadata";
import { SITE_ORIGIN } from "../lib/shared";

const CHROME =
  process.env.CHROME_PATH ??
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const home = readFileSync("out/index.html", "utf8");
const ship = home
  .match(/<svg viewBox="26 96 828 324".*?<\/svg>/s)?.[0]
  // lit windows belong to the dark theme
  .replace(/<path[^>]*var\(--yellow\)"[^>]*nightLight[^>]*><\/path>/, "");
if (!ship) throw new Error("No ship drawing in out/index.html. Build first.");

const { width, height } = SHARE_IMAGE_SIZE;
const html = `<!doctype html>
<meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@112,600;112,800&family=JetBrains+Mono:wght@700&display=block">
<style>
${readFileSync("app/palette.css", "utf8")}
body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; position: relative;
  background: var(--sky); color: var(--ink); font-family: Archivo; font-stretch: 112%; }
.hills { position: absolute; left: 0; bottom: 130px; width: ${width}px; height: 150px; }
.sea { position: absolute; left: 0; bottom: 0; width: ${width}px; height: 130px; background: var(--sea); }
.ship { position: absolute; right: 24px; bottom: 40px; width: 430px; }
.ship svg { display: block; width: 100%; }
.words { position: absolute; left: 72px; top: 60px; }
.name { font-size: 112px; font-weight: 800; letter-spacing: -0.025em; line-height: 1; }
.what { margin-top: 22px; font-size: 52px; font-weight: 800; line-height: 1.1; color: var(--red); }
.how { margin-top: 24px; font-size: 36px; font-weight: 600; line-height: 1.3; }
.command { position: absolute; left: 72px; bottom: 36px; padding: 14px 26px; background: var(--paper);
  color: var(--paper-ink); font: 700 34px "JetBrains Mono"; font-stretch: normal; }
</style>
<svg class="hills" viewBox="0 0 1440 150" preserveAspectRatio="none"><path d="M0 120C160 40 300 82 430 64S700 0 860 56 1140 82 1440 26V150H0Z" fill="var(--hills)"/></svg>
<div class="sea"></div>
<div class="ship">${ship}</div>
<div class="words">
  <div class="name">Stackberth</div>
  <div class="what">Self-hosted app platform</div>
  <div class="how">Deploy apps and databases<br>on your own servers</div>
</div>
<div class="command">npx stackberth</div>
<div style="position:absolute;right:30px;bottom:14px;color:var(--on-sea);font-size:22px;font-weight:600">${new URL(SITE_ORIGIN).host}</div>
`;

const dir = mkdtempSync(join(tmpdir(), "share-card-"));
const page = join(dir, "card.html");
writeFileSync(page, html);
execFileSync(CHROME, [
  "--headless",
  "--hide-scrollbars",
  "--force-device-scale-factor=1",
  `--user-data-dir=${join(dir, "profile")}`,
  `--window-size=${width},${height}`,
  "--virtual-time-budget=10000",
  `--screenshot=${resolve("public/og/home.png")}`,
  `file://${page}`,
]);
rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
