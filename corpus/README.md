# corpus/

The golden conformance corpus described in DESIGN §10 and CONFORMANCE.md. The
evaluator is measured against it, and its pass rate is the conformance number.
The rows are plain data, independent of this implementation's language.

## Files

- `sources/formulaTestV2.xml`: Salesforce's own `salesforce/formula-engine`
  test corpus (BSD-3-Clause; see `/NOTICE`), vendored verbatim so corpus
  generation is reproducible.
- `salesforce-v2.json`: the generated golden rows, each
  `(formula, dataType, fields, blankMode, expected)`. **Generated; do not edit
  by hand.**

## Regenerate

```
node scripts/extract-corpus.ts
```

Each Salesforce `testData` row yields two rows, one per blank mode. They come
from the Java execution paths `formula` (blank-as-zero) and `formulaNullAsNull`
(blank-as-blank), which are the paths that handle division by zero faithfully
(see CONFORMANCE.md).

## Trust order

`org-verified > formula-engine oracle > formulon` (CONFORMANCE.md). Rows here are
oracle-tier. Expected values are the oracle's raw Java rendering. The
comparator (`src/engine/conformance.ts`) normalizes them per type and
quarantines rows it can't yet compare faithfully (dates, ambiguous text), so
those rows don't inflate the conformance number.
