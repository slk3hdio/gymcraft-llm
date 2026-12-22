# gymcraft-llm

GymCraft 的宿主无关 TypeScript 交互包，提供 21 类动作 DSL 解析、空间校验、三种观测渲染、项目配置合并、gRPC 会话和一次性启停授权状态机。主入口面向 Node.js 22 及以上版本。

## 构建

开发构建从 npm 安装 GymCraft TS SDK `gymcraft`（`^1.4.0`）。SDK 提交记录在 `SDK_COMMIT`，协议版本记录在 `PROTOCOL_VERSION`。

```sh
npm install
npm test
npm pack
```

构建产物将 SDK 运行代码打入 `dist/index.js`，同时内联所需 SDK 类型。`@grpc/grpc-js`、`@bufbuild/protobuf`、`nunjucks` 和 `smol-toml` 仍是运行依赖。J2 模板在构建时生成字符串映射，运行时不读取模板目录。

## 配置

会话工作目录下只读取以下文件，查询和列举不会创建配置：

```text
.gymcraft/environment.toml
.gymcraft/llm.toml
```

项目显式字段优先于宿主覆盖，宿主未提供时使用 `createDefaultOverrides()` 中的共同默认值。`loadLLMConfig` 单独使用时仍保留原有非法动作重试回退值 2。

## 宿主集成

每个宿主会话创建独立的 `SessionController`。模型启停与手动启停共用控制器；宿主通过 `confirm` 展示 `ConfirmationRequest`，只有 `true` 或 `allowed-once` 会执行。面板上的明确操作按钮可以调用 `startFromPanel` 或 `stopFromPanel`。

`GameSession.execute` 只把 feedback 交给持久工具结果。`currentFrame()` 提供本次请求所需的最新临时状态，`acknowledge(frameId)` 只在对应帧参与有效助手应答后调用。`close()` 不执行 Reset。

浏览器设置页只应引入 `gymcraft-llm/options`，该入口不引用文件系统、gRPC 或 Nunjucks。
