## MODIFIED Requirements

### Requirement: Server transformations

The tool catalogue SHALL offer server OCR, compression, repair, linearization, sanitization, protect/unlock and conversions for PDF/A, Office, images, text, Word and Excel. Excel export SHALL retain dates, versions and long identifiers as text. Office batches SHALL return a distinct result for every input.

#### Scenario: Convert an Office file

- **WHEN** an accepted Office document is submitted to fromOffice
- **THEN** the server recognizes its format in a slim container and returns PDF output.

#### Scenario: Extract tables

- **WHEN** an input PDF contains extractable tables and table extraction is requested
- **THEN** the Excel tool returns a workbook containing the extracted cells.

#### Scenario: Compress a document

- **WHEN** server compression produces a larger file than its input
- **THEN** the result does not exceed the input size.

#### Scenario: Export ambiguous numbers

- **WHEN** a table contains 17.12.2026, 1.2.3 and a nineteen-digit identifier
- **THEN** the worksheet preserves all three strings and ordinary prices remain numeric.

#### Scenario: Office files share a stem

- **WHEN** a reader converts Report.docx and Report.xlsx together
- **THEN** the archive contains two distinct PDFs with unique names.
