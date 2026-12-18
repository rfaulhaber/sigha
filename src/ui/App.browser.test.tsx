import { expect, test, beforeEach, afterEach, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-react";
import { App } from "./App.tsx";

/**
 * Runtime smoke tests: these exercise the CodeMirror integration in a real
 * browser — the seam the node unit suite structurally can't reach (editor
 * mount, decoration rendering, live diagnostics). Formula correctness is not
 * tested here; that lives in the fast lexer/parser suites.
 */

let consoleErrors: string[] = [];
let restore: (() => void) | undefined;

beforeEach(() => {
  // A permalink hash left over from a previous test would seed the app.
  window.history.replaceState(
    null,
    "",
    window.location.pathname + window.location.search,
  );
  consoleErrors = [];
  const spy = vi
    .spyOn(console, "error")
    .mockImplementation((...args: unknown[]) => {
      consoleErrors.push(args.map(String).join(" "));
    });
  restore = () => spy.mockRestore();
});

afterEach(() => {
  restore?.();
});

async function typeFormula(
  container: HTMLElement,
  text: string,
): Promise<void> {
  const content = container.querySelector<HTMLElement>(".cm-content")!;
  await userEvent.click(content);
  // ControlOrMeta: select-all is Cmd+A on macOS, Ctrl+A elsewhere.
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}{Delete}");
  await userEvent.type(content, text);
}

test("mounts the CodeMirror editor with the sample formula highlighted", async () => {
  const screen = await render(<App />);

  await expect
    .poll(() => screen.container.querySelector(".cm-content"))
    .toBeTruthy();
  // Token-driven highlighting produced classed spans (the lexer ran end to end).
  await expect
    .poll(
      () =>
        screen.container.querySelectorAll(".cm-sf-keyword, .cm-sf-field")
          .length,
    )
    .toBeGreaterThan(0);
});

test("shows a clean Problems panel for a valid formula", async () => {
  const screen = await render(<App />);
  await expect
    .element(screen.getByText("Parses correctly."))
    .toBeInTheDocument();
});

test("surfaces positioned diagnostics for a broken formula", async () => {
  const screen = await render(<App />);
  await expect
    .poll(() => screen.container.querySelector(".cm-content"))
    .toBeTruthy();

  await typeFormula(screen.container, "IF(a,");

  // Problems panel (fed synchronously from parse) reports the recovery diagnostic.
  await expect
    .element(screen.getByText(/Expected .* to close the function call/))
    .toBeInTheDocument();
  // And the linter renders a squiggle in the editor.
  await expect
    .poll(() => screen.container.querySelectorAll(".cm-lintRange").length)
    .toBeGreaterThan(0);
});

test("re-checks against the selected context", async () => {
  const screen = await render(<App />);
  // The sample returns Number; a validation rule must return Boolean.
  await screen
    .getByRole("combobox", { name: "Context" })
    .selectOptions("validation_rule");
  await expect
    .element(screen.getByText(/must return Boolean/))
    .toBeInTheDocument();
});

test("offers registry-driven autocomplete", async () => {
  const screen = await render(<App />);
  await expect
    .poll(() => screen.container.querySelector(".cm-content"))
    .toBeTruthy();

  await typeFormula(screen.container, "ISB");
  await userEvent.keyboard("{Control>} {/Control}"); // Ctrl-Space opens completions

  await expect
    .poll(
      () =>
        screen.container.ownerDocument.querySelector(".cm-tooltip-autocomplete")
          ?.textContent ?? "",
    )
    .toContain("ISBLANK");
});

test("simulates the formula live from field inputs", async () => {
  const screen = await render(<App />);
  await expect.element(screen.getByText("Simulate")).toBeInTheDocument();

  // The sample's fields in extraction order: Discount__c, then Amount. With a
  // non-blank discount the result is mode-independent: 200 * (1 - 0.25) = 150.
  await expect
    .poll(
      () =>
        screen.container.querySelectorAll('input[placeholder="value"]').length,
    )
    .toBe(2);
  const [discountInput, amountInput] = Array.from(
    screen.container.querySelectorAll<HTMLInputElement>(
      'input[placeholder="value"]',
    ),
  );
  await userEvent.fill(discountInput!, "0.25");
  await userEvent.fill(amountInput!, "200");

  // The route lists every sub-expression's value, 150 included; only the
  // result readout is the answer.
  await expect
    .poll(() => screen.container.querySelector(".readout")?.textContent)
    .toBe("150");
});

