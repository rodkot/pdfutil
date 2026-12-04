# Spec Delta

## MODIFIED Requirements

### Requirement: Review and export differences

The reviewer SHALL be able to filter and navigate changes, see them side by side or overlaid, identify a stale comparison after an edit, and export an HTML report with document text escaped. Closing either input SHALL invalidate its report and pending work. A rename or unrelated tab closure SHALL preserve a completed comparison.

#### Scenario: Review an edited revision

- **WHEN** a user edits a compared document after results have been displayed
- **THEN** the UI marks the result stale and offers to recompute.

#### Scenario: Export document text

- **WHEN** a compared passage contains HTML markup and the reviewer exports the report
- **THEN** the passage is rendered as document text in the report.

#### Scenario: Replace a closed input

- **WHEN** either compared document closes and a different PDF with the same revision number becomes available
- **THEN** the old report and export are cleared until the replacement pair is compared.

#### Scenario: Rename an input

- **WHEN** a reader renames a compared document without editing its content
- **THEN** the comparison stays current and available for review.

#### Scenario: Close a third document

- **WHEN** a reader closes a tab outside the compared pair
- **THEN** the existing comparison remains available.
