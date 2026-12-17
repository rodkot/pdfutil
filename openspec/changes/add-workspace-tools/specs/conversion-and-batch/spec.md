## ADDED Requirements

### Requirement: Compression to a size limit

The browser SHALL try decreasing image quality settings locally and report the measured result without overwriting the source.

#### Scenario: Compression to a size limit

- **WHEN** the requested limit is unattainable
- **THEN** the user sees a warning and the smallest available size without a false success.

#### Scenario: Meet the limit on a protected image document

- **WHEN** the browser finds a smaller profile that meets the requested size
- **THEN** the exported file fits the limit and still requires its opening password.
