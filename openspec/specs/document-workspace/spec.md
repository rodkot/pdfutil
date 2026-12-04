# document-workspace Specification

## Purpose

Let readers open multiple local documents, edit each independently and download the revision they see.

## Requirements

### Requirement: Document input and names

The workspace SHALL open PDFs from the file picker, drag and drop or clipboard, accept pasted images and base64 PDF text, and use the document tab name for downloads.

#### Scenario: Paste a PDF

- **WHEN** a reader pastes base64 PDF data outside a text input
- **THEN** the workspace opens the decoded PDF in a document tab.

#### Scenario: Rename and save

- **WHEN** a reader confirms a new name and downloads the document
- **THEN** the download uses the new PDF filename and the tab retains it after a session reload.

### Requirement: Document edit history

The workspace SHALL keep document edits in an ordered history per tab and support undo, redo and downloading the current revision.

#### Scenario: Undo one rotation

- **WHEN** a reader rotates a selected page and then undoes the edit
- **THEN** the page returns to its previous orientation and redo restores the rotation.

#### Scenario: Edit after undo

- **WHEN** a reader undoes an operation and applies a different one
- **THEN** the earlier redo path is discarded for that document.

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
