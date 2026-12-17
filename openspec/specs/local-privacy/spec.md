# local-privacy Specification

## Purpose

Keep document contents under the reader's control during storage, offline operation and optional network processing.

## Requirements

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

### Requirement: Document network controls

The interface SHALL identify server tools and disclose the upload before submission. Browser-only mode SHALL block document uploads, signature timestamp requests and external font handoffs while allowing local tools.

#### Scenario: Choose server OCR

- **WHEN** the user selects server OCR with uploads enabled
- **THEN** the dialog identifies the transfer before the user submits the file.

#### Scenario: Enable browser-only mode

- **WHEN** the user selects browser-only mode and opens the palette
- **THEN** server OCR is unavailable, local OCR remains available and no document upload occurs.

### Requirement: Offline reading and recognition

The installed application SHALL reuse the cached app and PDF engine offline and cache same-origin OCR assets on use. The service worker SHALL exclude API responses and opened user documents from its caches.

#### Scenario: Reopen offline

- **WHEN** the app, PDF engine and needed OCR data have been loaded and the network disconnects
- **THEN** a user can reopen the app, render a local PDF and recognize text with the cached language data.

#### Scenario: Receive an API result

- **WHEN** a server tool returns a document
- **THEN** the response carries no-store and the service worker does not cache the API route.
