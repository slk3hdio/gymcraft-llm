import test from "node:test"
import assert from "node:assert/strict"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { SessionController } from "../dist/index.js"
import { deferred, flush, serverFixture } from "./fixture.mjs"

/** 验证启停授权前零副作用、重放去重、拒绝后继续和终局队列阻断。 */
test("一次性启停授权、请求重放与终局串行", async t => {
  const { cwd, log } = await serverFixture(t, { until: 1 })
  const approval = deferred()
  const requests = []
  const controller = new SessionController({ directory: cwd, confirm(request) { requests.push(request); return approval.promise } })
  t.after(() => controller.dispose())
  const starting = controller.start({ entityUuid: "test", requestId: "start-1" })
  assert.equal(controller.start({ entityUuid: "test", requestId: "start-1" }), starting)
  await flush()
  assert.equal(log.connects.length, 0)
  assert.equal(log.resets.length, 0)
  assert.equal(requests[0].impact, "将恢复环境基线")
  approval.resolve("rejected")
  assert.equal((await starting).ok, false)
  assert.equal(log.connects.length, 0)

  const approved = new SessionController({ directory: cwd, confirm: async () => "allowed-once" })
  t.after(() => approved.dispose())
  assert.equal((await approved.start({ requestId: "missing" })).ok, false)
  assert.equal(log.resets.length, 0)
  const started = await approved.start({ entityUuid: "test", requestId: "start-2" })
  assert.equal(started.ok, true, started.message)
  assert.equal(log.connects.length, 1)
  assert.equal(log.resets.length, 1)
  assert.equal((await approved.start({ entityUuid: "test", requestId: "start-2" })), started)
  assert.equal((await approved.start({ entityUuid: "other", requestId: "start-3" })).ok, false)
  assert.equal(log.resets.length, 1)
  const invalid = await approved.execute("missing slash", "bad-1")
  assert.match(invalid.feedback, /action-error/)
  assert.equal(log.steps.length, 0)
  const first = approved.execute("/jump", "a1")
  const second = approved.execute("/jump", "a2")
  await assert.rejects(second, /已结束/)
  await first
  assert.equal(log.steps.length, 1)
  assert.equal((await approved.stop({ requestId: "stop-denied" })).ok, true)
  assert.equal(log.closes, 1)
  assert.equal(log.resets.length, 1)
  await approved.dispose()
  await controller.dispose()
})

/** 拒绝停止不改变步数或帧，批准停止只 CloseSession，不额外 Reset。 */
test("停止拒绝保持原局，授权配置变化会作废", async t => {
  const { cwd, log } = await serverFixture(t)
  let allow = true
  const controller = new SessionController({ directory: cwd, confirm: async () => allow })
  t.after(() => controller.dispose())
  const started = await controller.start({ entityUuid: "test", task: "TASK", requestId: "start" })
  assert.equal(started.ok, true, started.message)
  await controller.execute("/jump", "one")
  allow = false
  const before = controller.currentGame.currentFrame()
  const denied = await controller.stop({ requestId: "denied" })
  assert.equal(denied.ok, false)
  assert.equal(log.closes, 0)
  assert.equal(controller.currentGame.currentFrame().id, before.id)
  await controller.execute("/jump", "two")
  assert.equal(log.steps.length, 2)

  const gate = deferred()
  let initialApproval = true
  const changing = new SessionController({ directory: cwd, confirm: () => initialApproval ? Promise.resolve(true) : gate.promise })
  t.after(() => changing.dispose())
  const otherStart = await changing.start({ entityUuid: "test", task: "TASK", requestId: "other-start" })
  assert.equal(otherStart.ok, true, otherStart.message)
  initialApproval = false
  const stopping = changing.stop({ requestId: "stale" })
  await flush()
  writeFileSync(join(cwd, ".gymcraft", "llm.toml"), 'task="CHANGED"\n')
  gate.resolve(true)
  assert.equal((await stopping).ok, false)
  assert.equal(log.closes, 0)
  await changing.dispose()
  await controller.dispose()
})

