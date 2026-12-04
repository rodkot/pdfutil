## Why

Selection, search results, comparison reports and the saved indicator can outlive the document or revision that produced them. This records the browser changes already in the working tree during OpenSpec adoption so they can be reviewed and committed under their own ID.

## What Changes

- Reset page position and selection when closing the active document and invalidate a discarded download checkpoint after branching edit history.
- Clear search hits on a query or source revision change, including late worker responses while the search panel is hidden.
- Clear comparison output when either input closes and retain it across filename changes and unrelated tab closures.

## Capabilities

### Modified Capabilities

- `document-workspace` covers tab closure and the saved indicator across undo, replacement edits and reload.
- `pdf-viewer` covers the lifetime of search highlights and asynchronous results.
- `document-comparison` covers the lifetime of comparison output and export availability.

## Impact

The affected browser stores are `apps/web/src/store/documents.ts`, `apps/web/src/store/search.ts` and `apps/web/src/compare/store.ts`. Session persistence carries the saved checkpoint using its existing numeric field. Implementation and regression tests are present as local edits, pending their own commit.
