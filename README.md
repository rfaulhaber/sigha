# Sigha

**Debug Salesforce formulas in your browser. Nothing leaves the page.**

**[sigha.app](https://sigha.app)**

_Sigha_ (صيغة) is Arabic for "formula."

Paste or write a Salesforce formula to get:

- **Syntax and error highlighting** with error recovery: a broken formula
  still parses, and each problem is marked where it occurs.
- **Simulation.** Sigha finds the fields your formula references, lets you
  enter values and types for them, and computes the result. A toggle switches
  between the org settings "treat blank fields as zeroes" and "treat blank
  fields as blanks."
- **Boolean simplification**, with a log of each rewrite step. Every rewrite
  holds under Salesforce's blank semantics, which are _not_ classical boolean
  algebra.
- **Formatting** that never changes what the formula does and keeps your
  `/* comments */`. Formatting a formatted formula changes nothing.
- **Linting** for style problems and fragile constructs.
- **Shareable permalinks**, which compress the formula and its inputs into
  the URL hash.

## Accuracy first

A wrong simulated answer is worse than none. When a formula uses something
the evaluator can't simulate faithfully, it stops with an explicit
`unsupported` error instead of guessing.

Behavior is checked two ways. Salesforce's own open-source
[formula-engine](https://github.com/salesforce/formula-engine) serves as an
oracle, and **100%** of 6,312 comparable corpus cases pass against it. A real
Salesforce org is the second check, and **100%** of 664 comparable
org-verified rows pass. CI locks both suites at 100%, so any future failing
row has to be investigated and resolved rather than accepted into the
baseline. See [CONFORMANCE.md](docs/CONFORMANCE.md) for how the oracle
pipeline works and [VERIFICATION.md](docs/VERIFICATION.md) for the
verification status of each behavior.

Numeric math uses [decimal.js](https://github.com/MikeMcl/decimal.js) to match
Salesforce's decimal model: `0.1 + 0.2` equals `0.3`, and `ROUND(2.5)` is `3`.

## Privacy

Sigha has no server. Parsing, analysis, and simulation all run in your
browser tab. Formula text leaves the editor only when you click "Copy link",
and then only into the URL hash. No analytics events contain formula text.

## Development

Requires [pnpm](https://pnpm.io) and a recent Node. The repo also includes a
Nix flake with the full dev environment; enter it with `direnv allow` or
`nix develop --no-pure-eval`.

```
pnpm install
pnpm dev          # Vite dev server
pnpm test         # unit + conformance tests
pnpm test:browser # browser smoke tests (Playwright)
pnpm build        # static production build
```

`pnpm build` produces static files that any static host can serve.

## Architecture

Every feature (highlighting, diagnostics, autocomplete, hover, evaluation,
simplification, formatting, linting) works from the same typed AST and the
same declarative function registry. Each layer imports only from the layers
below it:

```
ui/            React + CodeMirror 6
features/      simplifier, formatter, linter, field extraction
analysis/      type checker, context validation
engine/        evaluator + value domain (decimal.js)
registry/      function metadata + formula-context configs
syntax/        lexer, parser (recursive descent + Pratt), AST
i18n/, theme/  strings and branding (leaf modules)
```

[DESIGN.md](docs/DESIGN.md) is the full design document, and
[CONTRIBUTING.md](CONTRIBUTING.md) covers the ground rules for changes.

## License

[MIT](LICENSE). Portions are derived from
[formulon](https://github.com/leifg/formulon) (MIT), and test data comes from
[salesforce/formula-engine](https://github.com/salesforce/formula-engine)
(BSD-3-Clause). See [NOTICE](NOTICE).

Salesforce is a trademark of Salesforce, Inc. This project is an independent
open-source tool and is not affiliated with, endorsed by, or sponsored by
Salesforce.
