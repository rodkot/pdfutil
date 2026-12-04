# pdfa-validation Specification

## Purpose

Give users a read-only conformance report for a chosen PDF/A profile and make incomplete checks visible.

## Requirements

### Requirement: Profile validation and rule evidence

The validatePdfa tool SHALL run veraPDF for the selected profile, default to 2b, and return a JSON report distinguishing compliant, noncompliant and incomplete outcomes. A completed failure report SHALL identify failed rules and counts.

#### Scenario: Validate a false metadata claim

- **WHEN** a PDF declares PDF/A-2b but violates a rule and veraPDF completes its check
- **THEN** the result is noncompliant and the report identifies the failed rule.

#### Scenario: Validator cannot finish

- **WHEN** the executable is missing, times out or produces an incomplete report
- **THEN** the result is incomplete with a reason.

### Requirement: Report scope and consent

The inspector SHALL associate validation with the document revision and selected profile, display the reported rule details, and block validation uploads in browser-only mode.

#### Scenario: Change the validation input

- **WHEN** a user changes the document revision or profile after validation
- **THEN** the inspector asks for a new check before treating the report as current.

#### Scenario: Browser-only validation

- **WHEN** a user opens the PDF/A tab in browser-only mode
- **THEN** the validation action is disabled and the tool receives no upload.
