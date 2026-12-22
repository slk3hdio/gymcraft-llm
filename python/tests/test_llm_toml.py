"""验证 LLM TOML 配置的加载、自动创建、严格校验与对象映射。"""

from __future__ import annotations

import tempfile
import unittest
from contextlib import chdir
from pathlib import Path
from unittest.mock import patch

from gymcraft_llm import CompletionsConfig, LLMEnvConfig, RenderConfig, load_llm_config
from gymcraft_llm.config import DEFAULT_LLM_CONFIG_PATH

LLM_EXAMPLE_PATH = Path(__file__).resolve().parent.parent / "llm.example.toml"


def write_config(content: str) -> str:
    """把 TOML 文本写入临时文件并返回路径（调用方负责清理）。"""
    handle = tempfile.NamedTemporaryFile("w", suffix=".toml", delete=False, encoding="utf-8")
    with handle:
        handle.write(content)
    return handle.name


class LLMConfigTestCase(unittest.TestCase):
    """提供从 TOML 文本加载 LLM 配置的辅助方法。"""

    def load_llm_text(self, content: str) -> LLMEnvConfig:
        """把文本写入临时 TOML 后按 LLM 配置加载，并在测试结束时删除文件。"""
        path = write_config(content)
        self.addCleanup(Path(path).unlink, missing_ok=True)
        return LLMEnvConfig.load(path)


class LLMExampleTemplateTests(LLMConfigTestCase):
    """LLM 示例模板必须与文档声明保持一致。"""

    def test_llm_example_maps_config_classes(self) -> None:
        """LLM 示例的根标量、[render] 与 [completions] 应直接构造配置类。"""
        config = LLMEnvConfig.load(LLM_EXAMPLE_PATH)

        self.assertIn("iron pickaxe", config.task or "")
        self.assertIsInstance(config, LLMEnvConfig)
        self.assertIsInstance(config.render, RenderConfig)
        self.assertEqual(500, config.history_turns)
        self.assertEqual(10.0, config.default_timeout_seconds)
        self.assertEqual(60.0, config.max_timeout_seconds)
        self.assertEqual(2, config.max_invalid_retries)
        self.assertEqual(2, config.render.float_precision)
        self.assertEqual(
            ("last_actions", "gymcraft:chat", "gymcraft:health_log"),
            config.render.feedback_fields,
        )
        self.assertEqual("https://api.deepseek.com", config.completions.base_url)
        self.assertEqual("deepseek-v4-flash", config.completions.model)
        self.assertEqual({"temperature": 0.2, "max_tokens": 4096}, config.completions.params)
        self.assertEqual({"reasoning_effort": "none"}, config.completions.extra_body)
        self.assertEqual(3, config.completions.max_retries)
        self.assertEqual(1.0, config.completions.retry_delay)

    def test_load_helpers_match_classmethods(self) -> None:
        """便捷函数与类方法的加载结果一致。"""
        self.assertEqual(LLMEnvConfig.load(LLM_EXAMPLE_PATH), load_llm_config(LLM_EXAMPLE_PATH))

    def test_empty_files_yield_defaults(self) -> None:
        """空 LLM 配置文件等价于默认配置。"""
        llm = self.load_llm_text("")
        self.assertIsNone(llm.task)
        self.assertEqual(LLMEnvConfig(), llm)
        self.assertEqual(CompletionsConfig(), llm.completions)


class LLMDefaultPathTests(LLMConfigTestCase):
    """覆盖默认路径、缺失自动创建与已有文件保留。"""

    def test_default_path_points_to_working_directory(self) -> None:
        """默认路径指向进程工作目录下的 .gymcraft/llm.toml。"""
        self.assertEqual(Path(".gymcraft/llm.toml"), DEFAULT_LLM_CONFIG_PATH)

    def test_load_without_path_reads_default_file(self) -> None:
        """默认文件存在时加载其内容。"""
        llm_path = Path(write_config('task = "default task"\n[completions]\nmodel = "default-model"\n'))
        self.addCleanup(llm_path.unlink, missing_ok=True)

        with patch("gymcraft_llm.config.DEFAULT_LLM_CONFIG_PATH", llm_path):
            llm = load_llm_config()

        self.assertEqual("default task", llm.task)
        self.assertEqual("default-model", llm.completions.model)

    def test_missing_default_file_is_created_with_valid_template(self) -> None:
        """默认文件不存在时自动创建，生成内容可立即解析为默认配置。"""
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            llm_path = root / ".gymcraft" / "llm.toml"
            (root / "llm.toml").write_text("invalid TOML", encoding="utf-8")
            with chdir(root):
                self.assertFalse(llm_path.exists())
                llm = load_llm_config()

            self.assertTrue(llm_path.is_file())
            self.assertEqual(LLMEnvConfig(), llm)
            self.assertEqual(llm, LLMEnvConfig.load(llm_path))

    def test_missing_explicit_file_creates_parent_directories(self) -> None:
        """显式路径不存在时创建文件及其父目录。"""
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            llm = load_llm_config(root / "other" / "model.toml")
            self.assertEqual(LLMEnvConfig(), llm)
            self.assertFalse((root / "nested").exists())
            self.assertTrue((root / "other" / "model.toml").is_file())

    def test_existing_file_is_not_overwritten(self) -> None:
        """自动创建逻辑不得覆盖用户已经写入的配置。"""
        llm_path = Path(write_config("history_turns = 7\n"))
        self.addCleanup(llm_path.unlink, missing_ok=True)

        llm = load_llm_config(llm_path)

        self.assertEqual(7, llm.history_turns)
        self.assertEqual("history_turns = 7\n", llm_path.read_text(encoding="utf-8"))


