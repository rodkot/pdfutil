# Working on PDFUtil

Use the project-pinned CLI from the repository root with `pnpm exec openspec`. Start with `openspec list --specs`, the affected canonical spec and its row in the [traceability index](openspec/traceability.md).

For a behavior change, continue the matching active change or propose a named change with delta requirements and scenarios. Implement its tasks, run the mapped tests, synchronize the evidence rows and archive the completed change. Use `OpenSpec: <change-id>` in each commit. Maintenance preserving a contract can use `OpenSpec: spec/<capability>`.

Run `pnpm spec:check` and verify the new commits with `pnpm spec:commits <base> HEAD`. The full workflow and OpenCode skill names are in the [contributor guide](CONTRIBUTING.md).
