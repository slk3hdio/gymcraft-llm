# gymcraft-llm

GymCraft LLM 交互包的多语言 Monorepo。TypeScript 与 Python 两个实现共享协议语义（协议 v2）与 J2 模板格式，各自独立打包、独立版本、独立发布。基础 SDK 不在本仓库，分别来自主仓库 [gymcraft](https://github.com/slk3hdio/gymcraft) 的 `src/main/typescript`（npm 包名 `gymcraft`）与 `src/main/python`（PyPI 包名 `gymcraft`）。

## 目录结构

```text
packages/
  typescript/     # npm 包 gymcraft-llm（宿主无关 TS LLM 交互、会话控制器、DSL、渲染）
python/           # PyPI 包 gymcraft-llm（导入名 gymcraft_llm，LLM wrapper、DSL、渲染、MCP）
.github/workflows/
  typescript.yml  # TS 检查与打包；ts-v* tag 发布 GitHub Release（附 .tgz）
  python.yml      # Python mypy/测试/构建；py-v* tag 发布 PyPI 与 GitHub Release
```

仓库根目录不是 npm 包；请在对应子目录执行包管理命令。

## TypeScript 包（`packages/typescript/`）

- 包名：`gymcraft-llm`；运行要求 Node.js `>=22`。
- 本地依赖 `file:../../../withme/src/main/typescript` 的 GymCraft TS SDK（相邻 `withme` 仓库），构建时 esbuild 把 SDK 代码与类型打入 `dist/`；运行时依赖为 `@grpc/grpc-js`、`@bufbuild/protobuf`、`nunjucks` 和 `smol-toml`。
- 锁定 SDK 提交记录在 `packages/typescript/SDK_COMMIT`，协议版本记录在 `packages/typescript/PROTOCOL_VERSION`。

```sh
# 先在相邻 withme 仓库构建基础 SDK：cd withme/src/main/typescript && npm ci && npm run build
cd packages/typescript
npm install
npm test
npm pack
```

详细用法见 [packages/typescript/README.md](packages/typescript/README.md)。下游宿主插件（`gymcraft-dsh`、`gymcraft-pi`、`gymcraft-opencode`）在开发期通过 `file:../gymcraft-llm/packages/typescript` 引用本包。

## Python 包（`python/`）

- PyPI 分发名：`gymcraft-llm`；导入包名：`gymcraft_llm`；Python 版本要求 `>=3.11`。
- 正式依赖基础 SDK `gymcraft>=1.3.3,<2`（提供同步/异步客户端、协议类型与 pb2 桩）以及 `jinja2`、`openai`、`python-dotenv`。MCP 服务通过 extra 启用：`pip install "gymcraft-llm[mcp]"`。
- 开发环境经 `[tool.uv.sources]` 链接相邻 `../../withme/src/main/python` 的可编辑基础 SDK；`uv build` 生成的 wheel 元数据只包含版本约束，不含本地路径。

```powershell
# 相邻 withme 仓库已生成基础 SDK pb2 桩（仓库已跟踪桩文件，亦可 ./gradlew generatePythonStubs）
cd python
uv sync
uv run mypy src debug tests
uv run python -m unittest discover -s tests -v
uv build
```

安装后命令入口：

- `gymcraft-llm-demo <llm-chat|iron-mining|iron-golem-warden>`：三个内置 LLM 演示；
- `gymcraft-mcp`：环境交互 MCP 服务器（需 `[mcp]` extra）。

详细用法见 [python/README.md](python/README.md)；端到端调试脚本在 `python/debug/`。

## 独立版本与发布约定

- 两个子包版本各自维护，均从 `0.1.0` 起步，不跟随 Minecraft 或主模组版本号。两包之间的兼容以协议 v2 和基础 SDK 版本范围约束，不要求同版本号同步发布。
- TypeScript 发布 tag：`ts-v<版本>`（如 `ts-v0.1.1`）。[TypeScript 工作流](.github/workflows/typescript.yml) 在 push 到 `master`、PR 与 tag 时构建相邻 SDK 并测试打包；tag 运行时校验版本一致后，经 npm OIDC Trusted Publishing 发布到 npm 项目 `gymcraft-llm`，并在 GitHub Release 附带 `gymcraft-llm-<版本>.tgz`。仓库配置 `NPM_TOKEN` secret 时优先使用该 token（仅用于首次引导发布）。npm 上的 Trusted Publisher 必须勾选 **Allow npm publish**（默认只有 `npm stage publish` 权限，否则发布会报 403）。
- Python 发布 tag：`py-v<版本>`（如 `py-v0.1.1`）。[Python 工作流](.github/workflows/python.yml) 在 push 到 `master`、PR 与 tag 时执行 mypy、单元测试、pytest 与构建；tag 运行时校验版本一致后，经 GitHub OIDC Trusted Publishing 发布到 PyPI 项目 `gymcraft-llm`，并把 wheel/sdist 附到同名 GitHub Release。仓库配置 `PYPI_API_TOKEN` secret 时优先使用该 token。
- 首次发布 TypeScript 包前需在 npmjs.com 为 `gymcraft-llm` 配置 Trusted Publisher（仓库 `slk3hdio/gymcraft-llm`、workflow `typescript.yml`、无 environment）；首次发布 Python 包前需在 PyPI 为 `gymcraft-llm` 配置 Trusted Publisher（仓库 `slk3hdio/gymcraft-llm`、workflow `python.yml`、environment `pypi`），并在 GitHub 仓库创建 `pypi` environment。两者当前均已配置完成。

历史真机/跨包验收记录见 [VALIDATION.md](VALIDATION.md)。
