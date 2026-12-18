import { describe, expect, it } from "vitest";
import { parse, type Expr } from "../../syntax/index.ts";
import {
  evaluateFormula,
  UnsupportedError,
  type EvalResult,
  type SfValue,
} from "../../engine/index.ts";
import type { SfType } from "../../registry/index.ts";
import { buildFieldValue } from "./fieldValue.ts";
import {
  buildRoute,
  MAX_RAIL_LEVELS,
  type RailSegment,
  type RouteFoldRow,
  type RouteNodeRow,
  type RouteRow,
} from "./route.ts";

type Inputs = Record<string, readonly [SfType, string]>;

/** Evaluate `source` the way the Simulate panel does and build its route. */
function routeOf(
  source: string,
  inputs: Inputs = {},
  expanded: ReadonlySet<string> = new Set(),
): RouteRow[] {
  const ast = parse(source).ast;
  const fields = new Map<string, SfValue>(
    Object.entries(inputs).map(([name, [type, raw]]) => [
      name,
      buildFieldValue(type, raw, false),
    ]),
  );
  const trace = new Map<Expr, EvalResult>();
  try {
    evaluateFormula(ast, {
      fields,
      blankMode: "zero",
      now: { epochMillis: Date.UTC(2026, 0, 1) },
      trace: (node, result) => trace.set(node, result),
    });
  } catch (e) {
    // The trace up to the refusal is what the panel renders.
    if (!(e instanceof UnsupportedError)) {
      throw e;
    }
  }
  return buildRoute(ast, source, trace, expanded);
}

function nodes(rows: readonly RouteRow[]): RouteNodeRow[] {
  return rows.filter((r): r is RouteNodeRow => r.kind === "node");
}

function folds(rows: readonly RouteRow[]): RouteFoldRow[] {
  return rows.filter((r): r is RouteFoldRow => r.kind === "fold");
}

function rowAt(rows: readonly RouteRow[], text: string): RouteRow {
  const row = rows.find((r) => r.text === text);
  if (!row) {
    throw new Error(
      `no row "${text}" in: ${rows.map((r) => r.text).join(" | ")}`,
    );
  }
  return row;
}

/** A row's segments at one level, as "part:lit|off" strings in drawing order. */
function railAt(row: RouteRow, level: number): string[] {
  return row.segments
    .filter((s) => s.level === level)
    .map((s) => `${s.part}:${s.lit ? "lit" : "off"}`);
}

const BIG_FORMULA = `IF(
  ISPICKVAL(StageName, "Closed Lost"),
  0,
  CASE(
    TEXT(Region__c),
    "EMEA",  Amount * 0.9,
    "APAC",  Amount * 0.88,
    "LATAM", Amount * 0.85,
    IF(
      AND(Amount > 100000, NOT(ISBLANK(Partner__c))),
      Amount * (1 - Partner_Discount__c),
      Amount
    )
  )
)`;

const BIG_INPUTS: Inputs = {
  Amount: ["Currency", "150000"],
  StageName: ["Picklist", "Negotiation"],
  Region__c: ["Picklist", "NA"],
  Partner__c: ["Id", "0015g00000Xk2PQAAZ"],
  Partner_Discount__c: ["Percent", "12"],
};

