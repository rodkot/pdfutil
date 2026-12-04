# annotations-and-forms Specification

## Purpose

Let users annotate pages, exchange comments and field values, and deliver editable or flattened forms.

## Requirements

### Requirement: Markup and threaded comments

The annotation tools SHALL support text markup, notes, text boxes, shapes, ink and stamps, allow moving or restyling marks and preserve threaded comments in the saved PDF.

#### Scenario: Reply to a highlight

- **WHEN** a reviewer highlights text, adds a comment and reply, then saves
- **THEN** the PDF retains the highlight and the reply is associated with its parent comment.

### Requirement: Form values and flattening

The form editor SHALL fill supported text, checkbox, radio and choice fields, honor read-only and length restrictions, import or export JSON values, reset forms, create fields and flatten them into page content.

#### Scenario: Round-trip field values

- **WHEN** a user exports field values, resets the form and imports the JSON
- **THEN** the original values reappear and the import can be undone as one operation.

#### Scenario: Flatten a filled form

- **WHEN** a user fills a newly created field and flattens the document
- **THEN** its appearance is visible on the page and the field is no longer interactive.

### Requirement: XFDF interchange

The editor SHALL export and import supported annotations, replies and field values as XFDF with a single undo step for an import.

#### Scenario: Move comments to another copy

- **WHEN** a reviewer exports annotations with replies and imports the XFDF into another copy of the PDF
- **THEN** the comments appear on their pages with their reply relationships intact.
