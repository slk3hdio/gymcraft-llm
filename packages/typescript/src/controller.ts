import { listEnvironments as queryEnvironments, type EnvironmentInfo, type JsonObject } from "gymcraft"
import { GameSession, type ExecuteResult, type GameSnapshot } from "./game.js"
import type { GameFrame } from "./observation.js"
import type { Overrides } from "./options.js"
import { resolveSettings } from "./settings.js"

/** 一次启停授权展示的全部影响，模型参数只作为数据出现。 */
export interface ConfirmationRequest {
  readonly operation: "start" | "stop"
  readonly requestId: string
  readonly address: string
  readonly entityUuid: string
  readonly task?: string
  readonly resetOptions?: JsonObject
  readonly steps?: number
  readonly instanceId?: number
  readonly impact: string
}

/** 宿主只能以 true 或 allowed-once 表示本次明确同意。 */
export type ConfirmationOutcome = boolean | "allowed-once" | "rejected" | "cancelled" | "unavailable"
export type ConfirmationHandler = (request: ConfirmationRequest, signal: AbortSignal) => Promise<ConfirmationOutcome>

/** 当前宿主会话的进程内状态，查询不会发出 RPC。 */
export interface ControllerSnapshot {
  readonly phase: "stopped" | "awaiting_start" | "starting" | "running" | "ended" | "faulted" |
    "awaiting_stop" | "stopping" | "disposed"
  readonly entityUuid?: string
  readonly address?: string
  readonly task?: string
  readonly steps: number
  readonly instanceId?: number
  readonly endReason?: GameSnapshot["endReason"]
  readonly pendingOperation?: "start" | "stop"
}

/** 启停操作的用户可读结果，重复 requestId 返回同一 Promise。 */
export interface ControllerResult {
  readonly ok: boolean
  readonly message: string
  readonly snapshot: ControllerSnapshot
}

/** 启动参数由宿主传入，不包含地址、reset 配置或授权结果。 */
export interface StartOptions {
  readonly entityUuid?: string
  readonly task?: string
  readonly requestId?: string
  readonly expectedAddress?: string
}

/** 停止参数只携带用于去重的宿主调用 ID。 */
export interface StopOptions {
  readonly requestId?: string
}

/** 宿主观测轨迹和动作工具生命周期回调。 */
export interface ControllerHooks {
  readonly onFrame?: (frame: GameFrame, callId?: string) => void
  readonly onGameChange?: (game?: GameSession) => void
  readonly onActiveChange?: (active: boolean) => void
}

/** 公共控制器的宿主配置；每个宿主会话必须创建独立实例。 */
export interface SessionControllerOptions {
  /** 项目配置所在的会话工作目录；可以是每次操作时读取最新目录的回调。 */
  readonly directory: string | (() => string)
  readonly overrides?: Overrides | (() => Overrides)
  readonly confirm?: ConfirmationHandler
  readonly hooks?: ControllerHooks
}

interface PendingOperation {
  readonly operation: "start" | "stop"
  readonly requestId: string
  readonly epoch: number
  readonly fingerprint: string
  readonly entityUuid: string
  readonly game?: GameSession
  readonly starting: boolean
}

let nextRequestId = 1

/** 汇合手动入口和模型工具，管理一次性授权、请求去重及唯一游戏实例。 */
export class SessionController {
  private readonly lifetime = new AbortController()
  private readonly hooks?: ControllerHooks
  private game?: GameSession
  private pending?: PendingOperation
  private epoch = 0
  private disposed = false
  private disposeTask?: Promise<void>
  private last?: GameSnapshot
  private readonly operations = new Map<string, Promise<ControllerResult>>()
  private readonly actionCalls = new Map<string, Promise<ExecuteResult>>()

  /** 保存会话工作目录与宿主回调，不建立任何网络连接。 */
  constructor(private readonly options: SessionControllerOptions) {
    this.hooks = options.hooks
  }

