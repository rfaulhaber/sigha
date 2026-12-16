# orgcheck/ — real-org verification harness

Answers `VERIFICATION.md`'s open questions by testing against a **real
Salesforce org**, which ranks highest in the trust order (`org-verified >
formula-engine oracle > formulon`, CONFORMANCE.md). The JVM oracle (`oracle/`)
shows what the open-source engine does; this harness shows what the _product_
does. That makes it the tiebreaker for contested points such as the `&&`/`==`
operators, `^` precedence and associativity, TextArea blank semantics, and
TEXT() renderings.

This is a development tool only. It never ships, and the app itself never
connects to an org.

## How it works

```
probes/*.json ──generate──▶ sfdx/force-app (one formula field per probe × blank mode,
      +                      TEXT() twins, typed input fields)  +  data-*.apex  +  plan.json
corpus/salesforce-v2.json
                ──collect──▶ staged deploys (rejections ARE verdicts)
                             → insert records → SOQL readback → results/org-run-<date>.json
                ──emit─────▶ corpus/org-verified.json (org-tier rows) + oracle-drift report
```

- **Probe manifests** (`probes/syntax.json`, `probes/semantics.json`): each
  probe records the _question_ it settles and, where results are contested, an
  `interpret` map from each observed value to a verdict. `corpusRefs`
  re-verify entire oracle corpus tests (every row, both blank modes) against
  the product.
- **Blank modes** deploy as two formula fields differing only in
  `formulaTreatBlanksAs` (`BlankAsZero` / `BlankAsBlank`). The
  `blank_mode_canary` probe validates this plumbing end-to-end before any other
  result is trusted.
- **TEXT() twins**: numeric/temporal results also deploy as `TEXT(expr)` text
  formulas. SOQL JSON loses precision and rendering on numbers; the twin
  captures the engine's own exact rendering as a string. Twins double as the
  TEXT()-format probes.
- **Records** are deduplicated by input-set and keyed by hash in `ProbeKey__c`;
  each probe row knows which record to read its formula field from.
- **Input fields are namespaced per corpus test** (`x<n>_…`): the same corpus
  field name is reused across tests with incompatible scales, and a Number(18)
  field has exactly one scale. Values that still can't be stored faithfully are
  dropped with a warning (generate.ts logs every drop), because Salesforce
  would round them without notice and corrupt the probe.
- **Save rejections are data.** `expectSaveError` probes ask whether the
  product accepts a construct at all (`&&`, `==`, `SUBSTR`, 2-arg `UPPER`,
  `foo:bar` identifiers…). Rejections are recorded in the results with their
  error message. For identifier probes, the _kind_ of message (syntax vs
  unknown-field) is the verdict. One invalid field makes the org discard
  **every** component in the same deploy, even with `--ignore-errors`, so
  collect deploys in rounds: record the rejections, drop them from the
  package, and retry until the deploy is clean. The expected-rejection probes
  deploy as their own batch so they can't take the main metadata down with
  them.

## Running the pass

One-time setup needs a free Developer Edition org and the bundled `sf` CLI:

1. Sign up: <https://developer.salesforce.com/signup> (free, no DevHub needed).
2. `pnpm install` in this directory (installs `@salesforce/cli` locally).
3. Authorize: `node_modules/.bin/sf org login device --alias formula-verify`
   (device flow: prints a code + URL, finish in any browser).

Then:

```
pnpm generate                          # manifests → sfdx metadata + data.apex + plan.json
pnpm collect -- --org formula-verify   # deploy + insert + read back → results/org-run-<date>.json
pnpm emit -- results/org-run-<date>.json   # → corpus/org-verified.json + drift report
```

`collect` accepts `--skip-deploy` (reuse `results/deploy-map.json`) and
`--skip-data` for fast re-reads. Re-running is idempotent: the deploy upserts
metadata, and the `data-*.apex` scripts reload all probe records. The scripts
are split into chunks to fit the execute-anonymous script-size limit, and the
first chunk deletes the existing records.

