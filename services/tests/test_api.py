import io
import zipfile

import pytest


def test_health_and_tool_catalogue(client):
    assert client.get("/api/health").json() == {"ok": True}
    tools = {t["id"]: t for t in client.get("/api/tools").json()}
    assert {"compress", "ocr", "protect", "toWord", "fromOffice"} <= tools.keys()
    # Публикуем параметры как JSON Schema для построения формы в интерфейсе.
    assert tools["compress"]["params"]["properties"]["level"]["enum"] == ["low", "medium", "high"]


def test_there_is_no_file_storage_api(client):
    assert client.post("/api/files", files={"file": ("a.pdf", b"%PDF-1.4")}).status_code in (404, 405)
    assert client.get("/api/files/" + "0" * 32).status_code == 404
    assert client.get("/api/jobs/" + "0" * 32).status_code == 404


def test_result_is_returned_in_the_response(call):
    r = call("linearize", ["sample.pdf"])
    assert r.status_code == 200
    assert r.headers["content-type"] == "application/pdf"
    assert r.headers["cache-control"] == "no-store"
    assert "sample-web.pdf" in r.headers["content-disposition"]
    assert r.content.startswith(b"%PDF-")


def test_unicode_filename_in_content_disposition(call):
    r = call("linearize", [("Договор №5.pdf", open_fixture("sample.pdf"))])
    assert "filename*=UTF-8''%D0%94%D0%BE%D0%B3%D0%BE%D0%B2%D0%BE%D1%80" in r.headers["content-disposition"]


def open_fixture(name: str) -> bytes:
    from .conftest import FIXTURES

    return (FIXTURES / name).read_bytes()


@pytest.mark.parametrize("tool", ["linearize", "unlock", "compress"])
def test_nothing_is_left_on_the_server(call, scratch, tool):
    """Проверяем конфиденциальность — после ответа временный каталог снова пуст."""
    r = call(tool, ["sample.pdf"])
    assert r.status_code == 200
    assert list(scratch.iterdir()) == []


def test_nothing_is_left_after_a_failure(call, scratch):
    assert call("compress", [("x.txt", b"not a pdf")]).status_code == 415
    assert call("unlock", ["sample.pdf"], {"password": 5}).status_code == 422
    assert list(scratch.iterdir()) == []


def test_upload_size_limit(call, monkeypatch, scratch):
    monkeypatch.setenv("PDFUTIL_MAX_UPLOAD_MB", "1")
    from pdfutil.config import settings

    settings.cache_clear()
    r = call("linearize", [("big.pdf", b"%PDF-" + b"0" * (2 << 20))])
    assert r.status_code == 413
    assert list(scratch.iterdir()) == []


def test_request_validation(call, client):
    assert call("nope", ["sample.pdf"]).status_code == 404
    assert call("compress", ["sample.pdf", "sample.pdf"]).status_code == 422  # Инструмент для одного файла
    assert call("compress", [("x.txt", b"hello")]).status_code == 415
    assert call("compress", ["sample.pdf"], {"level": "extreme"}).status_code == 422
    bad_json = client.post(
        "/api/tools/compress", files=[("files", ("a.pdf", b"%PDF-"))], data={"params": "{"}
    )
    assert bad_json.status_code == 422


def test_tool_error_is_user_facing(call, run):
    locked = run("protect", ["sample.pdf"], {"user_password": "secret"})
    r = call("unlock", [("locked.pdf", locked)], {"password": "wrong"})
    assert r.status_code == 422
    assert r.json()["detail"] == "Wrong password"


def test_several_results_come_as_a_bundle(call):
    r = call("fromImages", [("a.png", _png()), ("b.png", _png())])
    assert "x-pdfutil-bundle" not in r.headers  # Один объединённый PDF
    from .test_tools import _has_writer

    if not _has_writer():
        pytest.skip("LibreOffice Writer is not installed")
    import pymupdf

    r = call("fromOffice", [("a.txt", b"one"), ("b.txt", b"two"), ("A.txt", b"three")])
    assert r.status_code == 200
    assert r.headers["x-pdfutil-bundle"] == "1"
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        assert z.namelist() == ["a.pdf", "b.pdf", "A (2).pdf"]
        for name, text in zip(z.namelist(), ["one", "two", "three"], strict=True):
            with pymupdf.open(stream=z.read(name), filetype="pdf") as pdf:
                assert pdf[0].get_text().strip() == text


