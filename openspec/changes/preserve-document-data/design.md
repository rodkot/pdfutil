# Design

## Context

Incremental PDF saves retain earlier bytes. A tab can remain mounted across document switches. Page indexes and names alone do not identify independent PDF objects or output files.

## Goals / Non-Goals

Cover all nine regressions without a new API or a change to ordinary signature verification. Preserve local processing and undo.

## Decisions

- Detect applied redactions throughout the operation log. Rewrite and garbage collect before signing or saving a redacted file. Discard obsolete signature values on the copy. Preserve incremental saves for ordinary signed edits.
- Scope marks to the current revision. Exclude Markdown from saved defaults and remove legacy values. Track user tab choices during asynchronous opens.
- Copy selected pages in the worker using a shared object map, rebind annotations, fields and destinations and isolate duplicate pages. Only remove source pages after successful insertion. Keep protected source passwords out of the operation log.
- Validate digit grouping and precision before converting spreadsheet cells to numbers. Separate intermediate Office files from unique output names.

## Risks / Trade-offs

A redacted copy loses earlier signatures. Explain this before confirmation. Internal links can only follow destinations present in the new file. Bound page copy work to the selected pages where possible. Verify output bytes, reloaded forms and actual worksheet cells.
