# GymCraft Python LLM 工具包

PyPI 分发名为 `gymcraft-llm`，导入名为 `gymcraft_llm`。本包依赖基础 Python SDK [`gymcraft`](https://github.com/slk3hdio/gymcraft)（`>=1.3.3,<2`），提供组件声明式的动作 DSL、Jinja2 观测渲染、LLM 环境 wrapper、Chat Completions 封装、内置 LLM 演示和 MCP 服务。它与同仓库 `packages/typescript/` 的 TypeScript `gymcraft-llm` 包独立打包、独立版本、独立发布。

## 安装

| 命令 | 功能 |
|---|---|
| `pip install "gymcraft-llm"` | LLM 环境 wrapper、动作 DSL、模板渲染、Chat Completions 和三个 LLM 演示（自动安装 `gymcraft` 基础 SDK） |
| `pip install "gymcraft-llm[mcp]"` | 增加 `gymcraft-mcp` 环境交互服务 |

源码开发（在 `gymcraft-llm` 仓库根目录下）：

```powershell
cd python
uv sync
```

开发默认通过 `[tool.uv.sources]` 使用相邻 `withme` 仓库（`../../withme/src/main/python`）中的可编辑 `gymcraft` 基础 SDK；若本地没有相邻源码仓库，可执行 `uv sync --no-sources` 改用 PyPI 正式版 `gymcraft`。直接 `uv build` 打出的 wheel 只声明 `gymcraft>=1.3.3,<2`，不含本地路径。

## LLM Agent 工具包

`gymcraft_llm` 按组件声明式组织：

- `components/actions/`：动作组件声明（DSL 命令、用法文案、解析器），由 `ACTION_REGISTRY` 自动收集；`ActionParser` / `encode_action_batch` 解析模型回复中的命令 DSL 并编码为 `ActionBatch`；
- `components/observations/`：9 个观测组件声明 + header 派生的 `last_actions` 虚拟组件，由 `OBSERVATION_REGISTRY` 自动收集；每个组件的文本格式由 `templates/` 下对应的 Jinja2 模板决定；
- `ConversationHistory` / `ContextAssembler`：组装通用 Chat Completions 消息；
- `LLMGymCraftEnv`：串联上述组件与底层 `GymCraftEnv`，所有组件都可替换或单独使用。

内置 system prompt、命令说明和动作纠错反馈均使用英文。观测只渲染决策所需的原生字段；渲染不做条数裁剪（后端返回多少渲染多少），条目数量统一由 reset options 的 `components` 键控制。输入模型的内容严格来自观测——reward/terminated/truncated/info 只出现在 `step` 返回值中，不进入任何消息；task 描述并入 system 消息。

`ConversationHistory` 按 `history_turns` 分批保留完整历史；当前批次满载后，下一轮会折叠整批历史并作为新批次的第一轮重新积累，不再逐轮滚动淘汰最旧上下文。

最小 wrapper 示例：

````python
from gymcraft import GymCraftEnv
from gymcraft_llm import LLMGymCraftEnv

base_env = GymCraftEnv("entity-uuid-here")
env = LLMGymCraftEnv(base_env, task="走到最近的箱子旁并打开它。")
context, info = env.reset(options={"disable_vanilla_ai": True})

# context["messages"] 可直接交给任意 Chat Completions 兼容 API。
model_text = """我先靠近箱子。

```gymcraft-action
/timeout 10
/move_to 12 64 -3 1
```
"""
context, reward, terminated, truncated, info = env.step(model_text)
env.close()
````

完整异步 LLM 闭环使用 `AsyncOpenAI`、`AsyncLLMGymCraftEnv` 和 `async_chat_completion_text`：

```python
import asyncio

from openai import AsyncOpenAI
from gymcraft import AsyncGymCraftEnv
from gymcraft_llm import AsyncLLMGymCraftEnv, async_chat_completion_text


async def main() -> None:
    base_env = await AsyncGymCraftEnv.connect("entity-uuid-here")
    async with AsyncOpenAI(api_key="your-api-key") as client:
        async with AsyncLLMGymCraftEnv(base_env, task="走到最近的箱子旁并打开它。") as env:
            context, info = await env.reset(options={"disable_vanilla_ai": True})
            while True:
                model_text = await async_chat_completion_text(
                    client,
                    "your-model-id",
                    context["messages"],
                )
                context, reward, terminated, truncated, info = await env.step(model_text)
                if terminated or truncated:
                    break


asyncio.run(main())
```

动作块位于回复末尾，每个非空行是一条 Minecraft 风格命令。一个动作块可以包含多个动作，服务端严格按文本行顺序串行执行，并允许重复同一组件。调用 `ActionParser.command_reference()` 可以取得当前环境支持的完整命令表。

格式错误不会推进游戏状态。wrapper 会把错误和模型原文加入上下文，默认允许两次原地纠正，连续第三次非法输出会截断当前 rollout。服务端返回的 reward、terminated 和 truncated 不会被 Python 任务逻辑改写。

## 配置文件（TOML）

`gymcraft.load_environment_config()` 读取 `.gymcraft/environment.toml`（连接与 reset 参数，来自基础 SDK）；`gymcraft_llm.load_llm_config()` 读取 `.gymcraft/llm.toml`（任务、历史、渲染和模型参数）。每个函数只为自己读取的文件创建缺失模板。LLM 示例见 [llm.example.toml](llm.example.toml)。

`llm.toml` 示例：

```toml
task = """Gather enough resources to craft an iron pickaxe. Keep yourself alive."""
history_turns = 500
default_timeout_seconds = 10.0
max_timeout_seconds = 60.0
max_invalid_retries = 2

[render]                        # → RenderConfig
float_precision = 2
feedback_fields = ["last_actions", "gymcraft:chat", "gymcraft:health_log"]

[completions]                   # → CompletionsConfig
base_url = "https://api.deepseek.com"
# api_key = "sk-..."            # 建议改用 --api-key 或 LLM_API_KEY
model = "deepseek-v4-flash"
max_retries = 3
retry_delay = 1.0

[completions.params]            # 直接透传给 chat.completions.create
temperature = 0.2
max_tokens = 4096

[completions.extra_body]        # 供应商私有字段，经 SDK extra_body 透传
reasoning_effort = "none"
```

分别加载并连接：

```python
from gymcraft import GymCraftEnv, load_environment_config
from gymcraft_llm import LLMGymCraftEnv, load_llm_config

env_config = load_environment_config()
llm_config = load_llm_config()
base_env = GymCraftEnv(env_config)
try:
    env = LLMGymCraftEnv(base_env, llm_config)
    context, info = env.reset(seed=env_config.reset.seed, options=env_config.reset_options())
finally:
    base_env.close()
```

- 同步与异步 wrapper 的 `task=` 参数优先于 `LLMEnvConfig.task`。调用 `reset(task=...)` 可更新任务。
- `components` 的组件 ID 可省略 `gymcraft:` 前缀；带冒号的键在 TOML 中写成 `[reset.options.components."gymcraft:move_to"]`。
- `llm.toml` 的顶层标量与 `[render]` / `[completions]` 直接映射 `LLMEnvConfig` / `RenderConfig` / `CompletionsConfig`；未知键、类型错误、非法字段名在加载期抛 `ValueError`。
- `completions.params` 可写任意 `chat.completions.create` 参数（`model`/`messages`/`stream`/`extra_body` 由框架管理，不可出现在这里）；`completions.extra_body` 用于 `reasoning_effort` 等供应商私有字段。
- `reset.options` 与 `completions.params`/`extra_body` 中的值必须可被 protobuf Struct 表示。

## Chat Completions 闭环 Demo

从 PyPI 安装后通过 `gymcraft-llm-demo` 运行（也可使用各 demo 模块的 `python -m` 入口）：

```powershell
pip install "gymcraft-llm"

$env:LLM_BASE_URL = "https://api.openai.com/v1"
$env:LLM_API_KEY = "your-api-key"
$env:LLM_MODEL = "your-model-id"

gymcraft-llm-demo llm-chat `
  <entity_uuid> `
  --task "找到最近的箱子并查看其中的物品"
```

也可以把地址与 reset 参数写入 `.gymcraft/environment.toml`，把任务、LLM wrapper 与 Chat Completions 参数写入 `.gymcraft/llm.toml` 后直接运行：

```powershell
gymcraft-llm-demo llm-chat

# 或指定其他配置文件
gymcraft-llm-demo llm-chat --environment-config path/to/environment.toml --llm-config path/to/llm.toml
```

连接 `gymcraft:iron_mining` 环境可运行完整生存工具链 demo：

```powershell
gymcraft-llm-demo iron-mining `
  <entity_uuid> `
  --environment-config .gymcraft/environment.toml `
  --llm-config .gymcraft/llm.toml `
  --trace traces/iron-mining.jsonl
```

`iron-golem-warden` demo 用法相同。demo 不再在客户端按步数截断，episode 由环境返回的 `terminated`/`truncated` 决定，服务端步数上限由 `reset.options.max_steps` 控制。

## MCP 与人工终端

```powershell
pip install "gymcraft-llm[mcp]"
gymcraft-mcp
```

`debug/` 目录包含 RCON 布景端到端脚本与人工终端（详见 [debug/README.md](debug/README.md)）：

```powershell
uv run python debug/llm_terminal.py <entity_uuid> --task "测试菜单和移动动作"
uv run python debug/interesting_blocks_debug.py <entity_uuid> --add minecraft:diamond_ore
```

终端中可直接输入一条或多条 `/command`，空行提交；`:obs` 查看最新观测、`:context` 查看实际消息历史、`:quit` 退出。

## 从 `gymcraft.llm` 迁移

- 导入从 `from gymcraft.llm import ...` 改为 `from gymcraft_llm import ...`，公开导出符号不变。
- 安装依赖从 `gymcraft[llm]` / `gymcraft[mcp]` 改为 `gymcraft-llm` / `gymcraft-llm[mcp]`；`jinja2`、`openai`、`python-dotenv` 已是 `gymcraft-llm` 正式依赖。
- `gymcraft-demo <llm-demo>` 改为 `gymcraft-llm-demo <llm-demo>`；`gymcraft-mcp` 命令保持不变。
- `.gymcraft/llm.toml` 格式与自动创建行为保持不变。

## 检查与打包

```powershell
uv run mypy src debug tests
uv run python -m unittest discover -s tests -v
uv run pytest tests -q
uv build
```
