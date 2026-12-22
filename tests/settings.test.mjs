import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { loadLLMConfig, resolveSettings } from "../dist/index.js"
import { createDefaultOverrides } from "../dist/options.js"

/** 区分文件省略、显式 false/0/空列表和宿主覆盖，并确保读取不写配置。 */
test("统一配置合并保留显式值且低层 API 回退兼容", t => {
  const cwd = mkdtempSync(join(tmpdir(), "gymcraft-settings-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const bare = resolveSettings(cwd, {})
  assert.equal(bare.llm.retries, 3)
  assert.equal(bare.llm.defaultTimeout, 10)
  assert.equal(bare.llm.maxTimeout, 60)
  assert.equal(existsSync(join(cwd, ".gymcraft")), false)
  assert.equal(loadLLMConfig(join(cwd, "missing.toml")).retries, 2)
  mkdirSync(join(cwd, ".gymcraft"))
  writeFileSync(join(cwd, ".gymcraft", "environment.toml"), '[reset.options]\ndisable_vanilla_ai=false\nmax_actions_per_step=0\n' +
    '[reset.options.components."third_party:custom"]\nzero=0\nenabled=false\n')
  writeFileSync(join(cwd, ".gymcraft", "llm.toml"), '[render]\nfeedback_fields=[]\nfloat_precision=0\n')
  const result = resolveSettings(cwd, { disable_vanilla_ai: true, max_actions_per_step: 9, feedback_fields: ["last_actions"] })
  assert.equal(result.config.reset.options.disable_vanilla_ai, false)
  assert.equal(result.config.reset.options.max_actions_per_step, 0)
  assert.deepEqual(result.llm.render.feedbackFields, [])
  assert.equal(result.llm.render.floatPrecision, 0)
  assert.deepEqual(result.config.reset.options.components["third_party:custom"], { zero: 0, enabled: false })
  const defaults = createDefaultOverrides()
  assert.equal(defaults.default_timeout_seconds, 10)
})
