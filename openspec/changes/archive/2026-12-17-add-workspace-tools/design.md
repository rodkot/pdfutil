## Context

Existing worker handles PDF bytes, per-document operations and comparison. Commands use a shared registry.

## Goals / Non-Goals

Keep document data and analysis local. Preserve undo, privacy controls and ordinary compare behavior. No automatic deletions or guaranteed output size.

## Decisions

- Retain reading positions and page guides in memory only. Persist favorite identifiers separately. Replay a chosen history prefix.
- Reuse page rasters for clipboard copying and use point coordinates for measurements. Apply relative comparison masks to both revisions. Release temporary original handles with comparison inputs.
- Compare small page renders and offer candidate review. Account for encoded streams once. Try bounded compression profiles on independent copies.

## Risks / Trade-offs

Similar pages may differ in important details. Require manual review. A file with few images can exceed the budget. Keep the existing source and show actual sizes. Clipboard permissions vary, so offer PNG fallback.
