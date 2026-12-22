import { mkdir, readdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

/** 把唯一权威 J2 源文件生成可随 ESM 打包的字符串映射。 */
async function collect(directory, prefix = "") {
  const result = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    const name = prefix + entry.name
    if (entry.isDirectory()) result.push(...await collect(path, name + "/"))
    else if (entry.isFile() && entry.name.endsWith(".j2")) {
      result.push([name.replaceAll("\\", "/"), await readFile(path, "utf8")])
    }
  }
  return result
}

const root = "src/llm/templates"
const entries = await collect(root)
const body = entries.map(([name, source]) => `  ${JSON.stringify(name)}: ${JSON.stringify(source)},`).join("\n")
await mkdir("src/llm/generated", { recursive: true })
await writeFile("src/llm/generated/templates.ts", `/** 由 generate-templates.mjs 从 J2 源文件生成，请勿手改。 */\nexport const templateSources: Readonly<Record<string, string>> = {\n${body}\n}\n`, "utf8")
