## ADDED Requirements

### Requirement: Revision navigation

The browser SHALL show past and redo steps and jump to any revision in one replay.

#### Scenario: Revision navigation

- **WHEN** a user jumps back two edits and makes a new edit
- **THEN** the discarded future is no longer available.

### Requirement: Favorite tools

The browser SHALL allow pinning and unpinning tools on the toolbar and store only tool identifiers.

#### Scenario: Favorite tools

- **WHEN** a user pins a tool and reloads
- **THEN** the tool remains accessible subject to the current document and privacy restrictions.
