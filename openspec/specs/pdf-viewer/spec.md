# pdf-viewer Specification

## Purpose

Let readers see, search and navigate PDF pages, outlines, attachments and layers in their browser.

## Requirements

### Requirement: Page rendering and layouts

The viewer SHALL render pages at their PDF aspect ratio, provide zoom and fit controls, and offer single-page, spread, book, night and presentation modes.

#### Scenario: Rotate on a narrow display

- **WHEN** a reader rotates a page and fits the page to the available width
- **THEN** the raster fits the new geometry and the text layer follows the page.

#### Scenario: Leave a presentation

- **WHEN** a presenter navigates to another slide and exits presentation mode
- **THEN** the viewer returns to that page.

### Requirement: Text search and navigation

The viewer SHALL support case and regular-expression search, highlight hits, follow internal destinations and HTTP(S) links, and provide back and forward navigation for jumps. Hits and in-flight results SHALL belong to the current query, document and content revision even when the search panel is hidden.

#### Scenario: Visit a search hit

- **WHEN** a reader searches for text with case sensitivity disabled and selects a result
- **THEN** the viewer shows the matching page and highlights the hit.

#### Scenario: Follow an internal link

- **WHEN** a reader follows a page link and then selects Back
- **THEN** the viewer returns to the previous position in the same document.

#### Scenario: Switch during a search

- **WHEN** a reader switches PDFs while a search is running and the old result arrives later
- **THEN** the old hits stay cleared, and the query is available for the next search.

#### Scenario: Edit under a hidden search panel

- **WHEN** the search panel is hidden and the searched document changes revision
- **THEN** its previous highlights disappear.

#### Scenario: Replace the query

- **WHEN** a user changes the search text or options
- **THEN** previous hits disappear immediately.

### Requirement: Outline attachments and layers

The viewer SHALL allow readers to edit bookmark titles, hierarchy and destinations, manage attachments and save layer visibility in the PDF.

#### Scenario: Retarget a bookmark

- **WHEN** a reader changes a bookmark destination and downloads the PDF
- **THEN** the saved outline points to the selected page.

#### Scenario: Update the document panels

- **WHEN** a reader adds an attachment and hides a layer, then saves
- **THEN** the PDF contains the attachment and records the chosen default visibility.

### Requirement: Reading position per tab

The browser SHALL restore page, scroll offset and zoom when switching between open documents.

#### Scenario: Reading position per tab

- **WHEN** a reader returns to a scrolled and zoomed tab
- **THEN** the same location is visible without transferring page selections.

### Requirement: Region snapshots

The browser SHALL offer local PNG clipboard copying for a dragged page rectangle.

#### Scenario: Region snapshots

- **WHEN** clipboard access is unavailable
- **THEN** the selected region remains downloadable as PNG.

### Requirement: Measurements and guides

The browser SHALL show page coordinates, distance and temporary horizontal and vertical guides in selectable units.

#### Scenario: Measurements and guides

- **WHEN** a reader measures a span and zooms
- **THEN** the length and guide positions stay anchored to the page without editing it.
