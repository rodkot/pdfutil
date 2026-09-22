import logging
from typing import Literal

import ocrmypdf
from pydantic import BaseModel, Field

from . import Context, Output, ToolError, tool


class OcrParams(BaseModel):
    languages: list[str] = Field(["rus", "eng"], description="Tesseract language codes")
    mode: Literal["skip", "redo", "force"] = Field(
        "skip",
        description="skip: only pages without text; redo: replace old OCR; force: rasterize everything",
    )
    deskew: bool = Field(True, description="Straighten crooked scans")
    clean: bool = Field(False, description="Remove scan noise before recognition")
    rotate: bool = Field(True, description="Fix page orientation automatically")
    pdfa: bool = Field(False, description="Produce PDF/A-2b output")


@tool("ocr", "ocr", OcrParams)
def ocr(ctx: Context) -> list[Output]:
    p = ctx.params
    out = ctx.out(f"{ctx.stem()}-ocr.pdf")
    ctx.progress(0.05, "ocr")
    try:
        ocrmypdf.ocr(
            ctx.inputs[0],
            out,
            language=p.languages,
            skip_text=p.mode == "skip",
            redo_ocr=p.mode == "redo",
            force_ocr=p.mode == "force",
            # Выравнивание и очистка меняют изображение. ocrmypdf не допускает их совместно с redo.
            deskew=p.deskew and p.mode != "redo",
            clean=p.clean and p.mode != "redo",
            rotate_pages=p.rotate,
            output_type="pdfa-2" if p.pdfa else "pdf",
            optimize=1,
            progress_bar=False,
            jobs=2,
        )
    except ocrmypdf.exceptions.EncryptedPdfError as e:
        raise ToolError("Remove the password before running OCR") from e
    except ocrmypdf.exceptions.MissingDependencyError as e:
        raise ToolError(f"OCR engine is not available on this server: {e}") from e
    return [Output(out, out.name)]


logging.getLogger("ocrmypdf").setLevel(logging.WARNING)
