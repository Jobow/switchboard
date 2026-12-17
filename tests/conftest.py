import pytest


@pytest.fixture(autouse=True)
def isolate_secrets(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep tests from loading real .env secrets into the process."""
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")
    monkeypatch.setenv("SWITCHBOARD_API_TOKENS", "test-token-alpha,test-token-beta")
