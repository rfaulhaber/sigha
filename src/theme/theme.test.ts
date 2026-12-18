import { describe, expect, it } from "vitest";
import { modeValues, type ThemeMode } from "./theme.ts";

/** WCAG 2 relative luminance of a `#rrggbb` color. */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const [r = 0, g = 0, b = 0] = channels;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const MODES: readonly ThemeMode[] = ["light", "dark"];

/** Body-text floor (WCAG 1.4.3 AA). */
const TEXT = 4.5;
/** Non-text graphics a user must perceive, like the dashed skipped track (WCAG 1.4.11). */
const GRAPHIC = 3;

describe.each(MODES)("%s palette contrast", (mode) => {
  const p = modeValues.palettes[mode];
  const s = modeValues.syntaxColors[mode];
  const grounds = { bg: p.bg, surface: p.surface, well: p.well };

  const textRoles = {
    text: p.text,
    textMuted: p.textMuted,
    accent: p.accent,
    ok: p.ok,
    danger: p.danger,
    warning: p.warning,
  };
  for (const [role, color] of Object.entries(textRoles)) {
    for (const [ground, bg] of Object.entries(grounds)) {
      it(`${role} on ${ground}`, () => {
        expect(contrast(color, bg)).toBeGreaterThanOrEqual(TEXT);
      });
    }
  }

  for (const [role, color] of Object.entries(s)) {
    it(`syntax ${role} on well`, () => {
      expect(contrast(color, p.well)).toBeGreaterThanOrEqual(TEXT);
    });
  }

  it("accentText on route", () => {
    expect(contrast(p.accentText, p.route)).toBeGreaterThanOrEqual(TEXT);
  });

  it("plateText on plate", () => {
    expect(contrast(p.plateText, p.plate)).toBeGreaterThanOrEqual(TEXT);
  });

  it("skipped track on surface", () => {
    expect(contrast(p.off, p.surface)).toBeGreaterThanOrEqual(GRAPHIC);
  });

  // The route is a graphic. Where it is too pale to stand on the surface by
  // itself, its casing has to carry it.
  it("route, or its casing, on surface", () => {
    const visible = Math.max(
      contrast(p.route, p.surface),
      contrast(p.casing, p.surface),
    );
    expect(visible).toBeGreaterThanOrEqual(GRAPHIC);
  });
});
