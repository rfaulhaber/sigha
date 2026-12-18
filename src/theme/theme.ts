/**
 * Single source of truth for branding and visual identity.
 *
 * Keep the product name, palette, fonts, and any cross-linking here so a
 * rebrand is a one-file change — no Salesforce semantics should leak into
 * components. Product *copy* is translatable prose and lives in i18n/
 * (en/copy.ts), not here.
 *
 * Visual direction: "signal box." A formula is a set of switches, and the
 * simulator shows the route evaluation actually took: the lit line is the
 * evaluated path, dashed spurs are branches never reached. Panel names sit on
 * small engraved plates. Overpass (descended from US highway signage) carries
 * the chrome; Overpass Mono carries code and values.
 *
 * Two lightings, neither an inversion of the other: light is a printed track
 * plan (ink on pale paper, the lit route outlined in ink so yellow survives on
 * paper), dark is a slate-green mimic panel (yellow route straight onto the
 * panel, no outline). Values differ per mode; *roles* do not. Consumers never
 * read a mode-specific color — they use the `palette`/`syntax` token maps
 * below, which resolve through CSS custom properties at paint time and so
 * follow whichever mode is active.
 */

export type ThemeMode = "dark" | "light";

export const product = {
  name: "Sigha",
  /** Public source repository, linked in the footer. */
  repoUrl: "https://github.com/rfaulhaber/sigha",
} as const;

interface Palette {
  /** Page field. */
  readonly bg: string;
  /** Panel surfaces, one step off the field. */
  readonly surface: string;
  /** The editor and input wells — the most recessed layer. */
  readonly well: string;
  readonly border: string;
  readonly text: string;
  readonly textMuted: string;
  /**
   * Text-safe signal color: links, focus, carets, info diagnostics. On paper
   * this is the route hue at ink density, because the route yellow itself
   * cannot carry text there.
   */
  readonly accent: string;
  /** The lit route, and the fill of the page's one filled button. */
  readonly route: string;
  /** Outline drawn either side of the route; matches `surface` where none is wanted. */
  readonly casing: string;
  /** Ink for text set on top of `route` (filled buttons). */
  readonly accentText: string;
  /** Unlit track: skipped branches, dashed. */
  readonly off: string;
  /** Panel-name plates. */
  readonly plate: string;
  readonly plateText: string;
  readonly ok: string;
  readonly danger: string;
  readonly warning: string;
}

const palettes: Record<ThemeMode, Palette> = {
  // Mimic panel: slate-green painted steel, lit yellow route.
  dark: {
    bg: "#263130",
    surface: "#2e3a38",
    well: "#1f2928",
    border: "#45534f",
    text: "#eef2ee",
    textMuted: "#a7b5b0",
    accent: "#f4c542",
    route: "#f4c542",
    casing: "#2e3a38",
    accentText: "#1a1a10",
    off: "#7d8c87",
    plate: "#131b19",
    plateText: "#eef2ee",
    ok: "#67c79a",
    danger: "#ff8577",
    warning: "#ff9f5a",
  },
  // Track plan: pale sage paper, ink linework, yellow route cased in ink.
  // Every text-bearing role clears 4.5:1 against `bg`, `surface` and `well`
  // (theme.test.ts holds this).
  light: {
    bg: "#e9ece8",
    surface: "#f8f9f6",
    well: "#ffffff",
    border: "#c3cac5",
    text: "#16201d",
    textMuted: "#4e5b56",
    accent: "#7a5600",
    route: "#f2c230",
    casing: "#16201d",
    accentText: "#1a1a10",
    off: "#848f8a",
    plate: "#1f2a27",
    plateText: "#f3f4ef",
    ok: "#1b7046",
    danger: "#b42318",
    warning: "#a34a00",
  },
};

interface SyntaxColors {
  readonly number: string;
  readonly string: string;
  readonly keyword: string;
  readonly field: string;
  readonly operator: string;
  readonly punctuation: string;
  readonly comment: string;
  readonly error: string;
}

/** Editor syntax-token colors, keyed to lexer token classes. */
const syntaxColors: Record<ThemeMode, SyntaxColors> = {
  dark: {
    number: "#7fd6a7",
    string: "#f0a47a",
    keyword: "#9cc3ff",
    field: "#f4c542",
    operator: "#d7deda",
    punctuation: "#a7b5b0",
    comment: "#93a29d",
    error: "#ff8577",
  },
  // Same hue assignments at ink density, so a formula keeps its shape when the
  // lighting changes. All clear 4.5:1 on `well` (#fff), including punctuation
  // and comments — recessive is not the same as unreadable.
  light: {
    number: "#1f7a4d",
    string: "#8a3b12",
    keyword: "#1d4f91",
    field: "#7a5600",
    operator: "#16201d",
    punctuation: "#4e5b56",
    comment: "#5f6b66",
    error: "#b42318",
  },
};

/**
 * Cues that do not survive a straight value swap. A shadow that reads as depth
 * on the panel reads as soot on paper. These carry complete CSS values (or
 * bare percentages fed to `color-mix`) so global.css and the editor theme stay
 * free of mode branching — they just read the variable.
 */
