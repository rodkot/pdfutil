/**
 * Записи для диалога «Что нового» идут от новых к старым. Дата выпуска в id задаёт порядок.
 * Добавляйте запись при публикации видимых пользователю изменений.
 */
export interface Release {
  id: string
  title: { ru: string; en: string }
  items: { ru: string[]; en: string[] }
}

export const RELEASES: Release[] = [
  {
    id: '2026-11-01',
    title: { ru: '1.0.0 — первый стабильный выпуск', en: '1.0.0 — first stable release' },
    items: {
      ru: [
        'Первый стабильный выпуск PDFUtil: просмотр, редактирование, сравнение и инструменты для PDF.',
        'Исправлена потеря истории при быстрых правках; изменения, отмена и повтор выполняются последовательно.',
        'Оптимизирована работа с большими PDF: виртуальная сетка страниц, ограничение памяти кэша и последовательное восстановление документов.',
        'Поиск и сравнение уступают время отрисовке страниц; устаревшие вычисления отменяются.',
        'Номер выпуска отображается внизу страницы.',
      ],
      en: [
        'The first stable release of PDFUtil: viewing, editing, comparison and PDF tools.',
        'Fixed lost history during rapid edits; changes, undo and redo run in order.',
        'Improved large PDF handling: a virtual page grid, a memory budget for rendered pages and sequential document restoration.',
        'Search and comparison yield to page rendering; stale computations are cancelled.',
        'The release version is displayed at the bottom of the page.',
      ],
    },
  },
  {
    id: '2026-09-26',
    title: { ru: 'OCR в браузере, факсимиле, выравнивание сканов', en: 'Browser OCR, facsimile, deskew' },
    items: {
      ru: [
        'Исправлено: серые рамки вокруг текста в документах из Word (тень полей) при просмотре; страница теперь растеризуется без прозрачности.',
        'Ссылки в документе больше не подсвечиваются рамкой при наведении: меняется только курсор, текст под ссылкой выделяется как обычно.',
        'Удаление пустых страниц в браузере: пыль, тень от сканера и поля не мешают, страницы с текстом или комментариями не удаляются никогда; есть и в пакетной обработке.',
        'PDF → Word теперь в браузере: абзацы, заголовки по размеру шрифта, списки, начертание и цвет, изображения, размер страницы и поля из PDF. Серверный вариант через LibreOffice остался отдельным инструментом.',
        'Работа без сети: приложение, движок PDF и данные OCR кэшируются service worker, PDFUtil можно установить как приложение; при выходе новой версии появляется предложение обновить. Документы не кэшируются.',
        'Закладки: добавление на текущую страницу, переименование, вложение, порядок, смена цели и удаление прямо в панели «Оглавление»; сохраняются в файл.',
        'Ссылки в документе кликабельны прямо на странице; кнопки «Назад/Вперёд» и Alt+←/→ ходят по истории переходов (оглавление, ссылки, поиск, миниатюры).',
        'Страницы: «Вставить страницы из файла» (нужные страницы файла в выбранное место) и «Перенести страницы в другую вкладку» (скопировать или переместить).',
        'Распознавание текста (OCR) теперь в браузере: Tesseract, русский и английский, модели загружаются с этого же сервера, изображения страниц никуда не отправляются. Невидимый текстовый слой для поиска, выделения и копирования; страницы с текстом пропускаются; наклон выравнивается автоматически. Серверный вариант остался отдельным инструментом.',
        'Выравнивание сканов (deskew) в браузере: наклон строк определяется автоматически, страницы поворачиваются на нужный угол; отчёт по страницам; есть и как шаг пакетной обработки.',
        'Режим «Факсимиле»: библиотека подписей и печатей из скана, рисунка или буфера обмена; белый фон бумаги убирается автоматически.',
        'Факсимиле ставится щелчком по странице, перетаскивается и масштабируется за уголок; на одну страницу, на все или по списку; одним шагом отмены.',
        'Библиотека хранится только на этом устройстве в зашифрованном виде; «Стереть все данные» удаляет и её.',
      ],
      en: [
        'Fixed: grey frames around text in documents exported from Word (field shading) in the viewer; pages are now rasterised without transparency.',
        'Links in a document no longer get a frame on hover: only the cursor changes and the text under a link selects as usual.',
        'Remove blank pages in the browser: dust, scanner shadows and margins are ignored, pages with text or comments are never removed; also a batch step.',
        'PDF → Word now runs in the browser: paragraphs, headings from font sizes, lists, run styles and colours, images, page size and margins from the PDF. The LibreOffice server variant stays as a separate tool.',
        'Offline: the app, the PDF engine and the OCR data are cached by a service worker and PDFUtil can be installed as an app; a bar offers to update when a new version is out. Documents are never cached.',
        'Bookmarks: add for the current page, rename, nest, reorder, retarget and delete right in the Outline panel; saved into the file.',
        'Links in the document are clickable on the page; Back/Forward buttons and Alt+←/→ walk the jump history (outline, links, search, thumbnails).',
        'Pages: “Insert pages from a file” (chosen pages of a file at a chosen place) and “Send pages to another tab” (copy or move).',
        'Text recognition (OCR) now runs in the browser: Tesseract, Russian and English, models served by this site, page images never leave the device. An invisible text layer for search, selection and copying; pages with text are skipped; skew is straightened first. The server variant stays as a separate tool.',
        'Straightening scans (deskew) in the browser: the text-line skew is detected automatically and each page is rotated back; a per-page report; also a batch step.',
        'Facsimile mode: a library of signatures and seals from a scan, a drawing or the clipboard; the white paper background is removed automatically.',
        'A facsimile is placed with a click, dragged into place and resized by the corner; on one page, all pages or a list; one undo step.',
        'The library is kept only on this device, encrypted; “Erase all data” removes it too.',
      ],
    },
  },
  {
    id: '2026-09-25',
    title: { ru: 'Перетаскивание, буфер обмена, темы', en: 'Dragging, clipboard, themes' },
    items: {
      ru: [
        'Документ можно переименовать прямо на вкладке: двойной щелчок или F2.',
        'Редактирование: абзацы и изображения можно перетаскивать мышью на новое место.',
        'Открытие из буфера обмена: Ctrl+V или кнопка на главной. Принимаются PDF, картинки и текст в base64, в том числе data:-адреса.',
        'Тёмная тема: исправлена читаемость выделенных объектов в «Структуре» и статусных надписей.',
        'На узких экранах страница открывается по ширине и не сжимается.',
      ],
      en: [
        'Rename a document from its tab: double-click or F2.',
        'Edit mode: paragraphs and images can be dragged to a new place.',
        'Open from the clipboard: Ctrl+V or the button on the home page. PDFs, images and base64 text, data: URLs included.',
        'Dark theme: selected objects in Structure and status texts are readable again.',
        'On narrow screens the page opens fitted to the width and is never squeezed.',
      ],
    },
  },
  {
    id: '2026-09-24',
    title: { ru: 'Электронная подпись по ГОСТ и цвет', en: 'GOST signatures and colour' },
    items: {
      ru: [
        'Проверка подписей ГОСТ Р 34.10-2012 и 34.10-2001 в браузере; подпись ключом ГОСТ из файла или через плагин КриптоПро.',
        'Проверка и создание отсоединённых подписей файлов (.sig).',
        'Проверка цепочки сертификатов с хранилищем доверенных УЦ в браузере.',
        'Структура → «Цвет»: ICC-профили, Output Intents, плашечные цвета.',
        'Структура → «Шрифты»: открыть встроенный шрифт в fontutil.',
      ],
      en: [
        'GOST R 34.10-2012 and 34.10-2001 signatures verified in the browser; signing with a GOST key file or through the CryptoPro plug-in.',
        'Detached file signatures (.sig): verification and creation.',
        'Certificate chain validation with a trust store kept in the browser.',
        'Structure → Colour: ICC profiles, output intents, spot colours.',
        'Structure → Fonts: open an embedded font in fontutil.',
      ],
    },
  },
  {
    id: '2026-09-23',
    title: { ru: 'Всё в браузере', en: 'Everything in the browser' },
    items: {
      ru: [
        'Защита паролем, снятие пароля, починка, очистка, сжатие и конвертация в изображения и текст теперь выполняются в браузере.',
        'Режим «Только в браузере», зашифрованное хранение документов во вкладке, кнопка «Стереть все данные».',
        'Водяные знаки, нумерация, Bates, колонтитулы, разделение, обрезка, N-up, буклет, пакетная обработка.',
        'Сравнение: просмотр объектов на обеих страницах и сравнение структуры файлов.',
        'Разворот, ночной режим, презентация, XFDF, вложения и слои, проверка доступности, HTML/Markdown → PDF, PDF → PowerPoint.',
      ],
      en: [
        'Password protection and removal, repair, sanitising, compression and conversion to images and text now run in the browser.',
        'Browser-only mode, encrypted document storage in the tab, an "Erase all data" button.',
        'Watermarks, page numbers, Bates, headers/footers, split, crop, N-up, booklet, batch processing.',
        'Compare: object inspection on both pages and file structure comparison.',
        'Spreads, night mode, presentation, XFDF, attachments and layers, accessibility check, HTML/Markdown → PDF, PDF → PowerPoint.',
      ],
    },
  },
]

export const LATEST_RELEASE = RELEASES[0].id