  /** 返回当前游戏，仅供宿主适配观测和工具说明，模型不能直接访问。 */
  get currentGame(): GameSession | undefined {
    return this.game
  }

  /** 读取本地状态和最近局次摘要，不发出 RPC。 */
  status(): ControllerSnapshot {
    if (this.disposed) return { phase: "disposed", steps: this.last?.steps ?? 0, entityUuid: this.last?.entityUuid }
    const game = this.game?.snapshot()
    const base = game ?? this.last
    const phase = this.pending?.starting ? this.pending.operation === "start" ? "starting" : "stopping"
      : this.pending ? this.pending.operation === "start" ? "awaiting_start" : "awaiting_stop"
        : game?.phase === "closed" ? "stopped" : game?.phase ?? "stopped"
    return {
      phase, entityUuid: base?.entityUuid, address: base?.address, task: base?.task,
      steps: base?.steps ?? 0, instanceId: base?.instanceId, endReason: base?.endReason,
      pendingOperation: this.pending?.operation,
    }
  }

  /** 仅向项目有效配置中的地址查询环境，不创建配置或自动选择实体。 */
  async listEnvironments(signal?: AbortSignal): Promise<{ address: string; items: EnvironmentInfo[] }> {
    signal?.throwIfAborted()
    const { config } = this.resolve()
    const items = await queryEnvironments(config.environment.address)
    signal?.throwIfAborted()
    return { address: config.environment.address, items }
  }

  /** 模型启动入口，每次都需要宿主确认回调给出本次授权。 */
  start(options: StartOptions = {}, signal?: AbortSignal): Promise<ControllerResult> {
    return this.startWith(options, signal, this.options.confirm)
  }

  /** 面板明确按钮的启动入口，仅由宿主 UI 操作调用。 */
  startFromPanel(options: StartOptions = {}, signal?: AbortSignal): Promise<ControllerResult> {
    return this.startWith(options, signal, async () => true)
  }

  /** 模型停止入口，与启动授权完全独立。 */
  stop(options: StopOptions = {}, signal?: AbortSignal): Promise<ControllerResult> {
    return this.stopWith(options, signal, this.options.confirm)
  }

  /** 面板明确按钮的停止入口，仅由宿主 UI 操作调用。 */
  stopFromPanel(options: StopOptions = {}, signal?: AbortSignal): Promise<ControllerResult> {
    return this.stopWith(options, signal, async () => true)
  }

  /** 在当前局内排队执行动作，并按宿主调用 ID 去重而非按 DSL 文本去重。 */
  execute(actions: string, requestId?: string, signal?: AbortSignal): Promise<ExecuteResult> {
    const id = requestId ?? "action-" + nextRequestId++
    const existing = this.actionCalls.get(id)
    if (existing) return existing
    const game = this.game
    if (!game || this.disposed) return Promise.reject(Error("GymCraft 尚未启动"))
    const promise = game.execute(actions, signal, id).then(result => {
      if (result.ended) this.hooks?.onActiveChange?.(false)
      return result
    }, error => {
      this.hooks?.onActiveChange?.(false)
      throw error
    })
    this.actionCalls.set(id, promise)
    return promise
  }

