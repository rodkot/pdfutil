import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

FIXTURES = Path(__file__).parents[2] / "tests" / "fixtures"


@pytest.fixture(autouse=True)
def scratch(tmp_path, monkeypatch):
    root = tmp_path / "scratch"
    monkeypatch.setenv("PDFUTIL_SCRATCH_DIR", str(root))
    from pdfutil.config import settings

    settings.cache_clear()
    yield root
    settings.cache_clear()


@pytest.fixture
def client():
    from pdfutil.api import app

    with TestClient(app) as c:
        yield c


def fixture_file(name: str) -> tuple[str, bytes]:
    return name, (FIXTURES / name).read_bytes()


@pytest.fixture
def call(client):
    """Отправляет файлы инструменту методом POST. В files передаются имена тестовых файлов или пары из
    имени и байтов.
    """

    def _call(tool: str, files: list, params: dict | None = None):
        parts = [("files", f if isinstance(f, tuple) else fixture_file(f)) for f in files]
        return client.post(f"/api/tools/{tool}", files=parts, data={"params": json.dumps(params or {})})

    return _call


@pytest.fixture
def run(call):
    """Аналог call с проверкой успеха и возвратом тела ответа."""

    def _run(tool: str, files: list, params: dict | None = None) -> bytes:
        r = call(tool, files, params)
        assert r.status_code == 200, r.text
        return r.content

    return _run
