## ADDED Requirements

### Requirement: File size breakdown

The browser SHALL report the current PDF byte total and contributions from images, fonts, attachments, content and remaining data.

#### Scenario: File size breakdown

- **WHEN** a resource is shared across pages
- **THEN** its stored stream is counted once and the categories add to the total.
