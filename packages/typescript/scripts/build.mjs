import { build } from "esbuild"
import { mkdir, readFile, writeFile, rm } from "node:fs/promises"
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)
const { dependencies } = require("../package.json")
await rm("dist", { recursive: true, force: true })
await rm("build/types", { recursive: true, force: true })
await mkdir("dist", { recursive: true })
for (const entry of ["index", "options"]) {
  await build({
    entryPoints: [`src/${entry}.ts`],
    outfile: `dist/${entry}.js`,
    platform: "node",
    target: "node22",
    bundle: true,
    format: "esm",
    sourcemap: true,
    external: Object.keys(dependencies),
  })
}
execFileSync(process.execPath, [require.resolve("typescript/bin/tsc"), "--noEmit", "false", "--emitDeclarationOnly",
  "--declaration", "--outDir", "build/types"], { stdio: "inherit" })
for (const entry of ["index", "options"]) {
  execFileSync(process.execPath, [require.resolve("dts-bundle-generator/dist/bin/dts-bundle-generator.js"),
    "--no-check", "--external-inlines=gymcraft", "--out-file", `dist/${entry}.d.ts`, `build/types/${entry}.d.ts`],
  { stdio: "inherit" })
}
const lock = JSON.parse(await readFile("package-lock.json", "utf8"))
const sdk = lock.packages?.["node_modules/gymcraft"]
await writeFile("dist/sdk-build.json", JSON.stringify({ version: sdk?.version ?? "1.3.3", protocolVersion: 2 }) + "\n")
