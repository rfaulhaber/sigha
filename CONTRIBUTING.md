# Contributing

Thanks for your interest! The codebase is small, but its ground rules are
strict, because the tool is only useful if it is accurate.

## Setup

```
direnv allow   # or: nix develop (provides Node, pnpm, prettier)
pnpm install
```

| Command             | What it does                          |
| ------------------- | ------------------------------------- |
| `pnpm dev`          | Vite dev server                       |
| `pnpm test`         | unit, property, and conformance tests |
| `pnpm test:browser` | Playwright browser smoke tests        |
| `pnpm typecheck`    | `tsc --noEmit` (strict mode)          |
| `pnpm lint`         | ESLint                                |
| `pnpm format`       | Prettier                              |

Entering the shell installs pre-commit hooks that run the repo-pinned prettier and eslint on staged files. Other project tasks run directly from the repo root:

- `node --experimental-strip-types scripts/extract-corpus.ts` regenerates `corpus/salesforce-v2.json` from the vendored oracle tests; CI diffs the result for drift.
- `node oracle/fuzz/run.mjs --seed 1 --count 2500 --out fuzz-report.md` runs the WS4 differential fuzzer with the weekly CI job's defaults; `pnpm exec tsc --noEmit -p oracle/fuzz` typechecks it.
- `pnpm run <script>` inside `orgcheck/` drives the org-verification harness (see `orgcheck/README.md`).
- The JVM oracle has its own shell, `nix develop .#oracle` (see `oracle/README.md`).

## Ground rules

Read [CLAUDE.md](CLAUDE.md) (the project rulebook) and
[DESIGN.md](docs/DESIGN.md) before making substantial changes. In brief:

1. **Never guess Salesforce semantics.** Every behavioral claim (blank
   handling, rounding, case sensitivity, date edge cases) must be backed by
   the golden corpus, the formula-engine oracle, or an org-verified probe.
   See [CONFORMANCE.md](docs/CONFORMANCE.md) and
   [VERIFICATION.md](docs/VERIFICATION.md). Anything that can't be verified
   must refuse to simulate rather than approximate.
2. **The conformance number only moves up.** `src/engine/conformance.test.ts`
   locks a baseline, and a PR that lowers the pass rate fails CI.
3. **No IEEE floats in the evaluator.** All numeric math goes through
   `decimal.js`.
4. **Layering is strict.** Lower layers never import from higher ones. From
   lowest to highest: `syntax/`, `registry/`, `engine/`, `analysis/`,
   `features/`, `ui/`. `ui/` contains no Salesforce semantics.
5. **Comments in formulas are user data.** The parser preserves them and the
   formatter must reattach them; tests enforce this.
6. **User-facing strings live in `i18n/`.** Read `src/i18n/README.md` before
   adding copy or a locale.

## Common changes

- **Adding a function:** add a data entry in `src/registry/functions.ts` and
  golden tests. Add an implementation in `src/engine/builtins.ts` only if its
  semantics are corpus-verified; otherwise mark the entry
  `simulatable: false`. A consistency test checks that the registry and the
  engine agree.
- **Adding a formula context:** a data change in `src/registry/contexts.ts`.
- **Fixing semantics:** add the corpus row first, then make the code change
  that makes it pass.

## Before opening a PR

Run `pnpm typecheck && pnpm lint && pnpm test` and
`pnpm format`. Keep PRs focused, and mention any VERIFICATION.md entries your
change touches.
