## Why

PDFUtil already has an implemented editor, a stateless API and acceptance tests. A contributor needs to find the contract for a change, the code that implements it and the tests and commits behind it.

## What Changes

- Record observable PDFUtil behavior at Git revision `814a75e` as the initial capability specs.
- Add the project-scoped OpenCode integration and pin the OpenSpec CLI in the pnpm workspace.
- Link each requirement to implementation and verification. Index the earlier commits using their existing identities.
- Validate specs, evidence and new commit references locally and in pull requests and pushes to main.

## Capabilities

### New Capabilities

- `document-workspace` covers opening, naming and editing documents in tabs and discovering tools.
- `pdf-viewer` covers rendering, search, navigation, bookmarks and document panels.
- `page-operations` covers page assembly, transfer, layout and numbering.
- `content-editing` covers editing text and images and applying redactions.
- `annotations-and-forms` covers comments, form fields and XFDF interchange.
- `document-comparison` covers text, appearance, structure and comparison reports.
- `document-inspection` covers PDF objects, resources, colour and accessibility checks.
- `pdfa-validation` covers read-only veraPDF checks and their presentation.
- `digital-signatures` covers PDF and CMS signatures, trust, handwriting and facsimiles.
- `conversion-and-batch` covers local exports, file transformations and ordered tool chains.
- `scan-processing` covers browser OCR, straightening scans and removing blank pages.
- `local-privacy` covers tab storage, network controls and offline use.
- `server-tools` covers the HTTP contract, temporary uploads and server processing.
- `deployment` covers the web/API topology, release images and deployment checks.
- `specification-workflow` covers change records, requirement evidence and commit references.

## Impact

The new dependency and checks run during development and CI. The product baseline comes from the existing browser code, Python service, deployment definitions and their checks. The initial archive provides a worked example for future changes.
