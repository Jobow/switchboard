from hybridllm.clients.openai_compat import chat_completions_url


def test_openai_v1_base_appends_chat_completions() -> None:
    assert (
        chat_completions_url("https://api.openai.com/v1")
        == "https://api.openai.com/v1/chat/completions"
    )
    assert (
        chat_completions_url("https://api.openai.com/v1/")
        == "https://api.openai.com/v1/chat/completions"
    )


def test_unsloth_host_inserts_v1_chat_completions() -> None:
    assert (
        chat_completions_url("http://127.0.0.1:8008")
        == "http://127.0.0.1:8008/v1/chat/completions"
    )


def test_gemini_openai_compat_base_does_not_insert_extra_v1() -> None:
    expected = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
    assert (
        chat_completions_url("https://generativelanguage.googleapis.com/v1beta/openai/")
        == expected
    )
    assert (
        chat_completions_url("https://generativelanguage.googleapis.com/v1beta/openai")
        == expected
    )
