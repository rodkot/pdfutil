# Образцы для проверки PDF/A

- `verapdf-2b.xml` — отчёт veraPDF 1.28.2 для `tests/fixtures/sample.pdf`. Вместо локального пути указано только имя `sample.pdf`.
- `pdfa-2b.pdf` — пустая страница, созданная локально в Ghostscript 10.06.0. Использовались параметры `-dPDFA=2 -sDEVICE=pdfwrite -sColorConversionStrategy=RGB`, стандартный файл `PDFA_def.ps` с профилем `srgb.icc` из Ghostscript и команда `showpage`. Соответствие профилю подтвердил veraPDF 1.28.2. В файле нет содержимого сторонних документов.
