from typing import Literal

import pikepdf
import pymupdf
from pydantic import BaseModel, Field

from . import Context, Output, ToolError, tool

# Целевое разрешение и качество JPEG для каждого профиля.
PRESETS = {
    "low": (200, 85),  # Слабое сжатие с почти незаметными потерями
    "medium": (150, 75),
    "high": (96, 60),  # Минимальный размер с заметным снижением резкости
}


class CompressParams(BaseModel):
    level: Literal["low", "medium", "high"] = Field("medium", description="Compression strength")
    grayscale: bool = Field(False, description="Convert images to grayscale")


@tool("compress", "optimize", CompressParams)
def compress(ctx: Context) -> list[Output]:
    dpi, quality = PRESETS[ctx.params.level]
    doc = pymupdf.open(ctx.inputs[0])
    ctx.progress(0.1, "images")
    doc.rewrite_images(
        dpi_threshold=dpi + 10,
        dpi_target=dpi,
        quality=quality,
        lossy=True,
        lossless=True,
        bitonal=True,
        color=True,
        gray=True,
        set_to_gray=ctx.params.grayscale,
    )
    ctx.progress(0.7, "fonts")
    doc.subset_fonts()
    out = ctx.out(f"{ctx.stem()}-compressed.pdf")
    doc.save(out, garbage=4, deflate=True, deflate_images=True, deflate_fonts=True, use_objstms=1)
    doc.close()
    # Не возвращаем файл большего размера, чем исходный.
    if out.stat().st_size >= ctx.inputs[0].stat().st_size:
        out.write_bytes(ctx.inputs[0].read_bytes())
    return [Output(out, out.name)]


@tool("repair", "optimize")
def repair(ctx: Context) -> list[Output]:
    out = ctx.out(f"{ctx.stem()}-repaired.pdf")
    try:
        # qpdf восстанавливает повреждённые таблицы xref и потоки.
        with pikepdf.open(ctx.inputs[0], attempt_recovery=True) as pdf:
            pdf.save(out)
    except pikepdf.PdfError:
        # MuPDF лучше справляется с обрезанными файлами.
        try:
            doc = pymupdf.open(ctx.inputs[0])
            doc.save(out, garbage=3, clean=True)
        except Exception as e:  # noqa: BLE001 - после любой ошибки на этом этапе восстановление невозможно
            raise ToolError(f"The file could not be repaired: {e}") from e
    return [Output(out, out.name)]


@tool("linearize", "optimize")
def linearize(ctx: Context) -> list[Output]:
    """При быстром веб-просмотре первая страница отображается до полной загрузки файла."""
    out = ctx.out(f"{ctx.stem()}-web.pdf")
    with pikepdf.open(ctx.inputs[0]) as pdf:
        pdf.save(out, linearize=True)
    return [Output(out, out.name)]


class SanitizeParams(BaseModel):
    metadata: bool = Field(True, description="Remove document metadata and XMP")
    javascript: bool = Field(True, description="Remove JavaScript and actions")
    attachments: bool = Field(True, description="Remove embedded files")
    links: bool = Field(False, description="Remove links")
    annotations: bool = Field(False, description="Remove comments and annotations")


@tool("sanitize", "security", SanitizeParams)
def sanitize(ctx: Context) -> list[Output]:
    p = ctx.params
    doc = pymupdf.open(ctx.inputs[0])
    doc.scrub(
        metadata=p.metadata,
        xml_metadata=p.metadata,
        javascript=p.javascript,
        attached_files=p.attachments,
        embedded_files=p.attachments,
        remove_links=p.links,
        reset_fields=False,
        reset_responses=p.annotations,
        thumbnails=True,
        hidden_text=False,
        redactions=False,
    )
    if p.annotations:
        for page in doc:
            for annot in list(page.annots() or []):
                page.delete_annot(annot)
    scrubbed = ctx.out("scrubbed.pdf")
    doc.save(scrubbed, garbage=4, deflate=True)
    doc.close()

    out = ctx.out(f"{ctx.stem()}-sanitized.pdf")
    with pikepdf.open(scrubbed) as pdf:
        if p.javascript:
            _strip_actions(pdf)
        pdf.save(out)
    scrubbed.unlink()
    return [Output(out, out.name)]


# Действия, запускающие код или обращающиеся к внешним ресурсам. Навигацию GoTo и URI сохраняем,
# ссылки при необходимости убираем отдельно.
_ACTIVE = {
    "/JavaScript",
    "/Launch",
    "/SubmitForm",
    "/ImportData",
    "/ResetForm",
    "/Rendition",
    "/Sound",
    "/Movie",
}


def _strip_actions(pdf: pikepdf.Pdf) -> None:
    """Метод scrub в MuPDF пропускает действия уровня документа, например JavaScript в /OpenAction."""

    def active(action: object) -> bool:
        return isinstance(action, pikepdf.Dictionary) and str(action.get("/S", "")) in _ACTIVE

    names = pdf.Root.get("/Names")
    if isinstance(names, pikepdf.Dictionary) and "/JavaScript" in names:
        del names["/JavaScript"]
    for obj in pdf.objects:
        if not isinstance(obj, pikepdf.Dictionary):
            continue
        if "/AA" in obj:  # Для просмотра дополнительные действия по событиям не нужны.
            del obj["/AA"]
        for key in ("/OpenAction", "/A"):
            if key in obj and active(obj[key]):
                del obj[key]
        # В цепочке /Next может содержать одно действие или массив.
        nxt = obj.get("/Next")
        if active(nxt) or (isinstance(nxt, pikepdf.Array) and any(active(a) for a in nxt)):
            del obj["/Next"]
