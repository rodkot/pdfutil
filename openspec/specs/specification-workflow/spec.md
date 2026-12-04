# specification-workflow Specification

## Purpose

Make observable requirements, implementation evidence and the Git history of PDFUtil changes navigable from a checkout.

## Requirements

### Requirement: Change lifecycle

Contributors SHALL describe changes to observable behavior in a named OpenSpec change with a proposal, delta requirements and tasks, verify the implementation, and synchronize the accepted deltas into the canonical capability specs when archiving.

#### Scenario: Publish a completed change

- **WHEN** all implementation and verification tasks are complete and the contributor archives the validated change
- **THEN** the canonical specs contain the accepted requirements and the change artifacts are available in the dated archive.

### Requirement: Requirement evidence

Each canonical requirement SHALL have an entry linking its exact heading to repository files that implement it and tests or reproducible checks that verify it.

#### Scenario: Move an implementation file

- **WHEN** a mapped file is renamed without updating the evidence entry
- **THEN** the repository check reports the broken link.

#### Scenario: Add a requirement

- **WHEN** a canonical spec gains a requirement without an evidence row
- **THEN** the evidence check identifies the missing requirement.

### Requirement: Commit references

New non-merge commits SHALL carry an OpenSpec Git trailer identifying a change or an existing capability. The check SHALL use the staged tree locally and each commit's own tree in CI, recognizing the deleted proposal when a change is withdrawn. A maintenance commit citing capabilities directly SHALL cite a mapped capability for each evidence file it edits.

#### Scenario: Commit a proposal and then archive it

- **WHEN** one commit introduces a named change and a later commit moves it to the dated archive
- **THEN** the same change ID resolves in both commits.

#### Scenario: Reject an unrelated spec edit

- **WHEN** a commit changes a canonical spec without referencing a change containing its delta
- **THEN** the commit check reports the missing change reference.

#### Scenario: Reject an invalid reference

- **WHEN** a non-merge commit omits a trailer or cites an unknown target
- **THEN** the commit check fails and identifies the offending commit or message.

#### Scenario: Reject an unrelated maintenance reference

- **WHEN** a maintenance commit changes a mapped signing test and cites only an unrelated viewer capability
- **THEN** the check identifies the file and the capability to which it is mapped.
