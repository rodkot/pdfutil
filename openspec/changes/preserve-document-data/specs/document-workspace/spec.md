## MODIFIED Requirements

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