test("shows a sub-expression trace with the skipped branch marked not evaluated", async () => {
  const screen = await render(<App />);
  await expect
    .poll(() => screen.container.querySelector(".cm-content"))
    .toBeTruthy();

  await typeFormula(screen.container, "IF(AND(foo, bar), baz + 13, quux + 14)");

  // Fields extracted in source order: foo, bar infer Boolean (AND's
  // arguments); baz, quux infer Number (arithmetic operands).
  await expect
    .poll(
      () =>
        screen.container.querySelectorAll('input[placeholder="value"]').length,
    )
    .toBe(2);
  const [bazInput, quuxInput] = Array.from(
    screen.container.querySelectorAll<HTMLInputElement>(
      'input[placeholder="value"]',
    ),
  );
  await userEvent.fill(bazInput!, "5");
  await userEvent.fill(quuxInput!, "100");

  // foo/bar default to FALSE, so AND(foo, bar) short-circuits to FALSE and IF
  // takes the else branch: quux + 14 = 114.
  await expect
    .poll(() => screen.container.querySelector(".readout")?.textContent)
    .toBe("114");

  // The route is open without being asked for.
  expect(
    screen.container.querySelector("details.route")?.hasAttribute("open"),
  ).toBe(true);

  const rowValue = (snippet: string): string | null | undefined =>
    Array.from(screen.container.querySelectorAll(".route code"))
      .find((code) => code.textContent === snippet)
      ?.closest(".route__row")
      ?.querySelector(".route__value")?.textContent;

  // The taken branch is traced with its computed value...
  expect(rowValue("quux + 14")).toBe("114");
  // ...and the branch IF skipped over — never evaluated — is marked as such.
  expect(rowValue("baz + 13")).toBe("not evaluated");
  // A skipped branch is one row: what lies inside it has none.
  expect(rowValue("baz")).toBeUndefined();
});

test("shows a traced intermediate value rounded to the 32-place display scale", async () => {
  const screen = await render(<App />);
  await expect
    .poll(() => screen.container.querySelector(".cm-content"))
    .toBeTruthy();

  await typeFormula(screen.container, "1 / 3 + 1");

  const rowValue = (snippet: string): string | null | undefined =>
    Array.from(screen.container.querySelectorAll(".route code"))
      .find((code) => code.textContent === snippet)
      ?.closest(".route__row")
      ?.querySelector(".route__value")?.textContent;

  // decimal.js carries 1 / 3 at 40-significant-figure precision internally
  // (value.ts); the trace keeps that raw, but the Steps row must render it
  // materialized to Salesforce's 32-place display scale, same as the final
  // result — not the longer raw form.
  await expect.poll(() => rowValue("1 / 3")).toBe(`0.${"3".repeat(32)}`);
});

test("truncates a long snippet containing an astral character without corrupting it", async () => {
  const screen = await render(<App />);
  await expect
    .poll(() => screen.container.querySelector(".cm-content"))
    .toBeTruthy();

  // Long enough either side of the emoji (an astral character — a UTF-16
  // surrogate pair) that the row's snippet, well past snippet.ts's 60-char
  // budget, gets middle-truncated. snippet.test.ts pins the exact cut-point
  // math; this just confirms the real editor → trace → render path agrees.
  const filler = "x".repeat(40);
  await typeFormula(screen.container, `"${filler}🎉${filler}" & "y"`);

  const snippets = Array.from(
    screen.container.querySelectorAll(".route code"),
  ).map((code) => code.textContent ?? "");
  expect(snippets.length).toBeGreaterThan(0);
  // A lone surrogate is invalid UTF-16 and renders as U+FFFD; none of the
  // truncated snippets may contain one.
  expect(snippets.some((s) => s.includes("�"))).toBe(false);
});

