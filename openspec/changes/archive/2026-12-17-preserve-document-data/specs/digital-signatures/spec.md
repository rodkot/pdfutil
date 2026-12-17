## MODIFIED Requirements

### Requirement: Incremental PDF signing and verification

The signing tool SHALL create visible or invisible PAdES signatures using local RSA or ECDSA PKCS#12 keys, append signatures incrementally, verify document integrity and coverage, and optionally request an RFC 3161 timestamp through the relay. After redaction the signing tool SHALL start from a rewritten copy without previous revisions or obsolete signatures.

#### Scenario: Add a second signature

- **WHEN** a signer signs a PDF that already contains a valid signature
- **THEN** both signed revisions can be verified and the earlier signed byte range is preserved.

#### Scenario: Change signed bytes

- **WHEN** the verifier examines a file whose signed byte range was modified
- **THEN** it reports failed integrity.

#### Scenario: Request a timestamp

- **WHEN** a signer selects a timestamp and network use is allowed
- **THEN** the relay forwards the timestamp request containing the imprint and returns the authority response.

#### Scenario: Sign after removing data

- **WHEN** a signer applies redactions and signs in the same tab
- **THEN** the new signature verifies and the signed bytes exclude the original revision.