After a run: read the collect/emit summaries, update the corresponding
`VERIFICATION.md` entries (❓/🔬 → ✅ with the probe id as the golden-test
citation), and fix the evaluator/lexer against the new `org-verified.json`
rows.

## Caveats

- **Org timezone**: recorded in the results file. TEXT(datetime) is GMT-based
  so most probes are TZ-independent, but keep the org on GMT if possible for
  clean date renderings.
- **Numeric channel**: the raw formula-field value passes through the field's
  declared scale (display-boundary rounding — itself a probe) and JSON number
  parsing. Trust the TEXT() twin for exact values.
- **`#Error!` rows read as SOQL nulls** — the API does not distinguish a null
  result from an evaluation error. Telling them apart per context is the
  "div-by-zero surfacing" open question; the `divzero_*` / `iferror_*`
  probes plus UI observation settle it (check the record page for `#Error!` by
  hand for those probes).
- **Create vs update validation asymmetry**: flows and
  weblinks accept formula content lazily when the component is _created_ but
  validate fully on _update_. A first deploy of a fresh org can therefore
  produce false acceptances for those types — always confirm through a second
  (upsert) deploy before trusting them. Active flows also require `<scale>`
  on Number/Currency variables at update time.

## Per-context availability (`*-ctx` scripts)

The value probes ask what a formula evaluates to. The `*-ctx` scripts ask
whether a given **context's** compiler accepts a construct at all. Each probe
is one metadata component for one construct in one context: a validation rule,
workflow rule/field update, custom-field default value, Draft flow, global
quick action, weblink, email template, or approval process. Whether that
component deploys, together with the error message if it doesn't, is the
verdict:

```
src/registry/functions.ts (the one registry, 101 fns) + probes/contexts.json
        ──generate-ctx──▶ ctx-plan.json (metadata fragments + batches) + data-ctx.apex
        ──collect-ctx──▶ canary-gated staged deploys + DML runtime probes
                          → results/ctx-run-<date>.json
        ──emit-ctx─────▶ corpus/org-availability.json + registry drift report
```

- **Canary gating.** Each container gets two canaries: one that must deploy,
  and one calling a bogus function that must be _rejected_, which shows the
  container really compiles formulas. A container that accepts
  `FXBOGUSFN123(1)` validates nothing, so none of its acceptances count, and
  the whole container is reported as unverifiable instead of being encoded
  (rule 1 applied to the harness).
- **Rejection taxonomy.** `Unknown function X` or
  `may not be used in this type of formula` means unavailable.
  `Incorrect parameter type/number of parameters` means **available**: the
  compiler resolved the function and the probe's call was malformed, so fix
  the invocation override. Any other error is conclusive only for taint-free
  probes.
- **Taint tracking.** Field-capable containers pass typed input fields as
  arguments (no helper functions). Detached containers (default value, flow,
  quick action, email) use literals, and any helper they need, such as a
  `DATE(2026, 1, 1)` constructor, is recorded as taint. That way a rejection
  caused by a helper is never blamed on the construct under test.
- **Runtime probes.** Gated active validation rules + `Database.insert`
  (allOrNone=false) + the debug channel settle div-by-zero surfacing,
  IFERROR catching, AND/OR short-circuit, case sensitivity, and blank
  semantics inside validation rules. Flow-interview, workflow-field-update,
  and approval-process runtime channels work the same way
  (`probes/contexts.json`); VERIFICATION.md records each verdict.
  Error-capable probes get their own single-record objects (`FxErr*`) so an
  eagerly-evaluated error cannot poison neighboring probes.
- `--only <batchPrefix>` reruns a single container, and
  `--compose-only <batchId>` writes the package without deploying, for
  inspecting the XML.

`VERIFICATION.md` tracks the remaining open questions, and the staged probes
that would settle them, under "Open questions".
