"""统一分发 GymCraft LLM 内置演示与 MCP 服务入口。"""

from __future__ import annotations

import argparse
import importlib
import sys
from types import ModuleType

DEMO_MODULES = {
    "llm-chat": "gymcraft_llm.demos.llm_chat",
    "iron-mining": "gymcraft_llm.demos.iron_mining",
    "iron-golem-warden": "gymcraft_llm.demos.iron_golem_warden",
}


# 延迟加载命令模块，让依赖缺失时给出明确的包安装提示。
def _load_module(name: str, extra: str | None = None) -> ModuleType:
    """加载名称为 name 的入口模块，并按可选 extra 提示安装命令。"""
    try:
        return importlib.import_module(name)
    except ModuleNotFoundError as exc:
        if exc.name not in {"jinja2", "openai", "dotenv", "mcp"}:
            raise
        package = "gymcraft-llm" if extra is None else f"gymcraft-llm[{extra}]"
        raise SystemExit(f'缺少依赖 {exc.name}，请执行 pip install "{package}"') from exc


# MCP 命令单独引导安装 mcp extra。
def mcp_main() -> None:
    """按需加载并运行环境交互 MCP 服务器。"""
    _load_module("gymcraft_llm.mcp_server", "mcp").main()


# 统一分发 LLM 演示命令，保留剩余命令行参数。
def main() -> None:
    """解析演示名称，并将剩余参数转交给对应演示入口。"""
    parser = argparse.ArgumentParser(
        prog="gymcraft-llm-demo",
        description="运行 GymCraft LLM 内置演示",
    )
    parser.add_argument(
        "demo",
        choices=DEMO_MODULES,
        help="演示名称；使用 'gymcraft-llm-demo <名称> --help' 查看具体参数",
    )
    args = parser.parse_args(sys.argv[1:2])
    module = _load_module(DEMO_MODULES[args.demo])
    sys.argv = [f"gymcraft-llm-demo {args.demo}", *sys.argv[2:]]
    module.main()


if __name__ == "__main__":
    main()