describe("buildRoute on a branching formula", () => {
  const rows = routeOf(BIG_FORMULA, BIG_INPUTS);
  const outerIf = rows[0]!;
  const innerIf = nodes(rows).find((r) => r.text.startsWith("IF( AND("))!;

  it("marks a row a junction when a direct child was skipped", () => {
    const junctions = nodes(rows)
      .filter((r) => r.junction)
      .map((r) => [r.depth, r.text.split("(")[0]]);
    expect(junctions).toEqual([
      [0, "IF"],
      [1, "CASE"],
      [2, "IF"],
    ]);
    // AND evaluated every operand; skipping happened a level further out.
    expect(
      (
        rowAt(
          rows,
          "AND(Amount > 100000, NOT(ISBLANK(Partner__c)))",
        ) as RouteNodeRow
      ).junction,
    ).toBe(false);
  });

  it("gives a skipped literal a row but an evaluated literal none", () => {
    const zero = rowAt(rows, "0") as RouteNodeRow;
    expect(zero.status).toBe("skipped");
    expect(zero.depth).toBe(1);
    // "Closed Lost" and the CASE keys ran, and are their own text.
    for (const text of ['"Closed Lost"', '"EMEA"', '"APAC"', '"LATAM"']) {
      expect(rows.find((r) => r.text === text)).toBeUndefined();
    }
  });

  it("folds the three skipped CASE results into one row", () => {
    const [fold, ...none] = folds(rows);
    expect(none).toEqual([]);
    expect(fold!.count).toBe(3);
    expect(fold!.depth).toBe(2);
    expect(fold!.text).toBe("Amount * 0.9");
    expect(fold!.rows.map((r) => r.text)).toEqual([
      "Amount * 0.9",
      "Amount * 0.88",
      "Amount * 0.85",
    ]);
    expect(fold!.rows.every((r) => r.status === "skipped")).toBe(true);
    // Neither the fold nor the hidden rows' operands appear separately.
    expect(nodes(rows).filter((r) => r.text.startsWith("Amount *"))).toEqual([
      expect.objectContaining({ text: "Amount * (1 - Partner_Discount__c)" }),
    ]);
  });

  it("collapses a skipped subtree to its root", () => {
    // Beneath the skipped `Amount * 0.9` is `Amount`; only evaluated Amounts
    // have rows: in `Amount > 100000`, in `Amount * (1 - …)` and the else.
    const amounts = nodes(rows).filter((r) => r.text === "Amount");
    expect(amounts.map((r) => [r.depth, r.status])).toEqual([
      [5, "evaluated"],
      [4, "evaluated"],
      [3, "skipped"],
    ]);
  });

  it("keeps the outer IF rail lit past the skipped literal", () => {
    const zero = rowAt(rows, "0");
    // The CASE after it was evaluated, so the shared rail stays lit through
    // the whole row; only the stub into `0` is dashed.
    expect(railAt(zero, 0)).toEqual(["full:lit", "stub:off"]);
    expect(zero.dot).toBe(true);
    // The rail leaves the root lit...
    expect(railAt(outerIf, 0)).toEqual(["bottom:lit"]);
    // ...and a row between rows at the same depth carries it both ways.
    expect(
      railAt(rowAt(rows, 'ISPICKVAL(StageName, "Closed Lost")'), 0),
    ).toEqual(["full:lit", "stub:lit"]);
    // The last child of the root has nothing below it: top half only.
    const cases = rows.find((r) => r.text.startsWith("CASE("))!;
    expect(railAt(cases, 0)).toEqual(["top:lit", "stub:lit"]);
  });

  it("dashes the rail only where no evaluated sibling is left below", () => {
    // Inside the inner IF the else branch was skipped and is last, so the
    // rail turns dashed once it is past the evaluated THEN branch.
    const then = rows.find(
      (r) => r.text === "Amount * (1 - Partner_Discount__c)",
    )!;
    expect(railAt(then, 2)).toEqual(["top:lit", "bottom:off", "stub:lit"]);
    const elseRow = nodes(rows).find(
      (r) => r.text === "Amount" && r.status === "skipped",
    )!;
    expect(railAt(elseRow, 2)).toEqual(["top:off", "stub:off"]);
    // A descendant of the THEN branch sees that same dashed stretch pass.
    const discount = rows.find((r) => r.text === "Partner_Discount__c")!;
    expect(railAt(discount, 2)).toEqual(["full:off"]);
    // Its own rails, deeper in, are lit.
    expect(railAt(discount, 4)).toContain("stub:lit");
    expect(innerIf.junction).toBe(true);
  });

  it("carries the hidden rows' rails when the run is expanded", () => {
    const fold = folds(rows)[0]!;
    const open = routeOf(BIG_FORMULA, BIG_INPUTS, new Set([fold.key]));
    expect(folds(open)).toEqual([]);
    const hidden = nodes(open).filter(
      (r) => r.status === "skipped" && r.depth === 2,
    );
    expect(hidden.map((r) => r.text)).toEqual([
      "Amount * 0.9",
      "Amount * 0.88",
      "Amount * 0.85",
    ]);
    expect(open).toHaveLength(rows.length - 1 + 3);
    // Each is a dashed stub off the lit shared rail.
    for (const row of hidden) {
      expect(railAt(row, 1)).toEqual(["full:lit", "stub:off"]);
    }
    // The first one is where the UI folds the run back up.
    expect(hidden[0]!.run).toEqual({ key: fold.key, count: 3 });
    expect(hidden[1]!.run).toBeNull();
    // The folded form is the same rail with one row standing for the run.
    expect(railAt(fold, 1)).toEqual(["full:lit", "stub:off"]);
    expect(fold.dot).toBe(true);
  });

  it("shows a value-bearing row's status from the trace alone", () => {
    expect(nodes(rows)[0]!.status).toBe("evaluated");
    const stage = rowAt(rows, "StageName") as RouteNodeRow;
    expect(stage.status).toBe("evaluated");
    expect(stage.junction).toBe(false);
  });
});

