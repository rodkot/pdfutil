import io
import os
import shutil
import zipfile
from pathlib import Path

import pikepdf
import pymupdf
import pytest

from .conftest import FIXTURES


def _pdf(data: bytes) -> pymupdf.Document:
    return pymupdf.open(stream=data, filetype="pdf")


def _has_writer() -> bool:
    soffice = shutil.which("soffice")
    return bool(soffice) and (Path(os.path.realpath(soffice)).parent / "libswlo.so").exists()


def _heavy_pdf() -> bytes:
    """Страница с крупным растровым изображением высокого разрешения для проверки сжатия."""
    import numpy as np

    rng = np.random.default_rng(0)
    y, x = np.mgrid[0:1600, 0:1200]
    img = ((np.sin(x / 40) + np.cos(y / 55)) * 60 + 128 + rng.normal(0, 8, (1600, 1200))).clip(0, 255)
    rgb = np.stack([img, img * 0.8, 255 - img], axis=-1).astype("uint8")
    pix = pymupdf.Pixmap(pymupdf.csRGB, 1200, 1600, rgb.tobytes(), False)
    doc = pymupdf.open()
    page = doc.new_page(width=300, height=400)  # 1200 пикселей на 300 пунктов ≈ 288 dpi
    page.insert_image(page.rect, stream=pix.tobytes("png"))
    return doc.tobytes()


def test_compress_shrinks_images(run):
    original = _heavy_pdf()
    out = run("compress", [("heavy.pdf", original)], {"level": "high"})
    assert len(out) < len(original) * 0.5
    assert _pdf(out).page_count == 1


def test_compress_never_grows_file(run):
    original = (FIXTURES / "sample.pdf").read_bytes()
    assert len(run("compress", ["sample.pdf"], {"level": "low"})) <= len(original)


def test_repair_truncated_file(run):
    data = (FIXTURES / "sample.pdf").read_bytes()
    broken = data[: data.rfind(b"xref")]  # Отбрасываем таблицу xref и трейлер.
    assert _pdf(run("repair", [("broken.pdf", broken)])).page_count == 3


def test_linearize(run):
    with pikepdf.open(io.BytesIO(run("linearize", ["sample.pdf"]))) as pdf:
        assert pdf.is_linearized


def test_sanitize_strips_metadata_and_js(run):
    doc = pymupdf.open(FIXTURES / "sample.pdf")
    doc.set_metadata({"title": "Secret", "author": "Someone"})
    doc.xref_set_key(doc.pdf_catalog(), "OpenAction", "<</S/JavaScript/JS(app.alert(1))>>")
    clean = _pdf(run("sanitize", [("dirty.pdf", doc.tobytes())]))
    assert not clean.metadata.get("author")
    assert b"JavaScript" not in clean.tobytes(expand=True)


def test_protect_and_unlock_roundtrip(run):
    locked = run("protect", ["sample.pdf"], {"user_password": "пароль", "allow_copy": False})
    doc = _pdf(locked)
    assert doc.needs_pass
    assert doc.authenticate("пароль")
    assert not _pdf(run("unlock", [("locked.pdf", locked)], {"password": "пароль"})).needs_pass


def test_ocr_adds_text_layer(run):
    assert pymupdf.open(FIXTURES / "scan.pdf")[0].get_text().strip() == ""
    text = _pdf(run("ocr", ["scan.pdf"], {"languages": ["rus", "eng"]}))[0].get_text()
    assert "Акт" in text
    assert "12345" in text


def test_to_images_zip(call):
    r = call("toImages", ["sample.pdf"], {"format": "jpg", "dpi": 72})
    assert r.headers["content-type"] == "application/zip"
    assert "x-pdfutil-bundle" not in r.headers  # Архив ZIP сам является результатом.
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        names = z.namelist()
        assert names == ["sample-1.jpg", "sample-2.jpg", "sample-3.jpg"]
        assert z.read(names[0])[:2] == b"\xff\xd8"


