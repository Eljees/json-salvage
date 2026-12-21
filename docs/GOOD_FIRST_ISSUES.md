# Good first issue drafts

Copy each block into a new GitHub issue with the labels shown. Keep the scope small and the
acceptance criteria concrete — that is what makes first-time contributors finish a PR.

With the GitHub CLI: `gh issue create --title "<title>" --label "good first issue,<label>" --body-file <file>`

---

## 1. Repair Python-style tuples `(1, 2)` into arrays

**Labels:** `good first issue`, `enhancement`, `repair`

Some models (especially when asked for Python-like output) return `{"point": (1, 2)}`.

- [ ] In `src/repair.ts`, treat `(` … `)` in value position like `[` … `]`
- [ ] Add tests in `test/repair.test.ts` (normal, nested, truncated `(1, 2`)
- [ ] Make sure strings like `"(not a tuple)"` are untouched

## 2. Support `#` line comments

**Labels:** `good first issue`, `enhancement`, `repair`

YAML/Python habits produce `{"a": 1, # comment\n "b": 2}`. Extend `skipWs()` to skip `#` comments
**only in whitespace position** (never inside strings). Add tests, including `{"color": "#fff"}` which must stay unchanged.

## 3. Hex and underscore numbers: `0xFF`, `1_000`

**Labels:** `good first issue`, `enhancement`, `repair`

`parseNumber()` currently turns `0xFF` into the string `"0xFF"`. Convert hex literals and numeric
separators (`1_000_000`) into numbers. Add tests.

## 4. Benchmark script

**Labels:** `good first issue`, `performance`

Add `bench/repair.bench.ts` using `vitest bench` that measures `repair()` on: valid 1 MB JSON,
fenced JSON, truncated JSON, and JSON with 1,000 single-quoted keys. Add an `npm run bench` script
and a short "Performance" section to the README with your numbers.

## 5. Real-world corpus tests

**Labels:** `good first issue`, `tests`, `help wanted`

Create `test/fixtures/*.txt` with real broken outputs from different models (no private data!)
and a test that runs `repair()` on each file and compares with `*.expected.json`. One PR per
few fixtures is fine — this issue can be picked up by many people.

## 6. `s.date()` schema (ISO-8601 strings → `Date`)

**Labels:** `good first issue`, `enhancement`, `schema`

Add `s.date()` that accepts ISO-8601 strings (and `Date` objects) and outputs a `Date`.
Invalid dates must produce `expected ISO date string, received "..."`. Document it in the README.

## 7. `s.tuple([a, b])` schema

**Labels:** `good first issue`, `enhancement`, `schema`

Fixed-length arrays with per-position schemas and correct type inference
(`Infer<typeof s.tuple([s.string(), s.number()])>` → `[string, number]`).

## 8. Examples folder

**Labels:** `good first issue`, `documentation`

Add `examples/` with small runnable scripts: Anthropic SDK, OpenAI SDK, Vercel AI SDK and
a retry loop using `toFeedback()`. Each example should run with `npx tsx examples/<file>.ts`
(an API key can be read from env; mock the call when the key is missing).

## 9. Python port (`json-salvage` on PyPI)

**Labels:** `help wanted`, `python`, `big`

Port `repair()` / `repair_detailed()` to Python with zero dependencies, reusing the same test
table (export the cases from `test/repair.test.ts` to `test/cases.json` first — that alone is a
good first PR). Schema validation can integrate with Pydantic as an optional extra.

## 10. Translate the README

**Labels:** `good first issue`, `documentation`

Add `docs/README.<lang>.md` (e.g. `tr`, `es`, `pt-BR`, `zh-CN`) and link it at the top of the README.
