PDF/A fixtures for validation tests:

- `verapdf-2b.xml`: veraPDF 1.28.2 output for the existing `tests/fixtures/sample.pdf`,
  with its local filename replaced by `sample.pdf`.
- `pdfa-2b.pdf`: a blank page generated locally using Ghostscript 10.06.0,
  `-dPDFA=2 -sDEVICE=pdfwrite -sColorConversionStrategy=RGB`, the standard
  `PDFA_def.ps` prefix with Ghostscript's `srgb.icc`, and `showpage`.
  Verified compliant with veraPDF 1.28.2. Contains no third-party document content.
