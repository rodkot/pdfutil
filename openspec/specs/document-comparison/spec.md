# document-comparison Specification

## Purpose

Help reviewers locate and explain differences between two revisions without uploading them.

## Requirements

### Requirement: Text formatting and page alignment

The comparison SHALL align pages, classify word insertions, deletions and replacements across page boundaries, and identify formatting changes in otherwise equal text.

#### Scenario: Text flows onto another page

- **WHEN** identical words wrap onto different pages in a revised PDF
- **THEN** the word comparison preserves the unchanged sequence.

#### Scenario: Insert an appendix

- **WHEN** the revision adds a page between two matching pages
- **THEN** the comparison shows the inserted page and pairs the matching pages on either side.

### Requirement: Visual and structural differences

The comparison SHALL identify graphics changes separately from text, offer a pixel comparison including text, and compare objects and file structure across revisions.

#### Scenario: Compare a changed stamp

- **WHEN** aligned pages differ only in a stamp
- **THEN** the graphics comparison locates the changed region.

#### Scenario: Inspect document structure

- **WHEN** a user compares two PDFs with different properties or resources
- **THEN** the structure view lists added, removed or changed entries and their values.

### Requirement: Review and export differences

The reviewer SHALL be able to filter and navigate changes, see them side by side or overlaid, identify a stale comparison after an edit, and export an HTML report with document text escaped. Closing either input SHALL invalidate its report and pending work. A rename or unrelated tab closure SHALL preserve a completed comparison.

#### Scenario: Review an edited revision

- **WHEN** a user edits a compared document after results have been displayed
- **THEN** the UI marks the result stale and offers to recompute.

#### Scenario: Export document text

- **WHEN** a compared passage contains HTML markup and the reviewer exports the report
- **THEN** the passage is rendered as document text in the report.

#### Scenario: Replace a closed input

- **WHEN** either compared document closes and a different PDF with the same revision number becomes available
- **THEN** the old report and export are cleared until the replacement pair is compared.

#### Scenario: Rename an input

- **WHEN** a reader renames a compared document without editing its content
- **THEN** the comparison stays current and available for review.

#### Scenario: Close a third document

- **WHEN** a reader closes a tab outside the compared pair
- **THEN** the existing comparison remains available.

### Requirement: Original revision comparison

The browser SHALL compare the active document with its initial bytes in one command without adding a tab.

#### Scenario: Original revision comparison

- **WHEN** a user edits an unlocked PDF and requests the original comparison
- **THEN** the two revisions appear without losing edits or asking for the password again.

### Requirement: Comparison exclusions

The browser SHALL allow drawing and removing proportional rectangles on a preview for both documents across pages.

#### Scenario: Comparison exclusions

- **WHEN** the reviewer excludes a repeated header
- **THEN** word and visual changes there are omitted from the list, report and pixel counts while other changes remain.
