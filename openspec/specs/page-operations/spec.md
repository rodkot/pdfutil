# page-operations Specification

## Purpose

Let users assemble documents and prepare selected pages for publication or printing in the browser.

## Requirements

### Requirement: Page assembly and splitting

The page tools SHALL support rotation, reordering, duplication, deletion, blank-page insertion, merging and extraction, with splitting by range, interval or bookmark.

#### Scenario: Split a document

- **WHEN** a user splits a three-page PDF into individual pages and chooses tabs
- **THEN** three one-page results open in the workspace.

#### Scenario: Reject an invalid range

- **WHEN** a user submits an out-of-bounds page range
- **THEN** the dialog explains the range error and the original page order is preserved.

### Requirement: Insert and transfer selected pages

The workspace SHALL insert chosen pages from external PDFs at a selected position and copy or move selected pages between open documents while preserving at least one page in the source.

#### Scenario: Insert selected pages from a file

- **WHEN** a user inserts page two of another PDF after the current page
- **THEN** the inserted page appears at that position and one undo removes the insertion.

#### Scenario: Move the entire source

- **WHEN** a user tries to move every page out of a document
- **THEN** the dialog reports the problem and the source and destination keep their pages.

### Requirement: Page layout and marks

The browser SHALL crop and resize pages, arrange them on N-up or booklet sheets, and apply watermarks, page numbers, Bates numbers and headers or footers to a selected range.

#### Scenario: Print two pages on a sheet

- **WHEN** the user applies a two-up layout to two pages
- **THEN** the output places both pages in reading order on one sheet.

#### Scenario: Number selected pages

- **WHEN** the user applies a page-number template to a range
- **THEN** each target page contains its expanded number and pages outside the range retain their content.
