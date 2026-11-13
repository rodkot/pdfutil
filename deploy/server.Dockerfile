# API обрабатывает загрузки во временном каталоге запроса и не хранит состояние.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1

# Устанавливаем Tesseract с языками для OCR, Ghostscript для PDF/A, qpdf, LibreOffice, unpaper для
# очистки сканов и шрифты для корректного вывода символов.
RUN apt-get update && apt-get install -y --no-install-recommends \
      tesseract-ocr tesseract-ocr-eng tesseract-ocr-rus tesseract-ocr-deu tesseract-ocr-fra tesseract-ocr-ukr \
      ghostscript qpdf unpaper pngquant default-jre-headless curl unzip ca-certificates \
      libreoffice-writer libreoffice-calc libreoffice-impress \
      fonts-dejavu fonts-liberation fonts-noto-core \
    && rm -rf /var/lib/apt/lists/*

COPY deploy/verapdf-install.xml /tmp/verapdf-install.xml
RUN curl -fsSL https://software.verapdf.org/rel/1.28/verapdf-greenfield-1.28.2-installer.zip -o /tmp/verapdf.zip \
    && echo "d1693a5f0bf0997180f6d97e8a5568b0cf39e27eee338d439c8adb58435c1e89  /tmp/verapdf.zip" | sha256sum -c - \
    && unzip -q /tmp/verapdf.zip -d /tmp/verapdf-installer \
    && java -jar /tmp/verapdf-installer/verapdf-greenfield-1.28.2/verapdf-izpack-installer-1.28.2.jar /tmp/verapdf-install.xml \
    && ln -s /opt/verapdf/verapdf /usr/local/bin/verapdf \
    && rm -rf /tmp/verapdf.zip /tmp/verapdf-installer /tmp/verapdf-install.xml

RUN useradd --create-home --uid 1000 pdfutil
WORKDIR /app
COPY services/pyproject.toml ./
COPY services/pdfutil ./pdfutil
RUN pip install .

USER pdfutil
ENV PDFUTIL_SCRATCH_DIR=/tmp/pdfutil HOME=/tmp
EXPOSE 8000
# Отключаем журнал доступа. Пустой адрес позволяет Uvicorn слушать интерфейсы контейнера, включая
# петлевой.
CMD ["uvicorn", "pdfutil.api:app", "--host", "", "--port", "8000", "--proxy-headers", "--no-access-log", "--no-server-header"]
