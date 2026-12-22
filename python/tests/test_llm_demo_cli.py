"""验证 LLM 演示与 MCP 服务的统一命令行入口。"""

from __future__ import annotations

import sys
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from gymcraft_llm.demos import cli


class LLMDemoCliTests(unittest.TestCase):
    """覆盖 gymcraft-llm-demo 的命令选择与参数转发契约。"""

    def test_dispatches_selected_demo_with_remaining_arguments(self) -> None:
        """所选演示收到除演示名称外的全部原始参数。"""
        entrypoint = Mock()
        module = SimpleNamespace(main=entrypoint)
        argv = ["gymcraft-llm-demo", "llm-chat", "agent-uuid", "--task", "hi"]

        with patch.object(sys, "argv", argv), patch.object(
            cli.importlib,
            "import_module",
            return_value=module,
        ) as importer:
            cli.main()
            forwarded_argv = list(sys.argv)

        importer.assert_called_once_with("gymcraft_llm.demos.llm_chat")
        entrypoint.assert_called_once_with()
        self.assertEqual(
            ["gymcraft-llm-demo llm-chat", "agent-uuid", "--task", "hi"],
            forwarded_argv,
        )

    def test_missing_optional_dependencies_report_install_command(self) -> None:
        """缺少模型或 MCP 依赖时引导安装对应包。"""
        error = ModuleNotFoundError(name="openai")
        with patch.object(cli.importlib, "import_module", side_effect=error):
            with patch.object(sys, "argv", ["gymcraft-llm-demo", "llm-chat"]):
                with self.assertRaisesRegex(SystemExit, r"gymcraft-llm"):
                    cli.main()
            with self.assertRaisesRegex(SystemExit, r"gymcraft-llm\[mcp\]"):
                cli.mcp_main()

    def test_mcp_main_dispatches_server_main(self) -> None:
        """mcp_main 加载 mcp_server 模块并调用 main。"""
        entrypoint = Mock()
        module = SimpleNamespace(main=entrypoint)
        with patch.object(cli.importlib, "import_module", return_value=module) as importer:
            cli.mcp_main()
        importer.assert_called_once_with("gymcraft_llm.mcp_server")
        entrypoint.assert_called_once_with()

    def test_unrelated_import_errors_propagate(self) -> None:
        """未知模块错误保留原始 ModuleNotFoundError。"""
        error = ModuleNotFoundError(name="gymcraft_llm.internal")
        with patch.object(cli.importlib, "import_module", side_effect=error):
            with self.assertRaises(ModuleNotFoundError):
                cli.mcp_main()


if __name__ == "__main__":
    unittest.main()
