## MODIFIED Requirements

### Requirement: Redaction review and removal

The editor SHALL let users review and remove pending marks for areas, text selections and search matches, then apply them to remove the marked PDF content with optional metadata removal. Redaction search results SHALL apply only to the original document, revision and query. Downloaded redactions SHALL remove previous file revisions.

#### Scenario: Apply reviewed marks

- **WHEN** a user marks two areas, removes one mark, applies redaction with metadata removal and downloads
- **THEN** text under the applied mark cannot be extracted, the unmarked text survives and document metadata is cleared.

#### Scenario: Search for sensitive text

- **WHEN** a user selects matches from a redaction search and applies them
- **THEN** the marked occurrences are absent from the saved page text.

#### Scenario: Change tabs before marking

- **WHEN** a reviewer searches one document and switches to another
- **THEN** the earlier results cannot add marks or text to the other document.

#### Scenario: Redact a signed document

- **WHEN** an editor confirms removal of marked text on a signed file
- **THEN** the editor is warned that prior signatures will be lost and the downloaded copy excludes the earlier signed bytes.