class LLMStrictValidationTests(LLMConfigTestCase):
    """未知键、类型错误与非法 TOML 均 fail-fast 并报字段路径。"""

    def test_unknown_root_key_is_rejected(self) -> None:
        """LLM 文件的未知顶层键报错。"""
        with self.assertRaisesRegex(ValueError, "unknown_section"):
            self.load_llm_text("unknown_section = 1\n")

    def test_environment_section_is_rejected(self) -> None:
        """LLM 文件拒绝 environment 分区。"""
        with self.assertRaisesRegex(ValueError, "environment"):
            self.load_llm_text('[environment]\naddress = "example:1"\n')

    def test_unknown_section_key_is_rejected(self) -> None:
        """已知分区内的未知键报错。"""
        with self.assertRaisesRegex(ValueError, "render"):
            self.load_llm_text("[render]\nmax_blocks = 1\n")
        with self.assertRaisesRegex(ValueError, "completions"):
            self.load_llm_text("[completions]\ntimeout = 1\n")

    def test_wrong_value_types_are_rejected(self) -> None:
        """字段类型不符（含把布尔当整数）报错并给出路径。"""
        with self.assertRaisesRegex(ValueError, "history_turns"):
            self.load_llm_text("history_turns = true\n")
        with self.assertRaisesRegex(ValueError, "max_timeout_seconds"):
            self.load_llm_text('max_timeout_seconds = "60"\n')
        with self.assertRaisesRegex(ValueError, "completions.max_retries"):
            self.load_llm_text("[completions]\nmax_retries = true\n")
        with self.assertRaisesRegex(ValueError, "task"):
            self.load_llm_text("task = 3\n")
        with self.assertRaisesRegex(ValueError, "task"):
            self.load_llm_text('task = "   "\n')

    def test_completions_shape_is_validated(self) -> None:
        """completions.params/extra_body 必须是可序列化的表。"""
        with self.assertRaisesRegex(ValueError, "completions.params"):
            self.load_llm_text("[completions]\nparams = 1\n")
        with self.assertRaisesRegex(ValueError, "completions.extra_body"):
            self.load_llm_text("[completions]\nextra_body = 1\n")
        with self.assertRaisesRegex(ValueError, "completions.params.when"):
            self.load_llm_text("[completions.params]\nwhen = 2024-01-01\n")

    def test_completions_values_are_validated(self) -> None:
        """保留键、空模型名与非法重试参数应报错。"""
        with self.assertRaisesRegex(ValueError, "reserved"):
            self.load_llm_text('[completions.params]\nmodel = "x"\n')
        with self.assertRaisesRegex(ValueError, "model"):
            self.load_llm_text('[completions]\nmodel = "  "\n')
        with self.assertRaisesRegex(ValueError, "max_retries"):
            self.load_llm_text("[completions]\nmax_retries = 0\n")
        with self.assertRaisesRegex(ValueError, "retry_delay"):
            self.load_llm_text("[completions]\nretry_delay = -1.0\n")

    def test_invalid_feedback_field_is_rejected_by_render_config(self) -> None:
        """非法反馈字段名由 RenderConfig 校验并报错。"""
        with self.assertRaisesRegex(ValueError, "feedback_fields"):
            self.load_llm_text('[render]\nfeedback_fields = ["gymcraft:not_a_field"]\n')

    def test_malformed_toml_reports_path(self) -> None:
        """LLM 文件的 TOML 语法错误转为带文件路径的 ValueError。"""
        with self.assertRaisesRegex(ValueError, "不是合法 TOML"):
            self.load_llm_text("history_turns = [\n")

    def test_missing_file_raises_file_not_found(self) -> None:
        """直接类方法读取缺失文件时保持 FileNotFoundError。"""
        missing = Path(tempfile.gettempdir()) / "gymcraft-llm-config-does-not-exist.toml"
        with self.assertRaises(FileNotFoundError):
            LLMEnvConfig.load(missing)


class CompletionsConfigTests(LLMConfigTestCase):
    """completions.params 保留任意 create 参数。"""

    def test_request_params_and_extra_body_pass_through(self) -> None:
        """temperature/top_p 与供应商私有字段分别进入 params/extra_body。"""
        config = self.load_llm_text(
            "[completions.params]\n"
            "temperature = 0.7\n"
            "top_p = 0.9\n"
            "[completions.extra_body]\n"
            'reasoning_effort = "none"\n'
        )

        self.assertEqual({"temperature": 0.7, "top_p": 0.9}, config.completions.params)
        self.assertEqual({"reasoning_effort": "none"}, config.completions.extra_body)

    def test_nested_extra_body_is_preserved(self) -> None:
        """extra_body 允许嵌套表。"""
        config = self.load_llm_text('[completions.extra_body.thinking]\ntype = "disabled"\n')

        self.assertEqual({"thinking": {"type": "disabled"}}, config.completions.extra_body)


if __name__ == "__main__":
    unittest.main()
