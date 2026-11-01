"""API без сохранения состояния принимает файлы с запросом и возвращает результат в ответе. Для
каждого запроса создаём отдельный временный каталог и удаляем его после отправки ответа или при
ошибке. Файлы и записи о заданиях не сохраняем.
"""

import asyncio
import contextlib
import json
import mimetypes
import secrets
import shutil
import urllib.error
import urllib.request
import zipfile
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Annotated, Any
from urllib.parse import quote

from fastapi import FastAPI, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import ValidationError
from starlette.background import BackgroundTask

from .config import settings
from .tools import Context, Output, ToolError, load_all

TOOLS = load_all()
_slots: asyncio.Semaphore | None = None


@contextlib.asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    global _slots
    _slots = asyncio.Semaphore(settings().max_concurrent)
    # После аварийного завершения могут остаться временные файлы. Для продолжения работы они не нужны.
    shutil.rmtree(settings().scratch_dir, ignore_errors=True)
    settings().scratch_dir.mkdir(parents=True, exist_ok=True)
    yield


app = FastAPI(title="PDFUtil API", version="1.0.0", lifespan=lifespan)


@app.middleware("http")
async def no_store(request: Request, call_next: Any) -> Response:
    """Результаты содержат пользовательские документы. Запрещаем кэширование на всём пути."""
    response: Response = await call_next(request)
    response.headers.setdefault("Cache-Control", "no-store")
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"ok": True}


@app.post("/api/tsa")
async def timestamp(request: Request) -> Response:
    """Передаёт запрос TimeStampReq по RFC 3161 настроенной службе меток времени. Без CORS браузер не
    может сделать это напрямую.
    """
    body = await request.body()
    # Принимаем только небольшую последовательность DER, соответствующую формату TimeStampReq.
    if not body or len(body) > 4096 or body[0] != 0x30:
        raise HTTPException(400, "Expected a DER TimeStampReq")

    def relay() -> bytes:
        req = urllib.request.Request(
            settings().tsa_url,
            data=body,
            headers={"Content-Type": "application/timestamp-query", "User-Agent": "PDFUtil"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=settings().tsa_timeout) as resp:  # noqa: S310 - адрес задан в конфигурации
            return resp.read(65536)

    try:
        reply = await run_in_threadpool(relay)
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise HTTPException(502, f"Timestamp authority unavailable: {e}") from e
    return Response(reply, media_type="application/timestamp-reply", headers={"Cache-Control": "no-store"})


@app.get("/api/tools")
def list_tools() -> list[dict[str, Any]]:
    return [t.describe() for t in TOOLS.values()]


# В минимальном контейнере нет /etc/mime.types, а во встроенной таблице Python отсутствуют типы Office
# Open XML и OpenDocument. Добавляем их для приёма .docx, .xlsx и .pptx.
_EXTRA_TYPES = {
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".odt": "application/vnd.oasis.opendocument.text",
    ".ods": "application/vnd.oasis.opendocument.spreadsheet",
    ".odp": "application/vnd.oasis.opendocument.presentation",
    ".rtf": "application/rtf",
    ".webp": "image/webp",
}
for _ext, _type in _EXTRA_TYPES.items():
    mimetypes.add_type(_type, _ext)


def _sniff(head: bytes, name: str) -> str:
    if b"%PDF-" in head[:1024]:
        return "application/pdf"
    guessed, _ = mimetypes.guess_type(name)
    return guessed or "application/octet-stream"


def _safe_name(name: str | None) -> str:
    base = (name or "file").replace("/", "_").replace("\\", "_").strip(". ") or "file"
    return base[:200]


async def _receive(file: UploadFile, dest: Path, limit: int) -> tuple[str, str]:
    """Потоком записывает один файл в dest и возвращает отображаемое имя и тип данных."""
    size = 0
    head = b""
    with dest.open("wb") as f:
        while chunk := await file.read(1 << 20):
            size += len(chunk)
            if size > limit:
                raise HTTPException(413, f"File exceeds {settings().max_upload_mb} MB")
            if len(head) < 1024:
                head += chunk[: 1024 - len(head)]
            f.write(chunk)
    name = _safe_name(file.filename)
    return name, _sniff(head, name)


def _content_disposition(name: str) -> str:
    ascii_name = name.encode("ascii", "replace").decode().replace('"', "")
    return f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(name)}"


def _bundle(outputs: list[Output], work: Path, stem: str) -> Output:
    """При нескольких результатах передаём ZIP для распаковки клиентом с заголовком X-PDFUtil-Bundle."""
    archive = work / f"{stem}.zip"
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
        for o in outputs:
            z.write(o.path, o.name)
    return Output(archive, archive.name, "application/zip")


@app.post("/api/tools/{tool_id}")
async def run_tool(
    tool_id: str,
    files: Annotated[list[UploadFile], File()],
    params: Annotated[str, Form()] = "{}",
) -> FileResponse:
    tool = TOOLS.get(tool_id)
    if not tool:
        raise HTTPException(404, f"Unknown tool {tool_id}")
    if not tool.min_files <= len(files) <= min(tool.max_files, settings().max_files_per_request):
        raise HTTPException(422, f"{tool.id} takes {tool.min_files}–{tool.max_files} file(s)")
    try:
        parsed = tool.params.model_validate(json.loads(params or "{}"))
    except json.JSONDecodeError as e:
        raise HTTPException(422, "params must be a JSON object") from e
    except ValidationError as e:
        raise HTTPException(422, e.errors(include_url=False, include_context=False)) from e

    work = settings().scratch_dir / secrets.token_hex(16)
    work.mkdir(parents=True)
    cleanup = BackgroundTask(shutil.rmtree, work, ignore_errors=True)
    try:
        inputs, names = [], []
        limit = settings().max_upload_mb * 1024 * 1024
        for i, f in enumerate(files):
            path = work / f"input-{i}"
            name, media = await _receive(f, path, limit)
            if media not in tool.accepts:
                raise HTTPException(415, f"{tool.id} does not accept {media} ({name})")
            inputs.append(path)
            names.append(name)
        out_dir = work / "out"
        out_dir.mkdir()
        ctx = Context(inputs=inputs, names=names, out_dir=out_dir, params=parsed, progress=lambda *_: None)

        assert _slots is not None
        try:
            await asyncio.wait_for(_slots.acquire(), settings().queue_timeout)
        except TimeoutError as e:
            raise HTTPException(503, "Server is busy, try again in a minute") from e
        try:
            outputs = await run_in_threadpool(tool.run, ctx)
        except ToolError as e:
            raise HTTPException(422, str(e)) from e
        finally:
            _slots.release()

        bundled = len(outputs) > 1
        result = _bundle(outputs, work, Path(names[0]).stem or "result") if bundled else outputs[0]
        headers = {"Content-Disposition": _content_disposition(result.name), "Cache-Control": "no-store"}
        if bundled:
            headers["X-PDFUtil-Bundle"] = "1"
        return FileResponse(result.path, media_type=result.media_type, headers=headers, background=cleanup)
    except BaseException:
        shutil.rmtree(work, ignore_errors=True)
        raise