test("folds consecutive skipped siblings into one row and unfolds them on request", async () => {
  const screen = await render(<App />);
  await expect
    .poll(() => screen.container.querySelector(".cm-content"))
    .toBeTruthy();

  // Boolean fields default to FALSE, so AND stops at foo and the other two
  // arguments are skipped.
  await typeFormula(screen.container, "AND(foo, bar, baz)");

  const snippets = (): (string | null)[] =>
    Array.from(screen.container.querySelectorAll(".route code")).map(
      (code) => code.textContent,
    );
  await expect
    .poll(snippets)
    .toEqual(["AND(foo, bar, baz)", "foo", "bar and 1 more"]);

  await userEvent.click(
    screen.getByRole("button", { name: "Show 2 skipped expressions" }),
  );
  await expect
    .poll(snippets)
    .toEqual(["AND(foo, bar, baz)", "foo", "bar", "baz"]);

  await userEvent.click(
    screen.getByRole("button", { name: "Hide 2 skipped expressions" }),
  );
  await expect
    .poll(snippets)
    .toEqual(["AND(foo, bar, baz)", "foo", "bar and 1 more"]);
});

test("test suite rows report live pass/fail and update when the formula changes", async () => {
  const screen = await render(<App />);
  await expect
    .poll(() => screen.container.querySelector(".cm-content"))
    .toBeTruthy();

  await typeFormula(screen.container, "Amount__c > 100");
  await expect
    .poll(() => screen.container.textContent ?? "")
    .toContain("Add test");

  const addTest = screen.getByRole("button", { name: "Add test" });
  await userEvent.click(addTest);
  await userEvent.click(addTest);

  const rows = (): HTMLTableRowElement[] =>
    Array.from(
      screen.container.querySelectorAll<HTMLTableRowElement>("table tbody tr"),
    );
  await expect.poll(() => rows().length).toBe(2);

  // A fresh row's field cell starts blank (no cell recorded yet) — the
  // "blank" checkbox has to come off before the value input appears.
  const blankToggle = (i: number): HTMLInputElement =>
    rows()[i]!.cells[0]!.querySelector('input[type="checkbox"]')!;
  const fieldInput = (i: number): HTMLInputElement | null =>
    rows()[i]!.cells[0]!.querySelector('input[type="text"]');
  const expectedInput = (i: number): HTMLInputElement =>
    rows()[i]!.cells[1]!.querySelector('input[type="text"]')!;
  const lamp = (i: number): Element => rows()[i]!.querySelector(".lamp")!;

  await userEvent.click(blankToggle(0));
  await expect.poll(() => fieldInput(0)).toBeTruthy();
  await userEvent.fill(fieldInput(0)!, "150");
  await userEvent.fill(expectedInput(0), "true");

  await userEvent.click(blankToggle(1));
  await expect.poll(() => fieldInput(1)).toBeTruthy();
  await userEvent.fill(fieldInput(1)!, "50");
  await userEvent.fill(expectedInput(1), "true");

  // 150 > 100 matches the "true" expectation; 50 > 100 doesn't.
  await expect.poll(() => lamp(0).className).toContain("lamp--ok");
  await expect.poll(() => lamp(1).className).toContain("lamp--err");

  // Lower the threshold: row 2's 50 now clears it too, flipping its lamp live.
  await typeFormula(screen.container, "Amount__c > 10");
  await expect.poll(() => lamp(1).className).toContain("lamp--ok");
  expect(lamp(0).className).toContain("lamp--ok");
});

test("surfaces lint findings in the Problems panel", async () => {
  const screen = await render(<App />);
  await expect
    .poll(() => screen.container.querySelector(".cm-content"))
    .toBeTruthy();

  await typeFormula(screen.container, 'TEXT(StageName) = "Won"');

  // The features-layer linter feeds the same panel as syntax/type diagnostics.
  await expect
    .element(screen.getByText(/ISPICKVAL\(StageName, "Won"\)/))
    .toBeInTheDocument();
});

