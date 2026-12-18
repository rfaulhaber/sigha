import { useId, useMemo, useState } from "react";
import type { Expr } from "../../syntax/index.ts";
import { isError, materialize, type EvalResult } from "../../engine/index.ts";
import { t } from "../../i18n/index.ts";
import { renderResult } from "./fieldValue.ts";
import {
  buildRoute,
  MAX_RAIL_LEVELS,
  type RailSegment,
  type RouteRow,
} from "./route.ts";

/** Horizontal distance between rail levels, in px. */
const RAIL_STEP = 18;
/** Offset of the level-0 rail from the gutter's left edge, in px. */
const RAIL_ORIGIN = 20;
/** Room right of the outermost node dot (half the junction ring, plus slack). */
const GUTTER_MARGIN = 14;

const NO_RUNS: ReadonlySet<string> = new Set();

const railX = (level: number): number => RAIL_ORIGIN + level * RAIL_STEP;

/** A traced value at the same display scale as the result readout. */
function renderTracedValue(result: EvalResult): string {
  return renderResult(isError(result) ? result : materialize(result));
}

/**
 * The formula's evaluation drawn as the route it took, echoing the
 * sub-expression trace hook (EvalEnv.trace): a lit line through everything
 * that ran, dashed spurs into the branches that were passed over. A skipped
 * branch is one row however large, and a run of skipped siblings folds into
 * one row until asked for. Hidden entirely when there is nothing to show
 * (e.g. the formula is a bare literal).
 */
export function StepsSection({
  ast,
  source,
  trace,
}: {
  ast: Expr;
  source: string;
  trace: ReadonlyMap<Expr, EvalResult>;
}) {
  // Run keys are source offsets, so they only mean something for the AST they
  // were taken from.
  const [unfolded, setUnfolded] = useState<{
    ast: Expr;
    keys: ReadonlySet<string>;
  }>(() => ({ ast, keys: NO_RUNS }));
  const expanded = unfolded.ast === ast ? unfolded.keys : NO_RUNS;
  const rows = useMemo(
    () => buildRoute(ast, source, trace, expanded),
    [ast, source, trace, expanded],
  );
  const headingId = useId();

  if (rows.length === 0) {
    return null;
  }

  const toggle = (key: string): void => {
    const keys = new Set(expanded);
    if (!keys.delete(key)) {
      keys.add(key);
    }
    setUnfolded({ ast, keys });
  };

  const deepest = Math.min(
    rows.reduce((max, row) => Math.max(max, row.depth), 0),
    MAX_RAIL_LEVELS,
  );
  const gutter = railX(deepest) + GUTTER_MARGIN;

  return (
    <details className="route" open>
      <summary className="route__summary" id={headingId}>
        {t().ui.simulate.routeLabel}
      </summary>
      {/* Focusable so the keyboard can scroll it. */}
      <div
        className="route__scroll"
        role="region"
        aria-labelledby={headingId}
        tabIndex={0}
      >
        <div role="list">
          {rows.map((row) => (
            <RouteRowView
              key={row.key}
              row={row}
              result={row.kind === "node" ? trace.get(row.node) : undefined}
              gutter={gutter}
              onToggle={toggle}
            />
          ))}
        </div>
      </div>
    </details>
  );
}

function RouteRowView({
  row,
  result,
  gutter,
  onToggle,
}: {
  row: RouteRow;
  result: EvalResult | undefined;
  gutter: number;
  onToggle: (key: string) => void;
}) {
  const status = row.kind === "fold" ? "skipped" : row.status;
  const junction = row.kind === "node" && row.junction;
  const toggle = runToggleOf(row);
  const classes = ["route__row", "row-hover", `route__row--${status}`];
  if (junction) {
    classes.push("route__row--junction");
  }
  return (
    <div
      role="listitem"
      className={classes.join(" ")}
      style={{ gridTemplateColumns: `${gutter}px minmax(0, 1fr) auto` }}
    >
      <div className="route__rail" aria-hidden>
        {row.segments.map((segment) => (
          <RailSegmentView
            key={`${segment.level}:${segment.part}`}
            segment={segment}
          />
        ))}
        {row.dot ? (
          <span
            className={`route__dot route__dot--${status}${junction ? " route__dot--junction" : ""}`}
            style={{ left: railX(row.depth) }}
          />
        ) : null}
      </div>
      <code
        className="route__text"
        style={
          row.depth > MAX_RAIL_LEVELS
            ? { paddingLeft: (row.depth - MAX_RAIL_LEVELS) * RAIL_STEP }
            : undefined
        }
      >
        {row.kind === "fold"
          ? t().ui.simulate.routeFoldLabel(row.text, row.count - 1)
          : row.text}
      </code>
      <span className="route__value">
        {result === undefined
          ? t().ui.simulate.stepsNotEvaluated
          : renderTracedValue(result)}
        {toggle ? <RunToggle {...toggle} onToggle={onToggle} /> : null}
      </span>
    </div>
  );
}

/** The show/hide control a row carries, if it stands for or starts a run. */
function runToggleOf(
  row: RouteRow,
): { runKey: string; count: number; expanded: boolean } | null {
  if (row.kind === "fold") {
    return { runKey: row.key, count: row.count, expanded: false };
  }
  return row.run
    ? { runKey: row.run.key, count: row.run.count, expanded: true }
    : null;
}

function RailSegmentView({ segment }: { segment: RailSegment }) {
  const stub = segment.part === "stub";
  return (
    <span
      className={`route__seg route__seg--${stub ? "h" : "v"} route__seg--${segment.part} route__seg--${segment.lit ? "lit" : "off"}`}
      style={{
        left: railX(segment.level),
        width: stub ? RAIL_STEP : undefined,
      }}
    />
  );
}

function RunToggle({
  runKey,
  count,
  expanded,
  onToggle,
}: {
  runKey: string;
  count: number;
  expanded: boolean;
  onToggle: (key: string) => void;
}) {
  const text = t().ui.simulate;
  return (
    <button
      type="button"
      className="btn route__toggle"
      aria-label={
        expanded ? text.routeHideAria(count) : text.routeShowAria(count)
      }
      onClick={() => onToggle(runKey)}
    >
      {expanded ? text.routeHide(count) : text.routeShow(count)}
    </button>
  );
}