interface Effects {
  readonly shadowPopover: string;
  /** Filled-button hover: dark brightens toward white, light deepens. */
  readonly accentHover: string;
  /** Focus ring around the editor frame. */
  readonly editorGlow: string;
  /**
   * Bare `color-mix` percentages, for tints whose geometry is identical
   * across modes and only their strength differs. A tint that reads at 15% on
   * the panel disappears at 15% on paper.
   */
  readonly selectionMix: string;
  readonly editorSelectionMix: string;
  readonly focusRingMix: string;
  readonly activeRowMix: string;
}

const effects: Record<ThemeMode, Effects> = {
  dark: {
    shadowPopover: "0 12px 28px -12px rgb(0 0 0 / 0.7)",
    accentHover: "color-mix(in srgb, var(--sfa-route) 82%, white)",
    editorGlow:
      "0 0 0 3px color-mix(in srgb, var(--sfa-accent) 22%, transparent)",
    selectionMix: "30%",
    editorSelectionMix: "24%",
    focusRingMix: "70%",
    activeRowMix: "18%",
  },
  light: {
    // Tinted with the text ink rather than black, which reads as grey dirt
    // against the sage paper.
    shadowPopover: "0 10px 24px -10px rgb(22 32 29 / 0.25)",
    accentHover: "color-mix(in srgb, var(--sfa-route) 88%, black)",
    editorGlow:
      "0 0 0 3px color-mix(in srgb, var(--sfa-accent) 20%, transparent)",
    selectionMix: "26%",
    editorSelectionMix: "28%",
    // Focus must gain ink on paper, never read as a loss of definition.
    focusRingMix: "85%",
    activeRowMix: "16%",
  },
};

export const font = {
  /** Chrome: labels, controls, prose. */
  sans: "'Overpass Variable', 'Overpass', system-ui, sans-serif",
  /** Code, field names, values — anything the user would type into a formula. */
  mono: "'Overpass Mono Variable', 'Overpass Mono', ui-monospace, SFMono-Regular, monospace",
} as const;

/**
 * Turn a color group into `var(--…)` references keyed the same way. Consumers
 * hold the token, not the value, so a mode swap is a variable rewrite on
 * :root — no re-render, no re-import, no stale snapshot inlined into a style
 * prop at module-evaluation time.
 */
function cssVarTokens<T extends object>(
  shape: T,
  prefix: string,
): { readonly [K in keyof T]: string } {
  const out: Record<string, string> = {};
  for (const key of Object.keys(shape)) {
    out[key] = `var(--${prefix}${key})`;
  }
  return out as { readonly [K in keyof T]: string };
}

/**
 * The raw per-mode values, exported for the contrast test only. Components
 * must use the `palette`/`syntax` tokens below, which follow the active mode;
 * a value read from here is frozen to one lighting.
 */
export const modeValues = { palettes, syntaxColors } as const;

/** Role tokens for page chrome. Values resolve from the active mode. */
export const palette = cssVarTokens(palettes.dark, "sfa-");

/** Role tokens for editor syntax highlighting. */
export const syntax = cssVarTokens(syntaxColors.dark, "sfa-syntax-");

/** Role tokens for the depth/atmosphere cues above. */
export const effect = cssVarTokens(effects.dark, "sfa-fx-");

/**
 * Composite a token with transparency. The `#rrggbb` + alpha-suffix trick used
 * before a token existed cannot work on a `var()` reference — the alpha would
 * land outside the substituted value — so transparency goes through
 * `color-mix`, which composes with variables.
 *
 * `amount` takes a literal percentage or one of the `effect.*Mix` tokens, for
 * tints whose strength is itself mode-dependent.
 */
export function alpha(token: string, amount: number | string): string {
  const percent = typeof amount === "number" ? `${amount}%` : amount;
  return `color-mix(in srgb, ${token} ${percent}, transparent)`;
}

/**
 * Write `mode`'s values onto the `--sfa-*` custom properties so global.css,
 * the CodeMirror theme, and every inline style resolve to it. Also stamps
 * `data-theme` (global.css keys `color-scheme` off it, which is what gives the
 * browser the right canvas and native-widget rendering) and syncs the
 * mobile browser-chrome color.
 *
 * Idempotent, and safe to call on every mode change — switching themes is
 * exactly this function running again.
 */
export function applyThemeVars(
  mode: ThemeMode,
  el: HTMLElement = document.documentElement,
): void {
  for (const [key, value] of Object.entries(palettes[mode])) {
    el.style.setProperty(`--sfa-${key}`, value);
  }
  for (const [key, value] of Object.entries(syntaxColors[mode])) {
    el.style.setProperty(`--sfa-syntax-${key}`, value);
  }
  for (const [key, value] of Object.entries(effects[mode])) {
    el.style.setProperty(`--sfa-fx-${key}`, value);
  }
  el.style.setProperty("--sfa-font-mono", font.mono);
  el.style.setProperty("--sfa-font-sans", font.sans);
  el.dataset.theme = mode;

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", palettes[mode].bg);
  }
}

export const theme = {
  product,
  palette,
  syntax,
  effect,
  font,
} as const;