  /** 解析启动目标、申请授权并核对快照，批准后只连接和重置一次。 */
  private startWith(input: StartOptions, signal: AbortSignal | undefined,
    confirm?: ConfirmationHandler): Promise<ControllerResult> {
    const requestId = input.requestId ?? "start-" + nextRequestId++
    return this.once("start:" + requestId, async () => {
      if (this.disposed) return this.failure("GymCraft 会话已销毁")
      if (this.game || this.pending) return this.failure("游戏已启动或存在待确认操作，请先停止当前环境")
      let prepared
      try {
        prepared = this.prepareStart(input)
      } catch (error) {
        return this.failure(messageOf(error))
      }
      const { settings, entityUuid, task, fingerprint } = prepared
      const epoch = this.epoch
      this.pending = { operation: "start", requestId, epoch, fingerprint, entityUuid, starting: false }
      try {
        const combined = this.combine(signal)
        const allowed = await this.approve(confirm, {
          operation: "start", requestId, address: settings.config.environment.address,
          entityUuid, task, resetOptions: settings.config.reset.options,
          impact: "将恢复环境基线",
        }, combined)
        if (!allowed) return this.failure("用户未批准本次 GymCraft 启动")
        this.assertCurrent(this.pending, epoch, combined)
        const latest = this.prepareStart({ ...input, entityUuid, task })
        if (latest.fingerprint !== fingerprint) return this.failure("授权期间目标或配置已变化，请重新申请启动")
        this.pending = { ...this.pending, starting: true }
        let game: GameSession | undefined
        try {
          game = await GameSession.start({ ...latest.settings, task,
            onFrame: (frame, callId) => this.hooks?.onFrame?.(frame, callId) }, combined)
          this.assertCurrent(this.pending, epoch, combined)
          this.game = game
          this.last = game.snapshot()
          this.hooks?.onGameChange?.(game)
          this.hooks?.onActiveChange?.(true)
          return this.success("GymCraft 已启动：" + entityUuid + " · " + task)
        } catch (error) {
          if (game && this.game !== game) await game.close()
          throw error
        }
      } catch (error) {
        return this.failure(messageOf(error))
      } finally {
        this.pending = undefined
      }
    })
  }

  /** 绑定当前局次申请停止，批准后禁止新动作、等待 Step 并关闭一次。 */
  private stopWith(input: StopOptions, signal: AbortSignal | undefined,
    confirm?: ConfirmationHandler): Promise<ControllerResult> {
    const requestId = input.requestId ?? "stop-" + nextRequestId++
    return this.once("stop:" + requestId, async () => {
      const game = this.game
      if (this.disposed) return this.failure("GymCraft 会话已销毁")
      if (!game) return this.failure("GymCraft 未连接")
      if (this.pending) return this.failure("已有待确认的启停操作")
      const snapshot = game.snapshot()
      const epoch = this.epoch
      let fingerprint: string
      try {
        fingerprint = this.prepareStart({ entityUuid: snapshot.entityUuid, task: snapshot.task }).fingerprint
      } catch (error) {
        return this.failure(messageOf(error))
      }
      this.pending = { operation: "stop", requestId, epoch, fingerprint,
        entityUuid: snapshot.entityUuid, game, starting: false }
      try {
        const combined = this.combine(signal)
        const allowed = await this.approve(confirm, {
          operation: "stop", requestId, address: snapshot.address, entityUuid: snapshot.entityUuid,
          steps: snapshot.steps, instanceId: snapshot.instanceId,
          impact: "等待在途动作完成后断开，不恢复基线",
        }, combined)
        if (!allowed) return this.failure("用户未批准本次 GymCraft 停止")
        this.assertCurrent(this.pending, epoch, combined)
        if (this.game !== game) return this.failure("授权期间游戏局次已变化，停止请求已作废")
        const latest = this.prepareStart({ entityUuid: snapshot.entityUuid, task: snapshot.task }).fingerprint
        if (latest !== fingerprint) return this.failure("授权期间配置已变化，请重新申请停止")
        this.pending = { ...this.pending, starting: true }
        this.hooks?.onActiveChange?.(false)
        await game.close()
        if (this.game === game) this.game = undefined
        this.last = game.snapshot()
        this.hooks?.onGameChange?.(undefined)
        return this.success("GymCraft 已停止，未恢复环境基线")
      } catch (error) {
        return this.failure(messageOf(error))
      } finally {
        this.pending = undefined
      }
    })
  }