/** 首帧读取不消费，确认必须匹配帧号，反馈与状态均不包含调试字段。 */
test("帧确认与动作重放保持独立", async t => {
  const { cwd, log } = await serverFixture(t)
  const controller = new SessionController({ directory: cwd, confirm: async () => true })
  t.after(() => controller.dispose())
  const started = await controller.start({ entityUuid: "test", requestId: "start" })
  assert.equal(started.ok, true, started.message)
  const game = controller.currentGame
  assert.match(game.currentFrame().initial, /STATE_0!/)
  assert.match(game.currentFrame().initial, /STATE_0!/)
  game.acknowledge(999)
  assert.ok(game.currentFrame().initial)
  game.acknowledge(1)
  assert.equal(game.currentFrame().initial, undefined)
  const call = controller.execute("/jump", "same-call")
  assert.equal(controller.execute("/jump", "same-call"), call)
  const result = await call
  assert.match(result.feedback, /FEEDBACK_1!/)
  assert.doesNotMatch(result.feedback + result.frame.state, /SECRET_INFO|1234567/)
  await controller.execute("/jump", "different-call")
  assert.equal(log.steps.length, 2)
  const listed = await controller.listEnvironments()
  assert.equal(listed.items[0].entityUuid, "test")
  assert.equal(log.lists, 1)
  const status = controller.status()
  assert.equal(status.steps, 2)
  assert.equal(log.lists, 1)
  await controller.dispose()
})

/** 停止等待已发出的 Step，未发出的排队调用不会触达服务端。 */
test("停止等待在途动作且只关闭一次", async t => {
  const gate = deferred()
  const { cwd, log } = await serverFixture(t, { onStep({ n, done }) {
    if (n > 1) return
    gate.promise.then(async () => done(null, (await import("../node_modules/gymcraft/dist/generated/gymcraft/gym/rpc/env_service.js")).StepResponse.create(
      { observation: { header: { gameTick: 1n }, self: { name: "STATE_1" } } })))
  } })
  const controller = new SessionController({ directory: cwd, confirm: async () => true })
  t.after(() => controller.dispose())
  const started = await controller.start({ entityUuid: "test", requestId: "start" })
  assert.equal(started.ok, true, started.message)
  const stepping = controller.execute("/jump", "step")
  const queued = controller.execute("/jump", "queued")
  await flush()
  const stopping = controller.stop({ requestId: "stop" })
  await flush()
  assert.equal(log.steps.length, 1)
  assert.equal(log.closes, 0)
  gate.resolve()
  await stepping
  await assert.rejects(queued, /已结束/)
  assert.equal((await stopping).ok, true)
  assert.equal(log.closes, 1)
  assert.equal(log.resets.length, 1)
  assert.equal((await controller.stop({ requestId: "stop" })).ok, true)
  assert.equal(log.closes, 1)
  await controller.dispose()
})

/** 验证宿主可在会话存活期间切换工作目录，后续列举和启动都读取新配置。 */
test("目录回调在每次操作时读取最新会话目录", async t => {
  const first = await serverFixture(t)
  const second = await serverFixture(t)
  let directory = first.cwd
  const controller = new SessionController({ directory: () => directory, confirm: async () => true })
  t.after(() => controller.dispose())
  const started = await controller.start({ entityUuid: "test", requestId: "first-dir" })
  assert.equal(started.ok, true, started.message)
  assert.equal(first.log.resets.length, 1)
  assert.equal((await controller.stopFromPanel()).ok, true)
  directory = second.cwd
  const listed = await controller.listEnvironments()
  assert.equal(listed.address, second.address)
  assert.equal(second.log.lists, 1)
  assert.equal(first.log.lists, 0)
  const next = await controller.start({ entityUuid: "test", requestId: "second-dir" })
  assert.equal(next.ok, true, next.message)
  assert.equal(second.log.resets.length, 1)
  assert.equal(first.log.resets.length, 1)
  await controller.dispose()
})
