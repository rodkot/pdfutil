# Tasks

## 1. Browser privacy and workspace

- [x] 1.1 Rewrite redacted revisions in engine/worker.ts and sign/prepare.ts and test both operation orders in sign.spec.ts.
- [x] 1.2 Invalidate matches in redact/RedactView.tsx and cover switching in redact.spec.ts.
- [x] 1.3 Remove pasted content from dialogs/ClientToolDialog.tsx settings and verify with session.spec.ts.
- [x] 1.4 Honor tab selections in store/documents.ts and reproduce delayed opens in documents.test.ts.

## 2. Page assembly

- [x] 2.1 Isolate duplicate objects in engine/ops.ts and verify in ops.test.ts.
- [x] 2.2 Transfer unlocked pages via dialogs/specs.ts and test move and replay in pages-transfer.spec.ts.
- [x] 2.3 Preserve interactive objects through engine/ops.ts and test round trips in ops.test.ts and pages-transfer.spec.ts.

## 3. Server conversions

- [x] 3.1 Validate numeric cells in tools/convert.py and verify exported Excel values in test_tools.py.
- [x] 3.2 Isolate Office results in tools/convert.py and check ZIP names and contents in test_api.py.

## 4. Verification

- [x] 4.1 Run mapped tests and update openspec/traceability.md with the verified evidence.
