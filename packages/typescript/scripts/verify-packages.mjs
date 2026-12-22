import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const npmCli = process.env.npm_execpath
assert.ok(npmCli, "请通过 npm run test:package 执行制品验收")
const packages = [
  { name: "gymcraft-llm", file: "gymcraft-llm-0.1.0.tgz", check: `
    import { ActionParser, ObservationRenderer } from "gymcraft-llm";
    import { createDefaultOverrides } from "gymcraft-llm/options";
    const parser = new ActionParser();
    if (parser.parse("/jump").actions.length !== 1) throw Error("动作解析失败");
    new ObservationRenderer();
    if (createDefaultOverrides().max_invalid_retries !== 3) throw Error("默认值错误");
    console.log("gymcraft-llm 独立安装运行通过");
  ` },
  { name: "gymcraft-dsh", file: resolve("../../../gymcraft-dsh/gymcraft-dsh-0.1.12.tgz"), check: `
    import * as plugin from "gymcraft-dsh";
    import { ActionParser } from "gymcraft-dsh/dist/llm.js";
    if (plugin.name !== "gymcraft" || typeof plugin.apply !== "function") throw Error("DSH 入口无效");
    if (new ActionParser().parse("/jump").actions.length !== 1) throw Error("旧 LLM 入口无效");
    console.log("gymcraft-dsh 独立安装运行通过");
  ` },
  { name: "gymcraft-pi", file: resolve("../../../gymcraft-pi/gymcraft-pi-0.1.0.tgz"), check: `
    import extension from "gymcraft-pi";
    const tools = [];
    const pi = {
      registerTool(definition) { tools.push(definition) }, registerCommand() {}, on() { return () => {} },
      getActiveTools() { return [] }, setActiveTools() {},
    };
    extension(pi);
    if (tools.length !== 5) throw Error("Pi 工具数量错误");
    console.log("gymcraft-pi 独立安装与工具注册通过");
  ` },
  { name: "gymcraft-opencode", file: resolve("../../../gymcraft-opencode/gymcraft-opencode-0.1.0.tgz"), check: `
    import plugin from "gymcraft-opencode";
    if (plugin.id !== "gymcraft" || typeof plugin.setup !== "function") throw Error("OpenCode 入口无效");
    console.log("gymcraft-opencode 独立安装运行通过");
  ` },
]

/** 在指定空目录运行 npm，禁止 NODE_PATH 将解析引回开发仓库。 */
async function npm(args, cwd) {
  const env = { ...process.env, NODE_PATH: undefined }
  const child = spawn(process.execPath, [npmCli, ...args], { cwd, env, stdio: ["ignore", "pipe", "pipe"] })
  let output = ""
  child.stdout.on("data", chunk => { output += chunk })
  child.stderr.on("data", chunk => { output += chunk })
  const code = await new Promise((resolveExit, reject) => {
    child.on("error", reject)
    child.on("exit", resolveExit)
  })
  if (code !== 0) throw Error("npm " + args.join(" ") + " 失败\n" + output)
  return output
}

/** 递归检查安装包不携带本地 TOML、密钥文件、测试基准或调试日志。 */
function inspectFiles(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue
    const path = join(directory, entry.name)
    if (entry.isDirectory()) inspectFiles(path)
    else if (/\.(?:toml|env|log)$|python-(?:actions|observation)\.json$/i.test(entry.name)) {
      throw Error("制品包含不应分发的文件 " + path)
    }
  }
}

for (const item of packages) {
  const directory = mkdtempSync(join(tmpdir(), "gymcraft-package-" + item.name + "-"))
  try {
    const artifact = item.file.includes("/") ? item.file : resolve(item.file)
    assert.ok(existsSync(artifact), "缺少制品 " + artifact)
    writeFileSync(join(directory, "package.json"), JSON.stringify({ private: true, type: "module" }))
    writeFileSync(join(directory, "check.mjs"), item.check)
    await npm(["install", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund", artifact], directory)
    await npm(["exec", "--", "node", "check.mjs"], directory)
    const installed = join(directory, "node_modules", item.name)
    assert.equal(existsSync(join(directory, "node_modules", "gymcraft")), false, "运行时不应安装私有 gymcraft SDK")
    inspectFiles(installed)
    const manifest = JSON.parse(readFileSync(join(installed, "package.json"), "utf8"))
    assert.equal(manifest.name, item.name)
  } finally {
    rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}
console.log("四个制品均已在空目录完成独立安装与运行验证")