describe("buildRoute on a formula with no branching", () => {
  const rows = routeOf("(Amount + Tax) * Rate", {
    Amount: ["Number", "10"],
    Tax: ["Number", "2"],
    Rate: ["Number", "3"],
  });

  it("has no junctions, skipped rows or folds", () => {
    expect(rows.map((r) => [r.depth, r.text])).toEqual([
      [0, "(Amount + Tax) * Rate"],
      // Parentheses are transparent: the row is the expression inside them.
      [1, "Amount + Tax"],
      [2, "Amount"],
      [2, "Tax"],
      [1, "Rate"],
    ]);
    expect(nodes(rows).every((r) => r.status === "evaluated")).toBe(true);
    expect(nodes(rows).some((r) => r.junction)).toBe(false);
    expect(folds(rows)).toEqual([]);
  });

  it("is lit end to end", () => {
    const segments = rows.flatMap((r) => r.segments);
    expect(segments.length).toBeGreaterThan(0);
    expect(segments.every((s) => s.lit)).toBe(true);
  });
});

describe("buildRoute depth cap", () => {
  const depth = 12;
  const chain = `${"ABS(".repeat(depth)}Amount${")".repeat(depth)}`;

  it("draws no rail of its own past the cap", () => {
    const rows = routeOf(chain, { Amount: ["Number", "1"] });
    expect(rows).toHaveLength(depth + 1);
    expect(rows.at(-1)!.depth).toBe(depth);
    for (const row of rows) {
      expect(row.segments.every((s) => s.level < MAX_RAIL_LEVELS)).toBe(true);
      const own = row.segments.filter((s) => s.level === row.depth - 1);
      // The last row with a stub is the one whose dot still fits the gutter.
      expect(own.some((s) => s.part === "stub")).toBe(
        row.depth > 0 && row.depth <= MAX_RAIL_LEVELS,
      );
      expect(row.dot).toBe(row.depth <= MAX_RAIL_LEVELS);
    }
    expect(rows.at(-1)!.segments).toEqual([]);
  });

  it("keeps drawing shallow ancestors' rails alongside deep rows", () => {
    const rows = routeOf(`IF(Flag, ${chain}, 1)`, {
      Flag: ["Boolean", "true"],
      Amount: ["Number", "1"],
    });
    const deepest = rows.find((r) => r.text === "Amount")!;
    expect(deepest.depth).toBe(depth + 1);
    // The root's rail runs on to the skipped `1` below and so stays in view,
    // dashed because nothing evaluated is left beneath this row.
    expect(deepest.segments).toEqual<RailSegment[]>([
      { level: 0, part: "full", lit: false },
    ]);
  });
});

describe("buildRoute collapsing", () => {
  it("shows a skipped subtree as one row", () => {
    const rows = routeOf("IF(Flag, 1, ABS(Amount * 2 + Tax))", {
      Flag: ["Boolean", "true"],
      Amount: ["Number", "1"],
      Tax: ["Number", "1"],
    });
    expect(rows.map((r) => [r.depth, r.text])).toEqual([
      [0, "IF(Flag, 1, ABS(Amount * 2 + Tax))"],
      [1, "Flag"],
      [1, "ABS(Amount * 2 + Tax)"],
    ]);
    expect((rows[2] as RouteNodeRow).status).toBe("skipped");
  });

  it("flags an error value without treating it as skipped", () => {
    const rows = routeOf("Amount / Zero", {
      Amount: ["Number", "1"],
      Zero: ["Number", "0"],
    });
    expect((rows[0] as RouteNodeRow).status).toBe("error");
  });

  it("keeps the rows an unsupported construct was reached through", () => {
    const rows = routeOf("Amount + IF(ISNEW(), 1, 2)", {
      Amount: ["Number", "1"],
    });
    expect(
      rows.map((r) => [r.depth, r.text, (r as RouteNodeRow).status]),
    ).toEqual([
      [0, "Amount + IF(ISNEW(), 1, 2)", "skipped"],
      [1, "Amount", "evaluated"],
      [1, "IF(ISNEW(), 1, 2)", "skipped"],
    ]);
    // Never reported as evaluated, so never a junction.
    expect(nodes(rows).some((r) => r.junction)).toBe(false);
  });
});

describe("buildRoute folding", () => {
  it("does not fold a single skipped row", () => {
    const rows = routeOf("IF(Flag, Amount, Tax)", {
      Flag: ["Boolean", "true"],
      Amount: ["Number", "1"],
      Tax: ["Number", "1"],
    });
    expect(folds(rows)).toEqual([]);
  });

  it("folds only skipped siblings that are adjacent as rows", () => {
    // Flag is FALSE, so AND stops at it: b and c are skipped and adjacent.
    const rows = routeOf("AND(Flag, B, C)", {
      Flag: ["Boolean", "false"],
    });
    const [fold] = folds(rows);
    expect(fold!.text).toBe("B");
    expect(fold!.count).toBe(2);
    expect(rows.map((r) => r.kind)).toEqual(["node", "node", "fold"]);
  });
});
