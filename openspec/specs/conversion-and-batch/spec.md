# conversion-and-batch Specification

## Purpose

Convert files and apply repeatable sequences of document tools while making the processing location explicit.

## Requirements

### Requirement: Browser conversions

The browser SHALL export PDF pages as images, text, Markdown, HTML, JSON, Word or PowerPoint and create PDFs from images, HTML or Markdown locally.

#### Scenario: Export Word

- **WHEN** a user converts a PDF with headings and pictures to Word in the browser
- **THEN** the DOCX contains paragraphs, heading styles, images and page breaks.

#### Scenario: Import images

- **WHEN** a user converts two images to a PDF
- **THEN** the resulting document contains their image pages in input order.

### Requirement: Local file maintenance

The browser SHALL repair PDFs, compress images, apply AES-256 password protection and permissions, remove protection from an unlocked document and sanitize selected document features locally.

#### Scenario: Protect and unlock

- **WHEN** a user protects a PDF with an opening password, supplies that password and exports an unlocked copy
- **THEN** the protected file requires the password and the unlocked copy opens directly.

#### Scenario: Sanitize metadata

- **WHEN** a user applies metadata removal and downloads the result
- **THEN** the selected metadata is absent from the saved PDF.

### Requirement: Ordered batch execution

The batch tool SHALL run an ordered chain for each input, offer presets and deliver the results as tabs or a ZIP. It SHALL reject a server step in browser-only mode and require password protection to be last.

#### Scenario: Run a two-file chain

- **WHEN** a user selects two PDFs, applies a watermark followed by page numbers and requests a ZIP
- **THEN** the ZIP contains both processed PDFs with both operations applied.

#### Scenario: Validate the chain

- **WHEN** a user puts another step after password protection
- **THEN** the tool reports the ordering error before processing.

### Requirement: Compression to a size limit

The browser SHALL try decreasing image quality settings locally and report the measured result without overwriting the source.

#### Scenario: Compression to a size limit

- **WHEN** the requested limit is unattainable
- **THEN** the user sees a warning and the smallest available size without a false success.

#### Scenario: Meet the limit on a protected image document

- **WHEN** the browser finds a smaller profile that meets the requested size
- **THEN** the exported file fits the limit and still requires its opening password.
