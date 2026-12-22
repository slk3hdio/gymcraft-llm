# GymCraft LLM 宿主交付验收记录

## 版本矩阵

| 组件 | 版本 |
| --- | --- |
| GymCraft TS SDK | 1.3.3，提交 `9fe0e9feebd156aa1b653d63e01232fe040bbe91` |
| GymCraft 协议 | v2 / TYPED_COMPONENTS |
| gymcraft-llm | 0.1.0 |
| gymcraft-dsh | 0.1.12，DSH 0.3.0-rc.4 |
| gymcraft-pi | 0.1.0，Pi 1.10.0 |
| gymcraft-opencode | 0.1.0，OpenCode 插件与 CLI 2.6.6 |
| 自动化运行环境 | Node.js 22.19.0、Java 25.0.3、Windows |

DSH 制品声明的 Node.js 要求仍为 `^24.22.3 || >=26.13.1`；测试环境通过 npm engine 警告执行现有 DSH Agent Loop 测试套件。

## 自动化回归

| 验收 | 结果 |
| --- | --- |
| `gymcraft-llm: npm test` | 10 项通过；21 类动作 protobuf 逐字节一致，三种观测逐字符一致，独立消费项目类型检查通过 |
| `gymcraft-dsh: npm test` | 20 项通过；100 步循环、多调用轨迹、设置、工作区、面板和恢复通过 |
| `gymcraft-pi: npm test` | 3 项通过 |
| `gymcraft-opencode: npm test` | 3 项通过 |
| `gymcraft-pi: npm run test:host` | Pi 1.10.0 真实 RPC 循环通过；2 次授权、1 次 Reset、1 次 Step、1 次 CloseSession |
| `gymcraft-opencode: npm run test:host` | OpenCode 2.6.6 真实服务循环通过；2 次表单授权、1 次 Reset、1 次 Step、1 次 CloseSession |
| `gymcraft-llm: npm run test:package` | 四个最终 TGZ 分别在空目录安装并执行解析、渲染或插件注册，均通过 |
| `sha256sum -c artifacts.sha256` | 四个制品校验值全部匹配 |
| Minecraft 真实服务器 | 创建 `gymcraft:general`，公共 `GameSession` 完成 Reset、`/jump` 和 CloseSession；步数 1、动作 COMPLETED，随后清理环境并正常停服 |

真实宿主测试使用脚本模型和本地模拟 gRPC 环境记录实际模型请求、工具可见性、反馈、临时观测及游戏调用。Minecraft 冒烟使用专用测试世界与 RCON 布景，不使用模拟 Step。

## 安全与生命周期断言

- 启动和停止分别授权；批准前 Connect/Reset 为零，拒绝后不 CloseSession、不撤下原动作工具。
- DSH 的 GymCraft 审批仅由当前会话面板按钮完成，自动允许应答器不能放行。
- OpenCode 使用服务端生成的 formID，插件不代答；子代理、后台任务和非所属 Agent 被拒绝。
- 相同调用 ID 重放不重复执行；相同 DSL 的不同调用允许合法重复；终局后的排队动作不发送。
- 首帧读取不消费，只有有效助手步骤确认；最终请求不注入旧状态，工具历史不含 reward、info、terminated、truncated 或调试字段。
- 停止等待在途 Step，只 CloseSession，不额外 Reset；删除会话和插件卸载共用释放路径。

## 制品

- `gymcraft-llm/gymcraft-llm-0.1.0.tgz`
- `gymcraft-dsh/gymcraft-dsh-0.1.12.tgz`
- `gymcraft-pi/gymcraft-pi-0.1.0.tgz`
- `gymcraft-opencode/gymcraft-opencode-0.1.0.tgz`

最终 SHA-256 位于 `artifacts.sha256`。各宿主安装与开发命令见对应 README。
