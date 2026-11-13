import tempfile
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="PDFUTIL_", env_file=".env", extra="ignore")

    # Для каждого запроса создаём рабочий каталог и удаляем после отправки ответа. Для работы без
    # записи на диск разместите каталоги в tmpfs.
    scratch_dir: Path = Path(tempfile.gettempdir()) / "pdfutil"
    max_upload_mb: int = 200
    max_files_per_request: int = 50
    # Число одновременных операций на процесс. Остальные запросы ждут до queue_timeout секунд.
    max_concurrent: int = 2
    queue_timeout: float = 120
    # Служба меток времени RFC 3161 для PAdES B-T. Браузер отправляет только хеш подписи в
    # TimeStampReq, сервер пересылает запрос без сохранения.
    tsa_url: str = "http://timestamp.digicert.com"
    tsa_timeout: float = 20
    verapdf_path: str = "verapdf"
    validation_timeout: float = 300


@lru_cache
def settings() -> Settings:
    return Settings()
