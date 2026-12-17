## Why

Nine reproduced failures can disclose redacted content, modify the wrong PDF, or lose data when assembling documents and exporting tables or files.

## What Changes

- Remove earlier revisions from redacted outputs even when signing. Keep pending search results local to one document revision.
- Keep pasted Markdown out of shared settings and respect tab selection during asynchronous file opening.
- Preserve unlocked page contents and interactive objects on transfer. Give duplicates independent page objects.
- Preserve date strings, version numbers and long identifiers in Excel and disambiguate Office output names.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- content-editing and digital-signatures cover redaction and signed exports.
- local-privacy and document-workspace cover browser storage and tab activation.
- page-operations covers duplication and page transfer.
- server-tools covers conversions.

## Impact

Browser worker, dialogs, session preferences, and server conversion code change. The API shape stays the same. Removing historical content invalidates prior signatures on the redacted copy. The user sees a warning before applying redactions.
