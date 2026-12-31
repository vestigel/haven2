# Before any repository work

Every new agent must run `git fetch origin main` as its first repository action.
Complete the following sync before inspecting project files, editing, or testing.
Check `git status --short --branch`. If the working tree is clean, run
`git merge --ff-only origin/main` on the task branch. Verify that
`git merge-base --is-ancestor origin/main HEAD` exits with status 0 before
starting work. If you cannot fetch or safely include the latest commit,
preserve existing work and report the blocker.

# Protect SQLite data

Never wipe a SQLite table in any environment unless the user explicitly
requests the wipe and then confirms it. Before proceeding, name the environment,
database and affected tables, explain what data will be lost, and wait for the
user's separate confirmation. Proceed only within the confirmed scope.

This rule covers dropping or emptying tables, deleting or replacing database
files, resetting Durable Object storage, and running scripts or migrations
that would erase table contents.

# Testing

GitHub Actions runs the full test suite and production build in
[`ci.yml`](.github/workflows/ci.yml). Leave routine runs to CI to save AI usage.
Review the diff and run lightweight checks such as `git diff --check` locally.
Run local tests or builds only when requested or needed to diagnose a specific
failure. Start with the smallest relevant check.

Keep adding or updating tests for behavior changes. Report which checks ran
locally and which are left to CI.
