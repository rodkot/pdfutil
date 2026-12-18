# document-inspection Specification

## Purpose

Help readers identify what a PDF contains, inspect page objects and diagnose accessibility and colour issues.

## Requirements

### Requirement: Resources and page objects

The inspector SHALL expose document properties, fonts, fields, images, layers, attachments and script inventory, support browsing PDF objects and streams, and show metadata for a selected item on the page.

#### Scenario: Inspect a page image

- **WHEN** a user selects an image on a page
- **THEN** the inspector identifies its dimensions and resolution and offers a jump to its PDF object.

#### Scenario: Inspect a form field

- **WHEN** a user selects a field in the inspector
- **THEN** the inspector shows its type, value, flags and widget location.

### Requirement: Font handoff

The inspector SHALL offer export of an embedded font program and transfer supported fonts to the configured fontutil origin only after confirmation, including glyph-to-Unicode mappings when available.

#### Scenario: Inspect a subset font

- **WHEN** the user confirms the handoff of an embedded TrueType font with a ToUnicode map
- **THEN** fontutil receives the font bytes and available glyph mappings without receiving the PDF.

#### Scenario: Browser-only handoff

- **WHEN** browser-only mode is active
- **THEN** the fontutil action is disabled.

### Requirement: Colour and accessibility checks

The inspector SHALL report ICC profiles, output intents, spot colours and device colour spaces. Accessibility checks SHALL flag missing document language, tags, alternative text and image-only pages when detected.

#### Scenario: Inspect a print document

- **WHEN** a PDF contains an embedded ICC profile and a spot colour
- **THEN** the colour view lists them and offers the profile for download.

#### Scenario: Check a scan

- **WHEN** the user runs the accessibility check on an image-only page
- **THEN** the report identifies the page as needing text recognition.

### Requirement: File size breakdown

The browser SHALL report the current PDF byte total and contributions from images, fonts, attachments, content and remaining data.

#### Scenario: File size breakdown

- **WHEN** a resource is shared across pages
- **THEN** its stored stream is counted once and the categories add to the total.

### Requirement: Работа без адреса Fontutil

Если адрес Fontutil не задан, приложение должно сохранять возможность экспорта шрифта и исключать его отправку внешнему сервису (SHALL).

#### Scenario: Сборка без Fontutil

- **WHEN** пользователь открывает список встроенных шрифтов в сборке без адреса Fontutil
- **THEN** действие передачи отсутствует, а доступный шрифт можно скачать.
