---
paths:
  - "scripts/community/**"
  - "scripts/community/templates/**/.github/**"
  - "scripts/audit/**"
  - ".github/**"
  - "docs/release-*.md"
  - "{CONTRIBUTING,SECURITY,CODE_OF_CONDUCT}.md"
  - "scripts/ci.test.mjs"
---

## Going public

- `scripts/community/` holds the security and community files of MOLDA and of the toolkits' repositories.
  `apply.mjs` writes them from its templates, and `workflows.test.mjs` holds what each repository's workflows and files
  must be: read-only by default, no `pull_request_target`, `workflow_run` or secret but `GITHUB_TOKEN`, every action
  pinned by its commit, `ci.yml` runnable by hand, an engine's image pushed only by `image.yml`, which starts by hand
  alone, no job's token writing but `image.yml`'s (packages) and `pages.yml`'s (pages), `permissions` written only in the
  plain block form that the test reads, and a toolkit's `site/` published to GitHub Pages as it is, by `templates/pages/`
  (written only where `site/index.html` is), at the address `repos.json` names as its `pages`.
  For a toolkit it is run on that repository's folder: `node scripts/community/workflows.test.mjs <folder>`.
  A toolkit with no engine (no `engine/pyproject.toml`; torno, pino, limite and tunel keep their rules by name) has no
  `image.yml`, no `macos.yml` and no step for an engine, and its `CONTRIBUTING.md` asks for no engine's tests.
  Change a template and apply it again, a Dependabot bump of a workflow too. A toolkit's own templates are in
  `templates/<id>/`: its `macos.yml`, which installs the programs the manual has a Mac's person install and runs its real
  script (tunel has none: it is not run on a Mac). No `macos.yml`, MOLDA's or a toolkit's, is a required check. `settings.sh` sets a repository's GitHub
  settings, approval for every outside contributor's workflow runs among them, and is the maintainer's to run.
- `scripts/audit/` has the audit, `public-candidate.sh` (a one-commit repository of a ref without the plans, which
  writes no file and refuses a ref whose toolkits lock is not the empty one, then the audit of it) and `plans-repo.sh`.
  Neither pushes anything.
  `no-plans.test.mjs` holds that nothing in the tree needs a plan, and holds the root to `workflows.test.mjs`.
- The versions of the root's and `host/`'s `package.json`, the site's `VERSION` and the release notes
  (`docs/release-<version>.md`) go up together (`scripts/ci.test.mjs`).
