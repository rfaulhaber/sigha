import type { ReactNode } from "react";

interface PanelProps {
  readonly label: string;
  /** Right-hand header slot: toggles, actions, counters. */
  readonly right?: ReactNode;
  readonly className?: string;
  readonly children: ReactNode;
}

/**
 * Chrome shared by every stacked panel (Simulate, Simplify, Problems): ruled
 * frame, a header carrying the panel's name on a plate, and a right-hand
 * control slot. Visuals live in global.css under `.panel*` and `.plate`.
 */
export function Panel({ label, right, className, children }: PanelProps) {
  return (
    <section
      className={className ? `panel ${className}` : "panel"}
      style={{ marginTop: "1.25rem" }}
    >
      <header className="panel__header">
        <h2 className="plate">{label}</h2>
        {right}
      </header>
      {children}
    </section>
  );
}
