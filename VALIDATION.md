# GymCraft LLM 宿主交付验收记录

## 版本矩阵

| 组件 | 版本 |
| --- | --- |
| GymCraft TS SDK | 1.3.3，提交 `9fe0e9feebd156aa1b653d63e01232fe040bbe91` |
| GymCraft Python 基础 SDK | 1.3.3（`gymcraft>=1.3.3,<2`） |
| GymCraft 协议 | v2 / TYPED_COMPONENTS |
| gymcraft-llm（TypeScript，`packages/typescript`） | 0.1.0 |
| gymcraft-llm（Python / `gymcraft_llm`，`python`） | 0.1.0 |
| gymcraft-dsh | 0.1.12，DSH 0.3.0-rc.4 |
| gymcraft-pi | 0.1.0，Pi 1.10.0 |
| gymcraft-opencode | 0.1.0，OpenCode 插件与 CLI 2.6.6 |
| 自动化运行环境 | Node.js 22.19.0、Python 3.11.15、Java 25.0.3、Windows |

DSH 制品声明的 Node.js 要求仍为 `^24.22.3 || >=26.13.1`；测试环境通过 npm engine 警告执行现有 DSH Agent Loop 测试套件。Python `gymcraft_llm` 已迁移为独立包 `gymcraft-llm`，不再通过基础包 `gymcraft` 的 extras 分发。

## 自动化回归

| 验收 | 结果 |
| --- | --- |
| `packages/typescript: npm test` | 11 项通过；21 类动作 protobuf 一致，观测渲染一致，独立消费项目类型检查通过 |
| `python: uv run mypy src debug tests` | 82 个源文件通过严格类型检查 |
| `python: unittest` / `pytest` | 95 项测试全部通过（含 `unittest` 与 `pytest` 双跑） |
| 主仓库基础 Python SDK（`mypy src tests`、unittest、pytest） | mypy 通过；43 项 unittest / 45 项 pytest 全部通过；`gymcraft-demo parkour --help` 正常 |
| 主仓库基础 Python wheel 检查 | 不含 `gymcraft/llm/`，无 `llm`/`mcp` extras，入口点仅 `gymcraft-demo` |
| `python` wheel/sdist 干净 venv 安装 | 安装 `gymcraft` 基础 wheel 与 `gymcraft-llm[mcp]` wheel；确认无 `gymcraft.llm` 模块，`gymcraft_llm` 解析/编码 `/jump` 成功，PackageLoader 可读取全部 `.j2` 模板，`gymcraft-llm-demo`/`gymcraft-mcp` 入口可运行 |
| `gymcraft-dsh: npm test` | 21 项通过（`file:../gymcraft-llm/packages/typescript` 新路径） |
| `gymcraft-pi: npm test` | 3 项通过 |
| `gymcraft-opencode: npm test` | 3 项通过 |
| `gymcraft-pi: npm run test:host` | Pi 1.10.0 真实 RPC 循环通过；2 次授权、1 次 Reset、1 次 Step、1 次 CloseSession |
| `gymcraft-opencode: npm run test:host` | OpenCode 2.6.6 真实服务循环通过；2 次表单授权、1 次 Reset、1 次 Step、1 次 CloseSession |
| `packages/typescript: npm run test:package` | 四个最终 TGZ 分别在空目录安装并执行解析、渲染或插件注册，均通过 |
| `sha256sum -c artifacts.sha256` | 四个 npm TGZ 与 Python wheel/sdist 校验值全部匹配（从仓库根目录执行） |
| Minecraft 真实服务器（Python `gymcraft_llm`） | 无头服务器中 `LLMGymCraftEnv` 完成 Reset 与 `/jump` Step：`turn_index=1`、`header.last_action_status == COMPLETED`；CloseSession、移除环境、清理实体与强加载并正常停服（退出码 0） |
| Minecraft 真实服务器（TS `GameSession`） | 此前在同一服务器版本中完成 Reset、`/jump` 和 CloseSession（动作 COMPLETED，步数 1），已清理并正常停服 |

真实宿主测试使用脚本模型和本地模拟 gRPC 环境记录实际模型请求、工具可见性、反馈、临时观测及游戏调用。Minecraft 冒烟使用专用测试世界与 RCON 布景，不使用模拟 Step。

## 安全与生命周期断言（TS 宿主侧）

- 启动和停止分别授权；批准前 Connect/Reset 为零，拒绝后不 CloseSession、不撤下原动作工具。
- DSH 的 GymCraft 审批仅由当前会话面板按钮完成，自动允许应答器不能放行。
- OpenCode 使用服务端生成的 formID，插件不代答；子代理、后台任务和非所属 Agent 被拒绝。
- 首帧读取不消费，只有有效助手步骤确认；最终请求不注入旧状态，工具历史不含 reward、info、terminated、truncated 或调试字段。
- 停止等待在途 Step，只 CloseSession，不额外 Reset；删除会话和插件卸载共用释放路径。

## 制品

- `packages/typescript/gymcraft-llm-0.1.0.tgz`
- `python/dist/gymcraft_llm-0.1.0-py3-none-any.whl`
- `python/dist/gymcraft_llm-0.1.0.tar.gz`
- `../gymcraft-dsh/gymcraft-dsh-0.1.12.tgz`
- `../gymcraft-pi/gymcraft-pi-0.1.0.tgz`
- `../gymcraft-opencode/gymcraft-opencode-0.1.0.tgz`

最终 SHA-256 位于 `artifacts.sha256`（路径相对仓库根目录；部分制品文件位于 gitignore 的 `dist/` 或被忽略的 `*.tgz` 中，仅作本地/发布产物记录）。各子包安装与开发命令见各自 README。首次向 PyPI 发布 `gymcraft-llm` 前需在 PyPI 配置 Trusted Publisher（workflow `python.yml`、environment `pypi`）并创建 GitHub `pypi` environment。
