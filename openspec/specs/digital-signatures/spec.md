# digital-signatures Specification

## Purpose

Let users sign and verify PDFs and CMS files while retaining custody of private keys and reusable signature images.

## Requirements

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

### Requirement: GOST keys file signatures and trust

The signing tools SHALL support GOST verification, signing with a supported key file or CryptoPro provider, attached and detached CMS file signatures, and certificate-chain checks against the device trust store.

#### Scenario: Sign with a token

- **WHEN** a user selects a certificate held by the CryptoPro provider
- **THEN** the provider signs the hash and retains the private key.

#### Scenario: Trust a chain

- **WHEN** a user adds the issuer root to the trust store and verifies a valid chain
- **THEN** the verifier identifies the trusted chain using local certificates.

#### Scenario: Verify a detached signature

- **WHEN** a user supplies a detached CMS signature and the matching original file
- **THEN** the tool checks the signature against those file bytes.

### Requirement: Handwriting and facsimiles

The editor SHALL let a user draw a signature in memory or explicitly save a reusable signature or seal to the local facsimile library. It SHALL place the chosen image on specified pages in one undoable stamp operation.

#### Scenario: Place a reusable seal

- **WHEN** a user selects a stored seal and places it on all pages
- **THEN** the saved pages contain the stamp and one undo removes the placement.

#### Scenario: Erase the library

- **WHEN** the user confirms erasing stored data
- **THEN** previously saved facsimiles disappear from the library.
