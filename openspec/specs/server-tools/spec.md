# server-tools Specification

## Purpose

Process explicitly submitted files within a single bounded HTTP request and return results directly to the caller.

## Requirements

### Requirement: Tool discovery and results

The API SHALL provide health at GET /api/health, list tool IDs, accepted inputs, file counts and parameter schemas at GET /api/tools, and accept multipart files and JSON params at POST /api/tools/{tool_id}.

#### Scenario: Return one output

- **WHEN** a valid request produces a single file
- **THEN** the response body contains the result with its media type and download filename.

#### Scenario: Return several outputs

- **WHEN** a valid request produces multiple files
- **THEN** the API returns a ZIP marked with X-PDFUtil-Bundle equal to 1 and the client can unpack the entries.

### Requirement: Bounded transient processing

The API SHALL isolate each upload in a request directory, clean it after sending the result or on failure, bound file size and concurrency, and mark responses no-store.

#### Scenario: Reject invalid input

- **WHEN** a request uses an unknown tool, invalid parameters, an unsupported file type or a file over the configured limit
- **THEN** the API returns 404, 422, 415 or 413 respectively and removes any request scratch files.

#### Scenario: Processing capacity is exhausted

- **WHEN** a request cannot acquire a processing slot before the configured timeout
- **THEN** the API returns 503 and releases the request's temporary files.

#### Scenario: Finish processing

- **WHEN** a tool completes successfully and the response has been sent
- **THEN** the request directory is removed and the API offers no stored-file retrieval endpoint.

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
