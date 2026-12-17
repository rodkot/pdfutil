# document-workspace Specification

## Purpose

Let readers open multiple local documents, edit each independently and download the revision they see.

## Requirements

### Requirement: Document input and names

The workspace SHALL open PDFs from the file picker, drag and drop or clipboard, accept pasted images and base64 PDF text, and use the document tab name for downloads. A pending multi-file open SHALL respect explicit tab selections.

#### Scenario: Paste a PDF

- **WHEN** a reader pastes base64 PDF data outside a text input
- **THEN** the workspace opens the decoded PDF in a document tab.

#### Scenario: Rename and save

- **WHEN** a reader confirms a new name and downloads the document
- **THEN** the download uses the new PDF filename and the tab retains it after a session reload.

#### Scenario: Choose a file while another opens

- **WHEN** a reader selects the first document while a second is loading
- **THEN** the second opens in the background and the next edit targets the selected document.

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

### Requirement: Tool discovery and first use

The application SHALL expose tools through a searchable command palette, support Russian and English and light and dark themes, and make the introductory tour and release notes available from the interface.

#### Scenario: Run a tool by name

- **WHEN** a reader opens the palette and selects an available tool
- **THEN** the corresponding command runs for the current workspace.

#### Scenario: Skip and revisit the tour

- **WHEN** a first-time visitor skips the tour and reloads
- **THEN** the workspace opens directly and the visitor can replay the tour from the home screen.

#### Scenario: Read release notes

- **WHEN** a returning visitor opens a newer release
- **THEN** the application presents the release notes since the previous visit once.

### Requirement: Document tab closure

Closing the active document SHALL reset selection and position for the newly active tab. Closing a background document SHALL preserve the reader's position and selection in the active tab.

#### Scenario: Close a document with a selection

- **WHEN** a user selects pages in the active document and closes it
- **THEN** the newly active document opens at its first page with an empty selection.

#### Scenario: Close an unrelated tab

- **WHEN** a user closes a background tab while reading a selected page
- **THEN** the active page and selection are preserved.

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
