import type { Action, Observation } from "gymcraft"
import type { ObservationRenderer } from "./llm/rendering.js"

/** 一帧真实观测的只读投影，文本只来自 observation，不包含 reward 或 info。 */
export interface GameFrame {
  readonly id: number
  readonly step: number
  readonly tick: string
  readonly action: string
  readonly details: string
  readonly state: string
  readonly initial?: string
}

/** 从实际动作生成短标题，不把游戏聊天或任意参数写入摘要。 */
export function describeBatch(actions: readonly Action[]): string {
  const names = []
  for (const action of actions.slice(0, 2)) {
    names.push("/" + action.kind.$case.replace(/[A-Z]/g, letter => "_" + letter.toLowerCase()))
  }
  return names.join(" → ") + (actions.length > 2 ? " 等 " + actions.length + " 项" : "")
}

/** 提取动作状态和角色数值，供宿主折叠轨迹使用。 */
export function describeState({ header, self }: Observation, step: number): string {
  const parts = []
  if (step > 0 && header.lastActionStatus) {
    parts.push(header.lastActionStatus === "COMPLETED" ? "完成" : header.lastActionStatus === "FAILED" ? "失败" : header.lastActionStatus)
  }
  if (self) {
    if (self.maxHealth > 0) parts.push("生命 " + Math.round(self.health * 10) / 10 + "/" + self.maxHealth)
    parts.push("坐标 " + [Math.floor(self.x), Math.floor(self.y), Math.floor(self.z)].join(", "))
  }
  return parts.join(" · ")
}

/** 将真实 reset 或 step 观测转换为不可变帧快照。 */
export function captureFrame(renderer: ObservationRenderer, observation: Observation, id: number,
  step: number, actions: readonly Action[] = []): GameFrame {
  return {
    id, step, tick: String(observation.header.gameTick), action: describeBatch(actions),
    details: describeState(observation, step), state: renderer.renderState(observation),
    initial: step === 0 ? renderer.renderFull(observation) : undefined,
  }
}