def test_office_bundle_keeps_each_file_with_colliding_names(call, monkeypatch):
    from pathlib import Path
    from subprocess import CompletedProcess

    from pdfutil.tools import convert

    # Имитируем только внешний конвертер. Проверяем реальные временные пути, переименование и сборку
    # ZIP.
    def fake_office(args, **kwargs):
        source = Path(args[-1])
        source.with_suffix(".pdf").write_bytes(b"%PDF-" + source.read_bytes())
        return CompletedProcess(args, 0)

    monkeypatch.setattr(convert.shutil, "which", lambda _: "soffice")
    monkeypatch.setattr(convert.subprocess, "run", fake_office)
    files = [
        ("Report.docx", b"doc"),
        ("Report.xlsx", b"sheet"),
        ("Report (2).txt", b"text"),
        ("in-4.docx", b"fourth"),
        ("last.docx", b"last"),
    ]
    response = call("fromOffice", files)
    assert response.status_code == 200
    assert response.headers["x-pdfutil-bundle"] == "1"
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        assert archive.namelist() == [
            "Report.pdf",
            "Report (2).pdf",
            "Report (2) (2).pdf",
            "in-4.pdf",
            "last.pdf",
        ]
        assert [archive.read(name) for name in archive.namelist()] == [b"%PDF-" + data for _, data in files]


def _png() -> bytes:
    import pymupdf

    return (
        pymupdf.open(stream=open_fixture("sample.pdf"), filetype="pdf")[0].get_pixmap(dpi=20).tobytes("png")
    )


class _FakeTSA:
    def __init__(self, reply: bytes):
        self.reply = reply
        self.seen: list[bytes] = []

    def __call__(self, req, timeout=None):
        self.seen.append(req.data)
        outer = self

        class Resp:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self, n=-1):
                return outer.reply

        return Resp()


def test_tsa_relay_forwards_the_request_and_returns_the_reply(client, monkeypatch):
    import urllib.request

    fake = _FakeTSA(b"\x30\x03\x02\x01\x00")
    monkeypatch.setattr(urllib.request, "urlopen", fake)
    req = b"\x30\x10" + b"\x00" * 16
    r = client.post("/api/tsa", content=req, headers={"Content-Type": "application/timestamp-query"})
    assert r.status_code == 200
    assert r.headers["content-type"] == "application/timestamp-reply"
    assert r.content == fake.reply
    assert fake.seen == [req]


def test_tsa_relay_rejects_junk_and_reports_outages(client, monkeypatch):
    import urllib.error
    import urllib.request

    assert client.post("/api/tsa", content=b"hello").status_code == 400
    assert client.post("/api/tsa", content=b"\x30" + b"\x00" * 5000).status_code == 400

    def down(*a, **k):
        raise urllib.error.URLError("no route")

    monkeypatch.setattr(urllib.request, "urlopen", down)
    assert client.post("/api/tsa", content=b"\x30\x01\x00").status_code == 502


def test_office_open_xml_types_are_known_without_system_mime_table(monkeypatch):
    """В контейнере API нет /etc/mime.types. Форматы .docx и другие должны распознаваться и без него."""
    import mimetypes

    from pdfutil import api

    monkeypatch.setattr(mimetypes, "_db", None)
    mimetypes.init(files=[])
    for _ext, _type in api._EXTRA_TYPES.items():
        mimetypes.add_type(_type, _ext)
    assert (
        api._sniff(b"PK\x03\x04", "a.docx")
        == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
    assert api._sniff(b"PK\x03\x04", "b.xlsx").endswith("spreadsheetml.sheet")
    assert api._sniff(b"PK\x03\x04", "c.odt") == "application/vnd.oasis.opendocument.text"
    assert api._sniff(b"%PDF-1.7", "x.docx") == "application/pdf"
