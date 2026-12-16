import pytest


@pytest.fixture(autouse=True)
def isolate_cloud_api_key(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep tests from loading a real .env cloud key into the process."""
    monkeypatch.setenv("HYBRID_CLOUD_API_KEY", "")
