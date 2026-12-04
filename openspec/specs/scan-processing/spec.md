# scan-processing Specification

## Purpose

Turn scanned documents into searchable, correctly oriented PDFs and remove empty scan pages locally.

## Requirements

### Requirement: Browser text recognition

OCR SHALL recognize Russian and English from selected page rasters on the device, write invisible searchable text and report page results. Its skip-existing-text option SHALL omit pages with sufficient existing text.

#### Scenario: Recognize a bilingual scan

- **WHEN** a user runs local OCR on a Russian and English scan
- **THEN** the saved page still looks like the scan, both languages are extractable, and the report gives a word count and confidence.

#### Scenario: Repeat recognition

- **WHEN** a recognized page contains at least 20 text characters and skip-existing-text is enabled
- **THEN** the page is reported as skipped.

### Requirement: Scan straightening

The deskew tool SHALL estimate skew per selected page, rotate content for qualifying angles while preserving page dimensions, and report the detected angles.

#### Scenario: Correct a skewed scan

- **WHEN** a document contains one skewed page and one straight page and the user applies deskew
- **THEN** only the qualifying page is straightened and undo restores the original content.

### Requirement: Blank page removal

The blank-page tool SHALL account for scan margins and isolated specks, preserve pages with text or annotations, and retain at least one page when removing blank pages.

#### Scenario: Remove empty scans

- **WHEN** a user scans for blank pages in a PDF with a dusty blank page and a text page
- **THEN** the blank page can be removed and the text page remains.

#### Scenario: Protect an annotated page

- **WHEN** a visually empty page contains an annotation
- **THEN** the page is excluded from blank-page removal.
