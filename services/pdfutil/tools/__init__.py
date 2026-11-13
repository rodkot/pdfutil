"""Реестр серверных инструментов. Функцию отмечаем декоратором @tool. По GET /api/tools публикуем
модель параметров Pydantic в формате JSON Schema для автоматической сборки формы. Ту же модель
использует исполнитель, поэтому для нового инструмента достаточно одного модуля.
"""

from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pydantic import BaseModel


class NoParams(BaseModel):
    pass


@dataclass
class Output:
    path: Path
    name: str
    media_type: str = "application/pdf"


@dataclass
class Context:
    inputs: list[Path]
    names: list[str]
    out_dir: Path
    params: Any
    progress: Callable[[float, str], None]

    def out(self, name: str) -> Path:
        return self.out_dir / name

    def stem(self, i: int = 0) -> str:
        return Path(self.names[i]).stem or "document"


class ToolError(Exception):
    """Показываем пользователю сообщение об ошибке без изменений, например о неверном пароле или
    неподдерживаемом формате.
    """


@dataclass
class Tool:
    id: str
    category: str
    params: type[BaseModel]
    run: Callable[[Context], list[Output]]
    min_files: int = 1
    max_files: int = 1
    accepts: tuple[str, ...] = ("application/pdf",)

    def describe(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "category": self.category,
            "minFiles": self.min_files,
            "maxFiles": self.max_files,
            "accepts": list(self.accepts),
            "params": self.params.model_json_schema(),
        }


REGISTRY: dict[str, Tool] = {}


def tool(id: str, category: str, params: type[BaseModel] = NoParams, **kw: Any):
    def register(fn: Callable[[Context], list[Output]]):
        REGISTRY[id] = Tool(id=id, category=category, params=params, run=fn, **kw)
        return fn

    return register


def load_all() -> dict[str, Tool]:
    # Импорт модулей регистрирует их инструменты.
    from . import convert, ocr, optimize, security, validate  # noqa: F401

    return REGISTRY
