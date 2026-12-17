## ADDED Requirements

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