test("inserts a function template at the cursor from the picker", async () => {
  const screen = await render(<App />);
  await expect
    .poll(() => screen.container.querySelector(".cm-content"))
    .toBeTruthy();

  await typeFormula(screen.container, "NOT(");
  await screen
    .getByRole("combobox", { name: "Insert function..." })
    .selectOptions("IF");

  // Inserted at the cursor (after the typed text), not replacing the document.
  await expect
    .poll(
      () => screen.container.querySelector(".cm-content")?.textContent ?? "",
    )
    .toContain("NOT(IF(logical_test, value_if_true, value_if_false)");
});

test("the insert picker offers only functions available in the active context", async () => {
  const screen = await render(<App />);
  const options = () => {
    const sel = screen.container.querySelector<HTMLSelectElement>(
      'select[aria-label="Insert function..."]',
    );
    return sel ? Array.from(sel.options).map((o) => o.value) : [];
  };

  // POWER is custom-button/link-only in the registry; the default
  // formula-field context must not offer it.
  await expect.poll(() => options().length).toBeGreaterThan(1);
  expect(options()).toContain("IF");
  expect(options()).not.toContain("POWER");

  await screen
    .getByRole("combobox", { name: "Context" })
    .selectOptions("custom_button_link");
  await expect.poll(() => options()).toContain("POWER");
});

test("reformats the editor when Format is clicked", async () => {
  const screen = await render(<App />);
  await expect
    .poll(() => screen.container.querySelector(".cm-content"))
    .toBeTruthy();

  await typeFormula(screen.container, "IF(a,1,2)");
  await userEvent.click(screen.getByRole("button", { name: "Format" }));

  // Canonical spacing after commas is applied in place.
  await expect
    .poll(
      () => screen.container.querySelector(".cm-content")?.textContent ?? "",
    )
    .toContain("IF(a, 1, 2)");
});

test("simplifies with a step log and applies the result to the editor", async () => {
  const screen = await render(<App />);
  await expect
    .poll(() => screen.container.querySelector(".cm-content"))
    .toBeTruthy();

  await typeFormula(screen.container, "NOT(NOT(ISBLANK(Amount)))");

  // The step log names the rewrite rule.
  await expect
    .element(screen.getByText("Double negation cancels"))
    .toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Apply" }));
  await expect
    .poll(
      () => screen.container.querySelector(".cm-content")?.textContent ?? "",
    )
    .toBe("ISBLANK(Amount)");
});

test("copies a permalink and restores formula, inputs, and result from it", async () => {
  const first = await render(<App />);
  await expect
    .poll(() => first.container.querySelector(".cm-content"))
    .toBeTruthy();

  await typeFormula(first.container, "Amount * 2");
  await expect
    .poll(() => first.container.querySelector('input[placeholder="value"]'))
    .toBeTruthy();
  const valueInput = first.container.querySelector<HTMLInputElement>(
    'input[placeholder="value"]',
  )!;
  await userEvent.fill(valueInput, "5");
  await expect
    .poll(() => first.container.querySelector(".readout")?.textContent)
    .toBe("10");

  // Copy link writes the state into the URL hash — and only then; formula
  // text never leaves the page on its own.
  expect(window.location.hash).toBe("");
  await userEvent.click(first.getByRole("button", { name: /Copy link/ }));
  await expect.poll(() => window.location.hash.length).toBeGreaterThan(1);

  // A fresh app instance restores the whole session from the hash; the first
  // has to go, since these queries search the whole document. Retire it
  // through the library's cleanup rather than its own unmount(): a root
  // unmounted behind the library's back is unmounted a second time by the next
  // test's cleanup, after which React renders nothing into later roots.
  await cleanup();
  const second = await render(<App />);
  await expect
    .poll(
      () => second.container.querySelector(".cm-content")?.textContent ?? "",
    )
    .toBe("Amount * 2");
  await expect
    .poll(() => second.container.querySelector(".readout")?.textContent)
    .toBe("10");
});

