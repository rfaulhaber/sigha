import { assertNever, childrenOf, type Expr } from "../../syntax/index.ts";
import { isError, type EvalResult } from "../../engine/index.ts";
import { snippetOf } from "./snippet.ts";

/**
 * Rails are drawn for levels below this. Level l is a gutter column: the rail
 * beneath the node dot of a depth-l row, feeding that row's children at depth
 * l + 1. Deeper rows keep their indent but get no rail of their own, so
 * pathological nesting cannot grow the gutter past the panel.
 */
export const MAX_RAIL_LEVELS = 8;

/**
 * `skipped` means the evaluator never produced a value for the node (it is
 * absent from the trace); `error` means it did, and the value is an error.
 */
export type RouteStatus = "evaluated" | "skipped" | "error";

/**
 * Which stretch of a level's rail a segment covers, relative to the row's
 * vertical midline: the half above it, the half below it, the whole row, or
 * the horizontal stub running from the rail across to the row's node dot.
 */
export type RailPart = "top" | "bottom" | "full" | "stub";

export interface RailSegment {
  readonly level: number;
  readonly part: RailPart;
  /** Lit track is the route evaluation took; unlit is dashed. */
  readonly lit: boolean;
}

export interface RowRail {
  readonly segments: readonly RailSegment[];
  /** False for rows past the rail cap, whose dot would sit outside the gutter. */
  readonly dot: boolean;
}

/** A row's content, before it is placed on the rails. */
export interface RouteStep {
  /** Span of `node`; stable for as long as the AST is. */
  readonly key: string;
  readonly node: Expr;
  readonly depth: number;
  /** Middle-truncated source of `node`. */
  readonly text: string;
  readonly status: RouteStatus;
  /** An evaluated row with at least one direct child row that was skipped. */
  readonly junction: boolean;
}

export interface RouteNodeRow extends RouteStep, RowRail {
  readonly kind: "node";
  /** Set on the first row of an expanded run of skipped rows, so the UI can
   * fold it back. */
  readonly run: { readonly key: string; readonly count: number } | null;
}

/** Two or more consecutive skipped siblings, collapsed into one row. */
export interface RouteFoldRow extends RowRail {
  readonly kind: "fold";
  /** Key of the first hidden row; the handle for expanding the run. */
  readonly key: string;
  readonly depth: number;
  readonly count: number;
  /** Snippet of the first hidden row, for a label like "first and 2 more". */
  readonly text: string;
  readonly rows: readonly RouteStep[];
}

export type RouteRow = RouteNodeRow | RouteFoldRow;

const NO_RUNS: ReadonlySet<string> = new Set();

/**
 * The rows of the route view for an evaluation `trace`: every sub-expression
 * the evaluator reached, plus the branches it passed over. Derived from the
 * AST shape and the trace alone — no knowledge of what any function does.
 *
 * `expanded` holds the keys of the folded runs to show row by row.
 */
export function buildRoute(
  ast: Expr,
  source: string,
  trace: ReadonlyMap<Expr, EvalResult>,
  expanded: ReadonlySet<string> = NO_RUNS,
): RouteRow[] {
  const steps: Step[] = [];
  collectSteps(
    ast,
    0,
    { source, trace, touched: touchedNodes(ast, trace) },
    steps,
  );
  const shown = foldRuns(steps, expanded);
  const rails = layRails(
    shown.map((s) =>
      s.kind === "fold"
        ? { depth: s.steps[0]!.depth, lit: false }
        : { depth: s.step.depth, lit: s.step.status !== "skipped" },
    ),
  );
  return shown.map((s, i): RouteRow => {
    const rail = rails[i]!;
    if (s.kind === "fold") {
      const first = s.steps[0]!;
      return {
        kind: "fold",
        key: first.key,
        depth: first.depth,
        count: s.steps.length,
        text: first.text,
        rows: s.steps,
        ...rail,
      };
    }
    return { kind: "node", ...s.step, run: s.run, ...rail };
  });
}

interface Step extends RouteStep {
  junction: boolean;
}

interface Context {
  readonly source: string;
  readonly trace: ReadonlyMap<Expr, EvalResult>;
  /** Nodes in the trace, and every ancestor of one. */
  readonly touched: ReadonlySet<Expr>;
}

/**
 * Evaluation reports a node when it finishes, so a construct that aborts
 * partway (a simulation refusal) leaves its ancestors out of the trace even
 * though work beneath them ran. Those ancestors still need their rows, or the
 * evidence of how far evaluation got would vanish with them.
 */
function touchedNodes(
  ast: Expr,
  trace: ReadonlyMap<Expr, EvalResult>,
): Set<Expr> {
  const touched = new Set<Expr>();
  const visit = (node: Expr): boolean => {
    let any = trace.has(node);
    for (const child of childrenOf(node)) {
      if (visit(child)) {
        any = true;
      }
    }
    if (any) {
      touched.add(node);
    }
    return any;
  };
  visit(ast);
  return touched;
}

function statusOf(result: EvalResult | undefined): RouteStatus {
  if (result === undefined) {
    return "skipped";
  }
  return isError(result) ? "error" : "evaluated";
}

function newStep(
  node: Expr,
  depth: number,
  status: RouteStatus,
  source: string,
): Step {
  return {
    key: `${node.span.start}:${node.span.end}`,
    node,
    depth,
    text: snippetOf(source, node.span),
    status,
    junction: false,
  };
}

/**
 * Appends the rows for `node` at `depth` to `out`, in source order. Returns
 * whether `node` itself came out as a skipped row, which is how its parent
 * learns it is a junction.
 */
