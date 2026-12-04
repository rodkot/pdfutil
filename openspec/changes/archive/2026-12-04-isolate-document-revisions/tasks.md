## 1. Verify the working copy

- [x] 1.1 Check the document, search and comparison store changes against the proposed scenarios. The implementation and regression files are listed in the proposal and design.
- [x] 1.2 Run the web unit tests and the document-lifecycle, compare, rename and viewer Playwright suites against the working tree.

## 2. Integrate the application changes

- [x] 2.1 Review and commit the existing store and test edits with `OpenSpec: isolate-document-revisions`. Implementation and regression tests landed in `7d6e08e`.
- [x] 2.2 At archive time, update the corresponding rows in `openspec/traceability.md` with the committed evidence and run `pnpm spec:check`.

## Verification

- All 260 web unit tests and all 24 Playwright tests in the four suites listed above passed. The web TypeScript build passed.
- All 67 server tests passed, including the integrations with LibreOffice Writer, OCR and veraPDF 1.28.2. Ruff passed.
