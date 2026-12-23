import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { $ } from "bun";

const LIBRARIES = ["common", "core"] as const;
const COMMAND = "stackberth";
const ROOT = join(import.meta.dir, "..");
const OUT = join(ROOT, "release");

type Manifest = {
  name: string;
  version: string;
  exports: Record<string, string>;
  bin?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
};

async function readManifest(dir: string): Promise<Manifest> {
  return JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
}

function builtEntry(source: string): { types: string; default: string } {
  const built = source.replace("./", "./dist/").replace(/\.ts$/, "");
  return { types: `${built}.d.ts`, default: `${built}.js` };
}

const sources = LIBRARIES.map((name) => join(ROOT, "packages", name));
const manifests = await Promise.all(sources.map(readManifest));
const versions = new Map(manifests.map((m) => [m.name, m.version]));

function publishedRange(name: string, range: string): string {
  if (!range.startsWith("workspace:")) return range;
  const version = versions.get(name);
  if (!version) throw new Error(`${name} is not a published package`);
  return `^${version}`;
}

async function writePackage(target: string, source: string, manifest: object) {
  await cp(join(source, "README.md"), join(target, "README.md"));
  await cp(join(ROOT, "LICENSE"), join(target, "LICENSE"));
  await cp(join(ROOT, "NOTICE"), join(target, "NOTICE"));
  await writeFile(
    join(target, "package.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
}

async function packCommand() {
  const source = join(ROOT, "packages", COMMAND);
  const target = join(OUT, COMMAND);
  const { scripts, devDependencies, exports, ...manifest } =
    await readManifest(source);
  const directories = ["dist", "assets", "page"];

  await $`bunx turbo build --filter=${COMMAND}`.cwd(ROOT);
  await mkdir(target, { recursive: true });
  for (const directory of directories) {
    await cp(join(source, directory), join(target, directory), {
      recursive: true,
    });
  }
  await writePackage(target, source, {
    ...manifest,
    files: [...directories, "NOTICE"],
    publishConfig: { access: "public" },
  });
  console.log(`packed ${manifest.name}@${manifest.version} -> ${target}`);
}

await rm(OUT, { recursive: true, force: true });
await packCommand();

for (const [index, source] of sources.entries()) {
  const { scripts, devDependencies, ...manifest } = manifests[index];
  const target = join(OUT, LIBRARIES[index]);

  await $`bun run build`.cwd(source);
  await mkdir(target, { recursive: true });
  await cp(join(source, "dist"), join(target, "dist"), { recursive: true });

  const exportEntries = Object.entries(manifest.exports).map(
    ([subpath, file]) => [subpath, builtEntry(file)] as const,
  );
  const dependencies = Object.entries(manifest.dependencies ?? {}).map(
    ([name, range]) => [name, publishedRange(name, range)] as const,
  );
  const published = {
    ...manifest,
    exports: Object.fromEntries(exportEntries),
    dependencies: Object.fromEntries(dependencies),
    files: ["dist", "NOTICE"],
    publishConfig: { access: "public" },
  };
  await writePackage(target, source, published);
  console.log(`packed ${manifest.name}@${manifest.version} -> ${target}`);
}