@pytest.mark.parametrize(("fmt", "needle"), [("txt", "Глава 2. Условия"), ("md", "# Глава 1. Введение")])
def test_to_text(run, fmt, needle):
    assert needle in run("toText", ["sample.pdf"], {"format": fmt}).decode()


def test_to_word(run):
    with zipfile.ZipFile(io.BytesIO(run("toWord", ["sample.pdf"]))) as z:
        assert "Условия" in z.read("word/document.xml").decode()


def test_from_images(run):
    png = pymupdf.open(FIXTURES / "sample.pdf")[0].get_pixmap(dpi=50).tobytes("png")
    out = run("fromImages", [(f"p{i}.png", png) for i in range(3)], {"page_size": "a4", "margin": 36})
    doc = _pdf(out)
    assert doc.page_count == 3
    assert round(doc[0].rect.width) == 595


@pytest.mark.skipif(not _has_writer(), reason="LibreOffice Writer is not installed")
def test_from_office(run):
    out = run("fromOffice", [("note.txt", "Привет из LibreOffice".encode())])
    assert "Привет" in _pdf(out)[0].get_text()


def test_pdfa(run):
    with pikepdf.open(io.BytesIO(run("pdfa", ["sample.pdf"], {"level": "2"}))) as pdf:
        assert pdf.open_metadata().pdfa_status == "2B"


def _table_pdf() -> bytes:
    """Таблица с границами, заголовком, текстом и числами в русском и английском форматах."""
    doc = pymupdf.open()
    page = doc.new_page()
    rows = [
        ["Товар", "Кол-во", "Цена"],
        ["Бумага", "10", "1 234,50"],
        ["Toner", "2", "1,234.75"],
        ["Код", "007", "0"],
    ]
    x, y, w, h = 72, 100, 150, 24
    for r, row in enumerate(rows):
        for c, text in enumerate(row):
            rect = pymupdf.Rect(x + c * w, y + r * h, x + (c + 1) * w, y + (r + 1) * h)
            page.draw_rect(rect, color=(0, 0, 0), width=0.8)
            page.insert_text((rect.x0 + 4, rect.y1 - 7), text, fontname="helv", fontsize=10, fontfile=None)
    return doc.tobytes()


def test_to_excel_tables(run):
    from openpyxl import load_workbook

    wb = load_workbook(io.BytesIO(run("toExcel", [("table.pdf", _table_pdf())])))
    ws = wb.worksheets[0]
    assert ws.title == "p1-t1"
    values = [[c.value for c in row] for row in ws.iter_rows()]
    assert values[1][1] == 10
    assert values[1][2] == 1234.5
    assert values[2][2] == 1234.75
    assert values[3][1] == "007"  # Значения с ведущими нулями остаются текстом.


def test_to_excel_without_tables_explains(call):
    r = call("toExcel", ["sample.pdf"])
    assert r.status_code == 422
    assert "No tables" in r.json()["detail"]


def test_to_excel_text_layout(run):
    from openpyxl import load_workbook

    wb = load_workbook(io.BytesIO(run("toExcel", ["sample.pdf"], {"layout": "text"})))
    assert "Глава 1" in " ".join(str(c.value) for c in wb.worksheets[0]["A"])


def test_to_excel_preserves_dates_versions_and_identifiers(run):
    from openpyxl import load_workbook

    values = ["17.12.2026", "2026.12.17", "1.2.3", "1000000000000000001", "007"]
    numbers = ["1 234,50", "1,234.75", "1.234.567,89", "1,234,567", "-2.5"]
    doc = pymupdf.open()
    page = doc.new_page()
    for i, value in enumerate(values + numbers):
        page.insert_text((72, 72 + i * 20), value)
    result = run("toExcel", [("values.pdf", doc.tobytes())], {"layout": "text"})
    sheet = load_workbook(io.BytesIO(result)).active
    assert [c.value for c in sheet["A"]] == [*values, 1234.5, 1234.75, 1234567.89, 1234567, -2.5]
