# Spec Delta

## MODIFIED Requirements

### Requirement: Document edit history

The workspace SHALL keep document edits in an ordered history per tab and support undo, redo and downloading the current revision. The saved indicator SHALL refer to the downloaded history branch and survive session restoration.

#### Scenario: Undo one rotation

- **WHEN** a reader rotates a selected page and then undoes the edit
- **THEN** the page returns to its previous orientation and redo restores the rotation.

#### Scenario: Edit after undo

- **WHEN** a reader undoes an operation and applies a different one
- **THEN** the earlier redo path is discarded for that document.

#### Scenario: Replace a downloaded edit

- **WHEN** a reader downloads a revision, undoes an edit, makes a different edit at the same history depth and reloads
- **THEN** the replacement revision is marked unsaved until it is downloaded.

#### Scenario: Redo the saved branch

- **WHEN** a reader undoes and redoes a downloaded revision without intervening edits
- **THEN** the restored revision is marked saved.

## ADDED Requirements

### Requirement: Document tab closure

Closing the active document SHALL reset selection and position for the newly active tab. Closing a background document SHALL preserve the reader's position and selection in the active tab.

#### Scenario: Close a document with a selection

- **WHEN** a user selects pages in the active document and closes it
- **THEN** the newly active document opens at its first page with an empty selection.

#### Scenario: Close an unrelated tab

- **WHEN** a user closes a background tab while reading a selected page
- **THEN** the active page and selection are preserved.
