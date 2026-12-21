# Contributing to json-salvage

Thanks for helping! Every kind of contribution is welcome: bug reports, new test cases, docs, code.

## The most useful contribution: a real broken output

If a model gave you JSON that `json-salvage` could not repair (or repaired wrongly), open an issue
with the **exact** raw text (remove anything private), what you expected, and the model name.
Even better, add it as a test case in `test/repair.test.ts` — that is a perfect first PR.

## Development setup

Requirements: Node.js 20+ and npm.

```bash
git clone https://github.com/z00mggwp/json-salvage.git
cd json-salvage
npm install
npm test          # run tests once
npm run test:watch
npm run lint
npm run typecheck
npm run build
```

`npm run check` runs lint + typecheck + tests, the same as CI.

## Project layout

```
src/repair.ts   lenient parser and repair heuristics
src/schema.ts   built-in schema builder (s.*)
src/parse.ts    parse / safeParse / parseAsync + Standard Schema support
src/errors.ts   RepairError, ParseError, path formatting
test/           vitest test files
```

## Ground rules

- **No runtime dependencies.** Dev dependencies are fine.
- Every behaviour change needs a test. Bug fixes should start with a failing test.
- `repair()` must always return valid JSON or throw `RepairError` — never anything else.
  The fuzz test in `test/repair.test.ts` checks this.
- Valid JSON input must come back unchanged.
- Keep the public API small. Discuss new options or exports in an issue first.

## Pull requests

1. Fork, then create a branch: `git checkout -b fix/short-description`.
2. Make your change with tests; run `npm run check`.
3. Add a line under `## [Unreleased]` in `CHANGELOG.md`.
4. Use a clear title, ideally in [Conventional Commits](https://www.conventionalcommits.org) style
   (`fix: handle ...`, `feat: add ...`, `docs: ...`).
5. Open the PR and fill in the template. A maintainer will review within a few days.

## Releases (maintainers)

We follow [Semantic Versioning](https://semver.org). To release:

1. Move `Unreleased` entries in `CHANGELOG.md` under a new version heading.
2. `npm version patch|minor|major` (creates the commit and the `vX.Y.Z` tag).
3. `git push --follow-tags` — the release workflow publishes to npm with provenance.

## Code of Conduct

This project follows the [Code of Conduct](CODE_OF_CONDUCT.md). By participating you agree to uphold it.
