import os
import re
import shutil
import subprocess
import sys
import zipfile
from typing import Literal

import pymupdf
from pydantic import BaseModel, Field

from . import Context, Output, ToolError, tool

OFFICE_TYPES = (
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/vnd.oasis.opendocument.text",
    "application/vnd.oasis.opendocument.spreadsheet",
    "application/vnd.oasis.opendocument.presentation",
    "application/rtf",
    "text/plain",
    "text/html",
)
IMAGE_TYPES = ("image/png", "image/jpeg", "image/tiff", "image/bmp", "image/gif", "image/webp")


class ToImagesParams(BaseModel):
    format: Literal["png", "jpg"] = "png"
    dpi: int = Field(150, ge=36, le=600)


@tool("toImages", "convert", ToImagesParams)
def to_images(ctx: Context) -> list[Output]:
    p = ctx.params
    doc = pymupdf.open(ctx.inputs[0])
    archive = ctx.out(f"{ctx.stem()}-{p.format}.zip")
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_STORED) as z:  # Изображения уже сжаты.
        for i, page in enumerate(doc):
            pix = page.get_pixmap(dpi=p.dpi, alpha=False)
            data = pix.tobytes("jpg", jpg_quality=90) if p.format == "jpg" else pix.tobytes("png")
            z.writestr(f"{ctx.stem()}-{i + 1:0{len(str(doc.page_count))}d}.{p.format}", data)
            ctx.progress((i + 1) / doc.page_count, "render")
    return [Output(archive, archive.name, "application/zip")]


class ToTextParams(BaseModel):
    format: Literal["txt", "html", "md"] = "txt"


@tool("toText", "convert", ToTextParams)
def to_text(ctx: Context) -> list[Output]:
    fmt = ctx.params.format
    doc = pymupdf.open(ctx.inputs[0])
    out = ctx.out(f"{ctx.stem()}.{fmt}")
    if fmt == "txt":
        out.write_text("\f".join(page.get_text("text", sort=True) for page in doc), encoding="utf-8")
        media = "text/plain"
    elif fmt == "html":
        body = "\n".join(page.get_text("xhtml") for page in doc)
        out.write_text(
            f'<!doctype html><meta charset="utf-8"><title>{ctx.stem()}</title>{body}', encoding="utf-8"
        )
        media = "text/html"
    else:
        out.write_text(_markdown(doc), encoding="utf-8")
        media = "text/markdown"
    return [Output(out, out.name, media)]


def _markdown(doc: pymupdf.Document) -> str:
    """При выводе Markdown определяем заголовки по заметно более крупному шрифту."""
    sizes: dict[float, int] = {}
    blocks = []
    for page in doc:
        for b in page.get_text("dict", sort=True)["blocks"]:
            for line in b.get("lines", []):
                text = "".join(s["text"] for s in line["spans"]).strip()
                if not text:
                    continue
                size = round(max(s["size"] for s in line["spans"]), 1)
                bold = all(s["flags"] & 16 for s in line["spans"])
                sizes[size] = sizes.get(size, 0) + len(text)
                blocks.append((size, bold, text))
    body = max(sizes, key=sizes.get) if sizes else 0
    lines = []
    for size, bold, text in blocks:
        if size >= body * 1.6:
            lines.append(f"\n# {text}\n")
        elif size >= body * 1.25:
            lines.append(f"\n## {text}\n")
        elif size > body * 1.05 or (bold and len(text) < 80):
            lines.append(f"\n### {text}\n")
        else:
            lines.append(text)
    return "\n".join(lines).strip() + "\n"