test("flags pasted invisible characters, refuses to simulate, and fixes them all in one click", async () => {
  const screen = await render(<App />);
  await expect
    .poll(() => screen.container.querySelector(".cm-content"))
    .toBeTruthy();

  await typeFormula(screen.container, "IF(A\u200B > 1, 1,\u00A0 0)");

  // highlightSpecialChars renders both pasted characters as visible dots.
  await expect
    .poll(() => screen.container.querySelectorAll(".cm-specialChar").length)
    .toBeGreaterThanOrEqual(2);
  // Both diagnostics feed the Problems panel (fed synchronously from parse).
  await expect
    .element(screen.getByText(/Invisible character/))
    .toBeInTheDocument();
  await expect
    .element(screen.getByText(/Non-standard space/))
    .toBeInTheDocument();
  // And CodeMirror's own linter registered them too (the gutter marker, not
  // the inline underline: the character's whole span is a replaced
  // special-char widget, so there is no ordinary text run left for the lint
  // mark to decorate).
  await expect
    .poll(
      () => screen.container.querySelectorAll(".cm-lint-marker-error").length,
    )
    .toBeGreaterThan(0);

  // Rule 1: recovery hands the simulator a structurally complete AST for this
  // invalid text, and it must refuse rather than answer for a formula
  // Salesforce would reject.
  await expect
    .element(screen.getByText(/Fix the syntax errors to simulate/))
    .toBeInTheDocument();

  // Both paste diagnostics are semantics-preserving, so the panel offers them
  // as one bulk apply.
  await userEvent.click(
    screen.getByRole("button", { name: "Fix all problems (2)" }),
  );

  // One click cleans the whole paste: ZWSP removed, NBSP now a regular space.
  await expect
    .poll(
      () => screen.container.querySelector(".cm-content")?.textContent ?? "",
    )
    .not.toContain("\u200B");
  expect(
    screen.container.querySelector(".cm-content")?.textContent ?? "",
  ).not.toContain("\u00A0");
  // Re-linting after the edit no longer reports the pasted characters...
  await expect
    .poll(() => screen.container.textContent ?? "")
    .not.toContain("Invisible character");
  // ...and with the syntax errors gone, simulation is unblocked.
  await expect
    .poll(() => screen.container.textContent ?? "")
    .not.toContain("Fix the syntax errors to simulate");
});

test("rewrites a nonstandard operator from the problem's own Fix button", async () => {
  const screen = await render(<App />);
  await expect
    .poll(() => screen.container.querySelector(".cm-content"))
    .toBeTruthy();

  await typeFormula(screen.container, "A && B && C");

  // One fix for the whole chain, on the outermost finding — and a lone fix
  // never gets a redundant bulk button next to its own.
  const chainFix = screen.getByRole("button", { name: "Replace with AND()" });
  await expect.element(chainFix).toBeInTheDocument();
  expect(
    Array.from(screen.container.querySelectorAll("button")).filter((b) =>
      b.textContent?.startsWith("Fix all"),
    ),
  ).toEqual([]);
  await userEvent.click(chainFix);

  await expect
    .poll(
      () => screen.container.querySelector(".cm-content")?.textContent ?? "",
    )
    .toBe("AND(A, B, C)");
  await expect
    .element(screen.getByText("Parses correctly."))
    .toBeInTheDocument();
});

test("keeps a semantics-changing fix out of the bulk apply", async () => {
  const screen = await render(<App />);
  await expect
    .poll(() => screen.container.querySelector(".cm-content"))
    .toBeTruthy();

  await typeFormula(screen.container, 'LEN("a\u200Bb")');

  // Deleting the character changes the string's value, so it is offered
  // per-problem only — there is nothing to apply in bulk.
  const fixButton = screen.getByRole("button", {
    name: "Remove invisible character",
  });
  await expect.element(fixButton).toBeInTheDocument();
  expect(
    Array.from(screen.container.querySelectorAll("button")).filter((b) =>
      b.textContent?.startsWith("Fix all"),
    ),
  ).toEqual([]);

  await userEvent.click(fixButton);
  await expect
    .poll(
      () => screen.container.querySelector(".cm-content")?.textContent ?? "",
    )
    .toBe('LEN("ab")');
  await expect
    .element(screen.getByText("Parses correctly."))
    .toBeInTheDocument();
});

test("renders without console errors", async () => {
  await render(<App />);
  await expect.poll(() => consoleErrors.length).toBe(0);
});
