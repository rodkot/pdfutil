## Context

The repository combines a pnpm web workspace, Python service and Ansible deployment. Its historical commits predate OpenSpec. A requirement can cross those boundaries, as PDF/A validation does.

## Decisions

- Use the built-in spec-driven schema and capability directories. Introduce the baseline as ADDED deltas so the standard archive command produces the canonical specs.
- Keep a Markdown evidence table outside the generated spec files. Each row links an individual requirement heading, implementation files and tests or deployment checks. Files can serve multiple requirements. Relative links also support offline browsing.
- Use Git trailers. A change ID survives the move into the dated archive. A maintenance commit that preserves a contract may cite the existing capability directly. Record older commit SHAs retrospectively at the relevant requirements.
- Check staged paths in the commit hook and the tree of each incoming commit in CI. This lets a proposal be committed before implementation and keeps earlier references valid when a change is archived or a capability is later retired.
- Install the CLI as a root development dependency, and keep OpenCode's generated skills in the repository so contributors share the same workflow.

## Verification

Validate the active change, archive it with the CLI and validate the resulting specs. Exercise valid and invalid links and trailers in a temporary Git repository, including a multi-commit range that crosses an archive. Verify the two adoption commits against their own trees.
