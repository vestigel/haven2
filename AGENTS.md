# Testing

GitHub Actions runs the full test suite and production build in
[`ci.yml`](.github/workflows/ci.yml). Leave routine runs to CI to save AI usage.
Review the diff and run lightweight checks such as `git diff --check` locally.
Run local tests or builds only when requested or needed to diagnose a specific
failure. Start with the smallest relevant check.

Keep adding or updating tests for behavior changes. Report which checks ran
locally and which are left to CI.
