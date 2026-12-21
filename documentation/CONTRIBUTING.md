# Contributing to QueueLess

Use a short-lived branch for each module. Open the pull request (PR) **before** merging so the reviewer can inspect the proposed changes. The developer runs the commands and manages GitHub reviews and merges.

## Branches and pull request targets

The **compare** branch supplies the changes. The **base** branch receives them.

| Work | Compare branch | Base branch |
|---|---|---|
| Backend module | `feature/staff-invitations` | `backend` |
| Backend fix | `fix/duplicate-invitation` | `backend` |
| Backend documentation | `docs/registration-guide` | `backend` |
| Frontend module, once frontend work begins | `feature/customer-dashboard` | `frontend` |
| First backend submission or completed backend phase | `backend` | `main` |
| Completed frontend phase | `frontend` | `main` |

Keep `main` stable. Retain `backend` and, once created, `frontend` as integration branches. Start each topic branch from its intended base. Use lower-case names with a slash after the category and hyphens between words. Other examples include `feature/staff-acceptance`, `feature/queue-management` and `feature/token-generation`.

## Daily workflow

### 1. Start from the latest integration branch

Run commands from the QueueLess root. Check for unfinished work first. If the working tree contains unrelated changes, finish or safely set them aside before switching branches.

```sh
git status --short --branch
git switch backend
git pull --ff-only origin backend
git switch -c feature/staff-invitations
```

This example uses a future feature. Substitute the branch for your module. To resume an existing branch, use `git switch <branch>` without `-c`.

### 2. Make focused commits

Use `type(scope): summary` or `type: summary` when the change spans the project. Use a short imperative verb such as “add”, “fix” or “document”. Choose a scope such as `auth`, `api`, `invitations` or `backend`. Explain non-obvious reasons and compatibility implications in the commit body.

| Type | Purpose | Example subject |
|---|---|---|
| `feat` | New behaviour | `feat(auth): add current-user endpoint` |
| `fix` | Correct a defect | `fix(api): reject invalid organisation IDs` |
| `docs` | Documentation | `docs: document the GitHub review workflow` |
| `test` | Automated tests or API checks | `test(api): verify cross-organisation isolation` |
| `refactor` | Restructure without changing behaviour | `refactor(auth): share session cookie options` |
| `chore` | Repository maintenance | `chore: configure repository ignore rules` |
| `ci` | Continuous integration configuration | `ci: run backend tests on pull requests` |

Keep each commit coherent. Include supporting tests with the change when they are needed to keep the commit verifiable. Stage intended paths explicitly. For example, a documentation-only change can be reviewed as follows.

```sh
git add README.md documentation/CONTRIBUTING.md documentation/DEVELOPMENT.md documentation/reports/*.pdf
git diff --cached --stat
git diff --cached --check
git diff --cached -- README.md documentation/CONTRIBUTING.md documentation/DEVELOPMENT.md
git commit -m "docs: document Git and GitHub conventions"
```

Open the Word report separately to inspect binary changes. Update the README, development log and technical report after each module. Update the Postman collection and guide when the API changes.

**Before committing**, check that the index contains no real credentials, local environment files, database dumps, private Postman values or generated artefacts. Keep the lockfile and a sanitised `backend/.env.example`. Exclude `node_modules/`, coverage, build output, logs, editor settings, local tool directories and Office lock files.

```sh
git check-ignore -v backend/.env backend/node_modules/
git ls-files -- backend/.env backend/node_modules/
```

The second command should print nothing. Ignore rules cannot remove files already tracked. Stop if sensitive data appears. Remove it from the proposed changes and rotate any exposed credentials before publishing.

### 3. Verify and publish the topic branch

Run the checks relevant to the change. For backend work, follow the [test instructions](README.md#verify) and use a disposable replica set for integration tests. Record skipped cases separately. For organisation API changes, run the [Postman checks](../postman/README.md) too.

```sh
git status --short --branch
git log --oneline --graph --decorate --all
git diff --stat origin/backend...HEAD
git diff --check origin/backend...HEAD
git push -u origin feature/staff-invitations
```

Use the actual topic branch name. After the first push establishes its upstream, use `git push` for review fixes on the same branch.

### 4. Open and review the pull request

On GitHub, select **Pull requests → New pull request**. For the example above, set **base** to `backend` and **compare** to `feature/staff-invitations`. Check the direction and the full **Files changed** view. Use the commit subject convention for the PR title.

Copy this template into the description, replacing the prompts with results from the current change.

```markdown
## Summary
What problem does the change solve, and for whom?

## Changes
- Describe behaviour, affected endpoints and configuration changes.

## Testing
- List commands run, outcomes, skipped tests and manual checks.

## Security and data
- Explain permissions, tenant isolation, credential handling and migrations where relevant.

## Documentation
- List updated guides, report sections and Postman requests.

## Known limitations
- Record outstanding issues, deployment requirements and follow-up work.

## Related work
- Link the relevant issue or identify the roadmap phase and module.
```

Review the commit list, sensitive files, API compatibility and test evidence. Address feedback on the compare branch. Resolve conflicts there and repeat the affected checks. Follow any repository review rules and wait for required checks. Choose **Create a merge commit** to retain the individual commits and the PR boundary. If the repository disallows merge commits, follow its configured policy.

### 5. Synchronise after merging

After GitHub merges the topic PR, refresh the local base branch.

```sh
git switch backend
git pull --ff-only origin backend
```

You can delete the short-lived branch after verifying the merge. Keep the integration branch. At a completed phase, review the changes against `main`, then open a **new** PR with **base** `main` and **compare** `backend`.

```sh
git fetch origin
git log --oneline origin/main..origin/backend
git diff --stat origin/main...origin/backend
```

After that PR merges on GitHub, synchronise both branches. For a frontend release, substitute `frontend` for `backend`.

```sh
git switch main
git pull --ff-only origin main
git switch backend
git pull --ff-only origin backend
git merge --ff-only main
git push origin backend
```

The final two commands apply when the integration branch can fast-forward and direct updates are permitted. If histories have diverged or the branch is protected, inspect the differences and use a synchronisation PR from `main` into the integration branch. Avoid force-pushing shared history.

## First publication only

**Skip this section for an existing repository with published history.** Check the repository state, branch names, author identity and remote destination before initialising anything.

```sh
git --version
git config user.name
git config user.email
git status
git branch -a
git remote -v
```

For a genuinely new project, create an empty private GitHub repository named `QueueLess` without an automatically generated README, licence or ignore file. Review the local root `.gitignore` first. The following example assumes no existing local repository or remote. Replace YOUR_USERNAME with the intended GitHub owner.

```sh
git init -b main
git add .gitignore
git commit -m "chore: initialise repository and configure gitignore"
git remote add origin https://github.com/YOUR_USERNAME/QueueLess.git
git remote -v
git push -u origin main
git switch -c backend
```

The initial `main` commit contains only repository setup. Publish the application on `backend` first. For the initial QueueLess submission, group the work using these example subjects. Review the staged files before each commit.

1. `feat(backend): implement authentication and multi-tenant organisation management` for backend source, manifests and sanitised configuration.
2. `test(backend): add authentication and organisation isolation tests` for backend tests.
3. `test(api): add Postman collection for organisation management` for the collection and request guide.
4. `docs: document backend architecture, API usage and development progress` for the project guides, log and PDF reports.

After checking the first submission, run `git diff --stat main...backend` and `git push -u origin backend`. Open the initial `backend` → `main` PR with the title `feat(backend): implement authentication and multi-tenant organisation management`. Use the review and synchronisation steps above. A local merge into `main` before opening that PR can leave no changes to review.
