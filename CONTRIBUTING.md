# Contributing

Thanks for your interest! The codebase is small, but its ground rules are
strict, because the tool is only useful if it is accurate.

## Setup

```
direnv allow   # or: nix develop --no-pure-eval (provides Node, pnpm, prettier)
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

The shell is a [devenv](https://devenv.sh) environment (flake-parts mode), so
every project task can also be run through devenv from inside the shell:

- `devenv tasks run <ns:name>` runs a task: the `app:*` equivalents of the
  pnpm commands above, plus `corpus:extract`, `fuzz:run`, `fuzz:typecheck`,
  and the `orgcheck:*` org-verification tasks. The JVM oracle's `oracle:*`
  tasks live in the `.#oracle` shell (see `oracle/README.md`). `flake.nix`
  lists every task.
- `devenv up` runs the Vite dev server as a managed process.
- `devenv test` runs the checks to pass before a PR: typecheck, lint, and
  test.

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

Run `pnpm typecheck && pnpm lint && pnpm test` (or `devenv test`) and
`pnpm format`. Keep PRs focused, and mention any VERIFICATION.md entries your
change touches.
