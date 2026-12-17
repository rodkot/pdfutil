## ADDED Requirements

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