  /** 读取并固定本次启动的目标、任务与配置指纹，缺失 UUID 时给出可纠正提示。 */
  private prepareStart(input: StartOptions) {
    const settings = this.resolve(input.entityUuid)
    if (input.expectedAddress !== undefined && settings.config.environment.address !== input.expectedAddress) {
      throw Error("工作区服务地址已变化，请重新检测并选择环境")
    }
    const entityUuid = settings.config.environment.entityUuid?.trim()
    if (!entityUuid) throw Error("请先调用 gymcraft_list_environments，再通过 entity_uuid 或 environment.entity_uuid 指定目标")
    const task = (input.task?.trim() || settings.llm.task).trim()
    if (!task) throw Error("请提供任务，或在 .gymcraft/llm.toml 中设置 task")
    return { settings, entityUuid, task, fingerprint: stableStringify({ settings, entityUuid, task }) }
  }

  /** 读取当前宿主覆盖并解析项目配置，读取路径不会创建文件。 */
  private resolve(entityUuid?: string) {
    const overrides = typeof this.options.overrides === "function" ? this.options.overrides() : this.options.overrides
    const directory = typeof this.options.directory === "function" ? this.options.directory() : this.options.directory
    return resolveSettings(directory, overrides ?? {}, entityUuid)
  }

  /** 等待一次宿主确认；缺少交互服务、拒绝、取消和超时都映射为未授权。 */
  private async approve(confirm: ConfirmationHandler | undefined, request: ConfirmationRequest,
    signal: AbortSignal): Promise<boolean> {
    if (!confirm) return false
    const outcome = await abortable(() => confirm(request, signal), signal)
    return outcome === true || outcome === "allowed-once"
  }

  /** 核对授权后的会话、局次和取消信号，防止迟到批准操作新一局。 */
  private assertCurrent(pending: PendingOperation | undefined, epoch: number, signal: AbortSignal): void {
    signal.throwIfAborted()
    if (this.disposed || this.pending !== pending && this.pending?.requestId !== pending?.requestId || this.epoch !== epoch) {
      throw Error("GymCraft 授权已随会话变化作废")
    }
  }

  /** 合并调用取消与控制器生命周期，销毁时唤醒待确认请求。 */
  private combine(signal?: AbortSignal): AbortSignal {
    return signal ? AbortSignal.any([signal, this.lifetime.signal]) : this.lifetime.signal
  }

  /** 对管理和重放调用保存同一 Promise，不重复产生副作用。 */
  private once(key: string, run: () => Promise<ControllerResult>): Promise<ControllerResult> {
    const existing = this.operations.get(key)
    if (existing) return existing
    const result = run()
    this.operations.set(key, result)
    return result
  }

  /** 生成成功结果并复制当前状态。 */
  private success(message: string): ControllerResult {
    return { ok: true, message, snapshot: this.status() }
  }

  /** 生成预期失败结果，不抛出需要模型纠正的操作错误。 */
  private failure(message: string): ControllerResult {
    return { ok: false, message, snapshot: this.status() }
  }

  /** 会话销毁或插件卸载共用关闭路径，无需用户再次确认。 */
  dispose(): Promise<void> {
    if (this.disposeTask) return this.disposeTask
    this.disposed = true
    this.epoch++
    this.lifetime.abort(Error("GymCraft 会话已销毁"))
    this.hooks?.onActiveChange?.(false)
    const game = this.game
    this.game = undefined
    this.disposeTask = (async () => {
      if (game) {
        await game.close()
        this.last = game.snapshot()
      }
      this.hooks?.onGameChange?.(undefined)
    })()
    return this.disposeTask
  }
}

/** 等待可取消回调，迟到结果不会在取消后继续执行授权流程。 */
async function abortable<T>(run: () => Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted()
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason ?? Error("操作已取消"))
    signal.addEventListener("abort", abort, { once: true })
    run().then(resolve, reject).finally(() => signal.removeEventListener("abort", abort))
  })
}

/** 对配置快照进行稳定序列化，键顺序变化不会造成误作废。 */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]"
  if (typeof value === "object" && value !== null) {
    return "{" + Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => JSON.stringify(key) + ":" + stableStringify(item)).join(",") + "}"
  }
  return JSON.stringify(value) ?? "undefined"
}

/** 把宿主取消和异常转换为用户可读消息。 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
