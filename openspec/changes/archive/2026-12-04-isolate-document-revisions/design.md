## Context

Closing an active PDF can select a different document. Search and comparison run asynchronously and their views can be unmounted. A filename change updates a tab without changing PDF bytes.

## Decisions

- Reset navigation state in the document store when the active document closes. Keep the saved checkpoint on an ordinary undo/redo path. Invalidate it when a new edit discards the branch that contained the downloaded revision. Persist the checkpoint alongside history.
- Track search ownership in the store. Invalidate old hits and pending results on changes to the query, active document or content revision. Preserve the query so it can be run again.
- Observe removal of comparison inputs in the store. Cancel the worker request, clear output and retain the surviving input. Keep the content version stable on rename.

## Verification

Unit coverage in the working tree is in `apps/web/src/store/documents.test.ts`, `apps/web/src/store/search.test.ts` and `apps/web/src/compare/store.test.ts`. Browser scenarios in `apps/web/e2e/document-lifecycle.spec.ts` and `apps/web/e2e/compare.spec.ts` cover hidden panels, closing either input and restoring a replaced saved revision after reload.