function collectSteps(
  node: Expr,
  depth: number,
  ctx: Context,
  out: Step[],
): boolean {
  // Transparent: formatting, not evaluation.
  if (node.kind === "Paren") {
    return collectSteps(node.expr, depth, ctx, out);
  }
  if (!ctx.touched.has(node)) {
    // Nothing beneath a skipped node ran, so the node stands for its whole
    // subtree. An unparseable region that was never reached is redundant with
    // the syntax errors that already blocked simulation, or with the branch
    // that skipped over it.
    if (node.kind === "ErrorNode") {
      return false;
    }
    out.push(newStep(node, depth, "skipped", ctx.source));
    return true;
  }
  const status = statusOf(ctx.trace.get(node));
  switch (node.kind) {
    // An evaluated literal's value is its source text; a row would just
    // repeat it. A skipped one already has its row, above: it is the value
    // its branch would have produced.
    case "NumberLit":
    case "StringLit":
    case "BooleanLit":
    case "NullLit":
      return false;
    case "ErrorNode":
    case "FieldRef":
      out.push(newStep(node, depth, status, ctx.source));
      return false;
    case "UnaryOp":
    case "BinaryOp":
    case "FunctionCall": {
      const step = newStep(node, depth, status, ctx.source);
      out.push(step);
      let skippedChild = false;
      for (const child of childrenOf(node)) {
        if (collectSteps(child, depth + 1, ctx, out)) {
          skippedChild = true;
        }
      }
      step.junction = skippedChild && status !== "skipped";
      return status === "skipped";
    }
    default:
      return assertNever(node);
  }
}

type Shown =
  | {
      readonly kind: "step";
      readonly step: RouteStep;
      readonly run: RouteNodeRow["run"];
    }
  | { readonly kind: "fold"; readonly steps: readonly RouteStep[] };

/**
 * Collapse each run of consecutive skipped rows at one depth into a single
 * fold, unless its key is in `expanded`. Skipped rows have no rows beneath
 * them, so rows adjacent in the list at one depth are siblings.
 */
function foldRuns(
  steps: readonly Step[],
  expanded: ReadonlySet<string>,
): Shown[] {
  const shown: Shown[] = [];
  let i = 0;
  while (i < steps.length) {
    const first = steps[i]!;
    let end = i + 1;
    if (first.status === "skipped") {
      while (
        end < steps.length &&
        steps[end]!.status === "skipped" &&
        steps[end]!.depth === first.depth
      ) {
        end++;
      }
    }
    const run = steps.slice(i, end);
    if (run.length < 2) {
      shown.push({ kind: "step", step: first, run: null });
    } else if (expanded.has(first.key)) {
      run.forEach((step, n) => {
        shown.push({
          kind: "step",
          step,
          run: n === 0 ? { key: first.key, count: run.length } : null,
        });
      });
    } else {
      shown.push({ kind: "fold", steps: run });
    }
    i = end;
  }
  return shown;
}

interface RailInput {
  readonly depth: number;
  readonly lit: boolean;
}

/**
 * Place each row on the rails. A parent's rail is shared by all its children,
 * so a stretch of it is lit while any child still to come below was
 * evaluated; only the stub into a skipped child is dashed.
 */
function layRails(rows: readonly RailInput[]): RowRail[] {
  const n = rows.length;
  // nextSibling[i]: the next row at i's depth with no shallower row between.
  const nextSibling: number[] = new Array<number>(n).fill(-1);
  // litFrom[i]: whether row i, or a sibling after it, was evaluated.
  const litFrom: boolean[] = new Array<boolean>(n).fill(false);
  const upcoming: number[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const { depth, lit } = rows[i]!;
    const sibling = upcoming[depth] ?? -1;
    nextSibling[i] = sibling;
    litFrom[i] = lit || (sibling >= 0 && litFrom[sibling]!);
    upcoming[depth] = i;
    upcoming.length = depth + 1;
  }

  // ancestors[d]: the latest row at depth d, i.e. the ancestor of the row
  // being laid out once d is shallower than its depth.
  const ancestors: number[] = [];
  return rows.map(({ depth, lit }, i): RowRail => {
    ancestors[depth] = i;
    ancestors.length = depth + 1;
    const segments: RailSegment[] = [];

    // Rails of ancestors that carry on past this row to a later sibling of
    // theirs.
    for (let level = 0; level < Math.min(depth - 1, MAX_RAIL_LEVELS); level++) {
      const next = nextSibling[ancestors[level + 1]!]!;
      if (next >= 0) {
        segments.push({ level, part: "full", lit: litFrom[next]! });
      }
    }

    if (depth > 0 && depth - 1 < MAX_RAIL_LEVELS) {
      const level = depth - 1;
      const above = litFrom[i]!;
      const sibling = nextSibling[i]!;
      const below = sibling >= 0 ? litFrom[sibling]! : null;
      if (below === above) {
        segments.push({ level, part: "full", lit: above });
      } else {
        segments.push({ level, part: "top", lit: above });
        if (below !== null) {
          segments.push({ level, part: "bottom", lit: below });
        }
      }
      segments.push({ level, part: "stub", lit });
    }

    // This row's own rail, down to its first child.
    if (depth < MAX_RAIL_LEVELS && rows[i + 1]?.depth === depth + 1) {
      segments.push({ level: depth, part: "bottom", lit: litFrom[i + 1]! });
    }

    return { segments, dot: depth <= MAX_RAIL_LEVELS };
  });
}
