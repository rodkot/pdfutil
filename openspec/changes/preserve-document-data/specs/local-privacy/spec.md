## MODIFIED Requirements

### Requirement: Encrypted tab sessions

With persistence enabled, the workspace SHALL encrypt document bytes and edit history in IndexedDB using a key in the tab's sessionStorage, restore the same tab on reload and remove closed documents. It SHALL support memory-only use and erasing stored documents. Pasted Markdown SHALL be excluded from remembered tool settings, including settings from earlier versions.

#### Scenario: Reload a password-protected file

- **WHEN** a user reloads a tab containing a protected document with edits
- **THEN** the workspace asks for its password again and replays its edits after unlock.

#### Scenario: Open a separate tab

- **WHEN** another independently opened tab starts a session
- **THEN** it cannot restore the first tab's documents or decrypt its records with a different tab key.

#### Scenario: Use memory only

- **WHEN** the user disables persistence and opens a PDF
- **THEN** the document is usable in memory and its content is not saved for restoration.

#### Scenario: Convert private text

- **WHEN** a reader converts pasted Markdown with persistence disabled and reopens the tool in another tab
- **THEN** the input is empty and the shared settings contain no pasted content.