@tool("toWord", "convert")
def to_word(ctx: Context) -> list[Output]:
    # pdf2docx 0.5 ещё импортирует PyMuPDF под старыми именами. Повторно используем загруженные модули
    # до перехода конвертера на пространство имён pymupdf.
    sys.modules.setdefault("fitz", pymupdf)
    sys.modules.setdefault("fitz.utils", pymupdf.utils)
    from pdf2docx import Converter  # Тяжёлый модуль загружаем по требованию.

    out = ctx.out(f"{ctx.stem()}.docx")
    cv = Converter(str(ctx.inputs[0]))
    try:
        cv.convert(str(out), multi_processing=False)
    finally:
        cv.close()
    return [Output(out, out.name, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")]


@tool("fromOffice", "convert", accepts=OFFICE_TYPES, max_files=20)
def from_office(ctx: Context) -> list[Output]:
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        raise ToolError("LibreOffice is not installed on this server")
    outputs = []
    # Имена файлов пользователя могут совпасть с промежуточными именами LibreOffice, например
    # in-1.pdf.
    results = ctx.out_dir / "converted"
    results.mkdir()
    used: set[str] = set()
    # Каждой операции нужен отдельный профиль. Параллельные процессы soffice с общим профилем могут
    # заблокировать друг друга.
    profile = ctx.out_dir / "lo-profile"
    for i, src in enumerate(ctx.inputs):
        # Восстанавливаем исходное расширение для выбора фильтра импорта LibreOffice.
        named = ctx.out_dir / f"in-{i}{os.path.splitext(ctx.names[i])[1] or '.txt'}"
        shutil.copy(src, named)
        res = subprocess.run(
            [
                soffice,
                f"-env:UserInstallation=file://{profile}",
                "--headless",
                "--convert-to",
                "pdf",
                "--outdir",
                str(ctx.out_dir),
                str(named),
            ],
            capture_output=True,
            text=True,
            timeout=300,
        )
        produced = named.with_suffix(".pdf")
        if res.returncode != 0 or not produced.exists():
            raise ToolError(f"Could not convert {ctx.names[i]}: {res.stderr.strip() or res.stdout.strip()}")
        stem = ctx.stem(i)
        name = f"{stem}.pdf"
        suffix = 2
        while name.casefold() in used:
            name = f"{stem} ({suffix}).pdf"
            suffix += 1
        used.add(name.casefold())
        final = results / name
        produced.rename(final)
        outputs.append(Output(final, final.name))
        ctx.progress((i + 1) / len(ctx.inputs), "convert")
    return outputs


class FromImagesParams(BaseModel):
    page_size: Literal["fit", "a4", "letter"] = Field("fit", description="fit: page matches the image size")
    margin: int = Field(0, ge=0, le=144, description="Margin in points (for fixed page sizes)")


@tool("fromImages", "convert", FromImagesParams, accepts=IMAGE_TYPES, max_files=500)
def from_images(ctx: Context) -> list[Output]:
    p = ctx.params
    out_doc = pymupdf.open()
    for i, src in enumerate(ctx.inputs):
        img = pymupdf.open(src)
        rect = img[0].rect
        if p.page_size == "fit":
            page = out_doc.new_page(width=rect.width, height=rect.height)
            target = page.rect
        else:
            w, h = pymupdf.paper_size(p.page_size)
            if rect.width > rect.height:
                w, h = h, w  # Для горизонтальных изображений создаём альбомные страницы.
            page = out_doc.new_page(width=w, height=h)
            target = page.rect + (p.margin, p.margin, -p.margin, -p.margin)
        page.insert_image(target, filename=str(src), keep_proportion=True)
        img.close()
        ctx.progress((i + 1) / len(ctx.inputs), "images")
    out = ctx.out(f"{ctx.stem()}.pdf")
    out_doc.save(out, garbage=3, deflate=True)
    return [Output(out, out.name)]


class PdfaParams(BaseModel):
    level: Literal["1", "2", "3"] = Field("2", description="PDF/A part (conformance level b)")


@tool("pdfa", "convert", PdfaParams)
def pdfa(ctx: Context) -> list[Output]:
    import ocrmypdf

    out = ctx.out(f"{ctx.stem()}-pdfa.pdf")
    # Для преобразования в PDF/A ocrmypdf запускает Ghostscript. Параметр skip_text пропускает
    # распознавание.
    ocrmypdf.ocr(
        ctx.inputs[0], out, skip_text=True, output_type=f"pdfa-{ctx.params.level}", progress_bar=False
    )
    return [Output(out, out.name)]


class ToExcelParams(BaseModel):
    layout: Literal["tables", "text"] = Field(
        "tables", description="tables: detected tables only; text: every line of text in columns"
    )


_NUMBER = re.compile(r"-?(?:0|[1-9][0-9]*|[1-9][0-9]{0,2}(?:[ \u00a0][0-9]{3})+)(?:[.,][0-9]+)?")
_GROUPED = re.compile(r"-?[1-9][0-9]{0,2}([.,])[0-9]{3}(?:\1[0-9]{3})*(?:([.,])[0-9]+)?")


def _cell(value: str | None) -> str | float:
    """Числа записываем как числа, коды с ведущими нулями и прочие строки оставляем текстом. При
    наличии запятой и точки последний разделитель отделяет дробную часть. Одиночная точка или
    запятая тоже десятичная, повторяющиеся разделители и пробелы разбивают число на группы
    разрядов.
    """
    if value is None:
        return ""
    s = value.strip()
    # В Excel сохраняется до 15 значащих десятичных цифр. Длинные идентификаторы должны передаваться
    # без потерь.
    if sum(c.isdigit() for c in s) > 15:
        return s
    if _NUMBER.fullmatch(s):
        return float(s.replace(" ", "").replace("\u00a0", "").replace(",", "."))
    # Повторяющиеся разделители считаем разрядными только при полных группах по три цифры.
    grouped = _GROUPED.fullmatch(s)
    if not grouped or grouped[1] == grouped[2]:
        return s
    return float(s.replace(grouped[1], "").replace(",", "."))


def _text_rows(page: pymupdf.Page) -> list[list[str]]:
    """По базовой линии группируем слова в строки, по широким промежуткам разделяем ячейки."""
    rows: list[tuple[float, list[tuple[float, float, str]]]] = []
    for x0, _y0, x1, y1, text, *_ in sorted(page.get_text("words"), key=lambda w: (round(w[3]), w[0])):
        if rows and abs(rows[-1][0] - y1) < 3:
            rows[-1][1].append((x0, x1, text))
        else:
            rows.append((y1, [(x0, x1, text)]))
    out: list[list[str]] = []
    for _baseline, words in rows:
        cells: list[str] = []
        end = None
        for x0, x1, text in sorted(words):
            if end is not None and x0 - end < 12:
                cells[-1] += " " + text
            else:
                cells.append(text)
            end = x1
        out.append(cells)
    return out


@tool("toExcel", "convert", ToExcelParams)
def to_excel(ctx: Context) -> list[Output]:
    from openpyxl import Workbook
    from openpyxl.utils import get_column_letter

    doc = pymupdf.open(ctx.inputs[0])
    wb = Workbook()
    wb.remove(wb.active)
    for i, page in enumerate(doc):
        if ctx.params.layout == "tables":
            for n, table in enumerate(page.find_tables().tables, start=1):
                ws = wb.create_sheet(f"p{i + 1}-t{n}"[:31])
                for row in table.extract():
                    ws.append([_cell(c) for c in row])
        else:
            rows = _text_rows(page)
            if rows:
                ws = wb.create_sheet(f"p{i + 1}")
                for row in rows:
                    ws.append([_cell(c) for c in row])
        ctx.progress((i + 1) / doc.page_count, "extract")
    if not wb.worksheets:
        raise ToolError("No tables found. Try the “text” layout, or OCR for scans.")
    for ws in wb.worksheets:
        for col in ws.columns:
            width = max((len(str(c.value)) for c in col if c.value is not None), default=8)
            ws.column_dimensions[get_column_letter(col[0].column)].width = min(60, max(8, width + 2))
    out = ctx.out(f"{ctx.stem()}.xlsx")
    wb.save(out)
    return [Output(out, out.name, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")]
