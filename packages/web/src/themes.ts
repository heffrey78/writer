/*
 * The themes (D21, #185): colors only, chosen per device. Paper is today's look and stays the
 * stylesheets' own (packages/editor/src/styles.css and ./styles.css); the others are data here, each a
 * few colors per mode from which every --ghw-* token is made by the rules below, which a writer's own
 * colors (#186) go through too. A color too faint to read is replaced by its nearest readable shade.
 */

export type Mode = "light" | "dark";

/** Every color token the app and the editor paint with. */
export const TOKENS = [
  "ink",
  "muted",
  "accent",
  "accent-soft",
  "raw-bg",
  "selection",
  "rule",
  "paper",
  "panel",
  "raised",
  "danger",
  "danger-soft",
  "ok",
  "warn",
  "warn-soft",
  "shelf",
  "shelf-edge",
  "series-1",
  "series-2",
  "series-3",
  "series-4",
  "series-5",
  "series-6",
  "series-7",
  "series-8",
  // A note's color (D24, #222): the card and the note's page, behind text, quiet text and links.
  "note-red",
  "note-orange",
  "note-yellow",
  "note-green",
  "note-teal",
  "note-blue",
  "note-purple",
  "note-gray",
  // The bars (#276): the desktop's top bar and a phone's top and bottom bars, their text and quieter text.
  "bar",
  "bar-ink",
  "bar-muted",
  // A filled button (the main one in a dialog, a phone's New note) and the text on it.
  "accent-fill",
  "on-accent",
  // A boxed text line's border while it has focus (#380): the links' color, quieter.
  "focus",
] as const;
export type Token = (typeof TOKENS)[number];
export type Tokens = Record<Token, string>;

/** What a theme names for a mode: paper, text and links, and optionally the quieter colors made from them. */
export interface Colors {
  paper: string;
  ink: string;
  accent: string;
  muted?: string;
  panel?: string;
  rule?: string;
  /**
   * The livelier themes' own (#276). A theme without them looks as it did before they were added:
   * its bars are its panel with its text, a filled button is its text's color with its paper's on it,
   * and the rest as derive() makes them.
   */
  /** Bars of a color of their own, and their text and quieter text. The page's tokens are made again for what's on them. */
  bar?: { color: string; ink: string; muted: string };
  /** A filled button's color, and its text's. */
  fill?: { color: string; ink: string };
  /** How strongly notes are tinted, from livelier hues; at most, as a note's text still reads. */
  notes?: number;
  /** How strong a selection is, as the links' color's alpha. */
  selection?: number;
  /** The shelf's board and its front edge, instead of the panel's tone. */
  shelf?: { color: string; edge: string };
}

export type PaletteId = "paper" | "study" | "slate" | "moss" | "brighter" | "harbor" | "lagoon" | "marigold" | "contrast";
/** What <html data-palette> names: a theme, or a writer's own colors. */
export type PaletteChoice = PaletteId | "own";

export interface Theme {
  id: PaletteChoice;
  name: string;
  /** What it looks like, in a few words. */
  line: string;
  /** The contrast every text color keeps on every surface: 4.5 (WCAG AA), or 7 (AAA) for Contrast. */
  minimum: number;
  light: Colors;
  dark: Colors;
}

/** Paper's tokens, as the stylesheets set them (a test holds the two together). */
export const PAPER: Record<Mode, Tokens> = {
  light: {
    ink: "#1f1d1a",
    muted: "#5f5a52",
    accent: "#2c5d8f",
    "accent-soft": "rgb(44 93 143 / 0.1)",
    "raw-bg": "rgb(31 29 26 / 0.05)",
    selection: "rgb(44 93 143 / 0.22)",
    rule: "#ddd6ca",
    paper: "#faf8f4",
    panel: "#f1ede5",
    raised: "#ffffff",
    danger: "#a3271d",
    "danger-soft": "rgb(163 39 29 / 0.09)",
    ok: "#2f6b3a",
    warn: "#8a5300",
    "warn-soft": "rgb(138 83 0 / 0.1)",
    shelf: "#dccfb8",
    "shelf-edge": "#c2b294",
    "series-1": "#2a78d6",
    "series-2": "#eb6834",
    "series-3": "#1baf7a",
    "series-4": "#eda100",
    "series-5": "#e87ba4",
    "series-6": "#008300",
    "series-7": "#6250d6",
    "series-8": "#e34948",
    "note-red": "#f7d9d3",
    "note-orange": "#fadfc4",
    "note-yellow": "#f6eab2",
    "note-green": "#dbeac6",
    "note-teal": "#cbe7e1",
    "note-blue": "#d6e3f4",
    "note-purple": "#e5dcf2",
    "note-gray": "#e6e2db",
    bar: "#f1ede5",
    "bar-ink": "#1f1d1a",
    "bar-muted": "#5f5a52",
    "accent-fill": "#1f1d1a",
    "on-accent": "#faf8f4",
    focus: "#698caf",
  },
  dark: {
    ink: "#e8e4dc",
    muted: "#a9a399",
    accent: "#8cb8e6",
    "accent-soft": "rgb(140 184 230 / 0.14)",
    "raw-bg": "rgb(232 228 220 / 0.07)",
    selection: "rgb(140 184 230 / 0.3)",
    rule: "#3a3732",
    paper: "#1b1a18",
    panel: "#24221f",
    raised: "#2b2925",
    danger: "#f2978e",
    "danger-soft": "rgb(242 151 142 / 0.12)",
    ok: "#8fd19e",
    warn: "#f0bf6c",
    "warn-soft": "rgb(240 191 108 / 0.12)",
    shelf: "#3a342c",
    "shelf-edge": "#4a4238",
    "series-1": "#3987e5",
    "series-2": "#d95926",
    "series-3": "#199e70",
    "series-4": "#c98500",
    "series-5": "#d55181",
    "series-6": "#008300",
    "series-7": "#9085e9",
    "series-8": "#e66767",
    "note-red": "#4a2a26",
    "note-orange": "#493020",
    "note-yellow": "#3d3519",
    "note-green": "#2c3822",
    "note-teal": "#1e3935",
    "note-blue": "#233349",
    "note-purple": "#352a48",
    "note-gray": "#34322e",
    bar: "#24221f",
    "bar-ink": "#e8e4dc",
    "bar-muted": "#a9a399",
    "accent-fill": "#e8e4dc",
    "on-accent": "#1b1a18",
    focus: "#5e758b",
  },
};

/** The five themes the mock-ups agreed (#185), and the four livelier ones from #275's, before Contrast. */
export const THEMES: readonly Theme[] = [
  {
    id: "paper",
    name: "Paper",
    line: "Today's look, and the default",
    minimum: 4.5,
    light: { paper: "#faf8f4", ink: "#1f1d1a", accent: "#2c5d8f", muted: "#5f5a52", panel: "#f1ede5", rule: "#ddd6ca" },
    dark: { paper: "#1b1a18", ink: "#e8e4dc", accent: "#8cb8e6", muted: "#a9a399", panel: "#24221f", rule: "#3a3732" },
  },
  {
    id: "study",
    name: "Study",
    line: "Sepia and rust",
    minimum: 4.5,
    // Quiet text a shade darker than the mock-up's #6b5a45, which read at 4.3 on a selected row.
    light: { paper: "#f3ead7", ink: "#33281c", accent: "#8f3a14", muted: "#685743", panel: "#e9dec5", rule: "#d6c7a8" },
    dark: { paper: "#201a13", ink: "#ecdfc8", accent: "#e6a273", muted: "#b3a58d", panel: "#2a231a", rule: "#3d3326" },
  },
  {
    id: "slate",
    name: "Slate",
    line: "Cool grey and blue",
    minimum: 4.5,
    light: { paper: "#f7f8fa", ink: "#1b2130", accent: "#3451c6", muted: "#545d6e", panel: "#eceff4", rule: "#d5dae3" },
    dark: { paper: "#13161c", ink: "#dde2ea", accent: "#9fb3f7", muted: "#9aa3b2", panel: "#1b1f27", rule: "#2c323d" },
  },
  {
    id: "moss",
    name: "Moss",
    line: "Grey-green and leaf-green",
    minimum: 4.5,
    light: { paper: "#f4f5ee", ink: "#1e271c", accent: "#3a6a2c", muted: "#56604f", panel: "#e8eadf", rule: "#d3d7c6" },
    dark: { paper: "#151912", ink: "#dfe5d6", accent: "#a5d18e", muted: "#9ea896", panel: "#1d2219", rule: "#2f362a" },
  },
  {
    id: "brighter",
    name: "Brighter",
    line: "Paper with cobalt links and buttons, and stronger notes",
    minimum: 4.5,
    light: {
      paper: "#faf8f4", ink: "#1f1d1a", accent: "#1446b4", muted: "#5f5a52", panel: "#f1ede5", rule: "#ddd6ca",
      bar: { color: "#eae6f7", ink: "#1f1d1a", muted: "#544f62" }, fill: { color: "#1a5bd6", ink: "#ffffff" }, notes: 0.55, selection: 0.3,
    },
    dark: {
      paper: "#1b1a18", ink: "#e8e4dc", accent: "#7db0ff", muted: "#a9a399", panel: "#24221f", rule: "#3a3732",
      bar: { color: "#23263a", ink: "#e8e4dc", muted: "#aeb1c4" }, fill: { color: "#5b95f5", ink: "#0d1424" }, notes: 0.42, selection: 0.38,
    },
  },
  {
    id: "harbor",
    name: "Harbor",
    line: "Paper between deep-blue bars, with coral buttons",
    minimum: 4.5,
    light: {
      paper: "#faf8f4", ink: "#1f1d1a", accent: "#2747b5", muted: "#5f5a52", panel: "#f1ede5", rule: "#ddd6ca",
      bar: { color: "#203a8c", ink: "#ffffff", muted: "#c9d3f5" }, fill: { color: "#c2410c", ink: "#ffffff" }, notes: 0.45, selection: 0.26,
    },
    dark: {
      paper: "#1b1a18", ink: "#e8e4dc", accent: "#9db4ff", muted: "#a9a399", panel: "#24221f", rule: "#3a3732",
      bar: { color: "#2a3f86", ink: "#ffffff", muted: "#c9d3f5" }, fill: { color: "#ff8a5c", ink: "#1b1a18" }, notes: 0.38, selection: 0.34,
    },
  },
  {
    id: "lagoon",
    name: "Lagoon",
    line: "Sea-glass and teal, with magenta links",
    minimum: 4.5,
    light: {
      paper: "#f1f9f7", ink: "#0f2b2a", accent: "#960d5a", muted: "#43605c", panel: "#e0f1ed", rule: "#bfded7",
      // The bar a shade deeper than the mock-up's #0b6e66, where white read on the bar but not on a button or a chosen tab on it.
      bar: { color: "#0a6059", ink: "#ffffff", muted: "#c6ece6" }, fill: { color: "#b0136b", ink: "#ffffff" }, notes: 0.55, selection: 0.24,
      shelf: { color: "#9fd3c8", edge: "#6fb8aa" },
    },
    dark: {
      paper: "#0c1a1a", ink: "#def3ef", accent: "#ff7ab8", muted: "#93b3ae", panel: "#112524", rule: "#1f3b39",
      bar: { color: "#0e5a53", ink: "#ffffff", muted: "#bfe6df" }, fill: { color: "#ff7ab8", ink: "#2a0a19" }, notes: 0.42, selection: 0.34,
      shelf: { color: "#1d4a45", edge: "#2a6560" },
    },
  },
  {
    id: "marigold",
    name: "Marigold",
    line: "Warm yellow, violet and gold",
    minimum: 4.5,
    light: {
      paper: "#fff8e6", ink: "#2a1c04", accent: "#5f22c2", muted: "#66553a", panel: "#fcecc4", rule: "#efd89c",
      bar: { color: "#5b21b6", ink: "#ffffff", muted: "#ddd0fb" }, fill: { color: "#6a2bd1", ink: "#ffffff" }, notes: 0.55, selection: 0.24,
      shelf: { color: "#f0c75a", edge: "#d9a62b" },
    },
    dark: {
      paper: "#1c1609", ink: "#f8edd2", accent: "#c4a5ff", muted: "#bba98a", panel: "#261e0e", rule: "#3d3218",
      bar: { color: "#4c1d95", ink: "#ffffff", muted: "#ddd0fb" }, fill: { color: "#ffc53d", ink: "#1c1609" }, notes: 0.4, selection: 0.34,
      shelf: { color: "#5a4515", edge: "#7a5e1c" },
    },
  },
  {
    id: "contrast",
    name: "Contrast",
    line: "Strongest contrast, for low vision",
    minimum: 7,
    light: { paper: "#ffffff", ink: "#000000", accent: "#0033b3", muted: "#333333", panel: "#f0f0f0", rule: "#767676" },
    dark: { paper: "#000000", ink: "#ffffff", accent: "#ffd23f", muted: "#d0d0d0", panel: "#141414", rule: "#8a8a8a" },
  },
];

export const themeById = (id: string): Theme | undefined => THEMES.find((t) => t.id === id && id !== "own");

/** A writer's own paper, text and links for one mode (#191): the rest is made from them. */
export interface OwnColors {
  paper: string;
  ink: string;
  accent: string;
}

/** A writer's own colors, light and dark, and the theme they started from. */
export interface Own {
  from: PaletteId;
  light: OwnColors;
  dark: OwnColors;
}

export type Role = keyof OwnColors;

/**
 * The short lists a writer's own colors are picked from, besides a hex code (#186): the themes' own,
 * and a few more. One link color in each reads on few papers, and is made to by its nearest shade.
 */
export const SWATCHES: Record<Mode, Record<Role, readonly string[]>> = {
  light: {
    paper: ["#faf8f4", "#f3ead7", "#f7f8fa", "#f4f5ee", "#ffffff", "#fdf6e3"],
    ink: ["#1f1d1a", "#33281c", "#1b2130", "#1e271c", "#000000", "#4a4640"],
    accent: ["#2c5d8f", "#8f3a14", "#3451c6", "#3a6a2c", "#7a3d8f", "#e0b84a"],
  },
  dark: {
    paper: ["#1b1a18", "#201a13", "#13161c", "#151912", "#000000", "#002b36"],
    ink: ["#e8e4dc", "#ecdfc8", "#dde2ea", "#dfe5d6", "#ffffff", "#8a857c"],
    accent: ["#8cb8e6", "#e6a273", "#9fb3f7", "#a5d18e", "#d2a8e6", "#3451c6"],
  },
};

/** "#rrggbb", lower case; anything else isn't a color here. */
export const isHex = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/.test(value);

/** A writer's own colors, starting from a theme's paper, text and links. */
export function ownFrom(theme: Theme): Own {
  const pick = ({ paper, ink, accent }: Colors): OwnColors => ({ paper, ink, accent });
  return { from: theme.id === "own" ? "paper" : theme.id, light: pick(theme.light), dark: pick(theme.dark) };
}

/** A record's own colors, if they're whole and colors. */
export function ownOf(value: unknown): Own | undefined {
  if (!value || typeof value !== "object") return undefined;
  const own = value as Partial<Own>;
  const whole = (c: unknown) => !!c && typeof c === "object" && (["paper", "ink", "accent"] as const).every((r) => isHex((c as Record<string, unknown>)[r]));
  return whole(own.light) && whole(own.dark) ? { from: own.from && themeById(own.from) ? own.from : "paper", light: own.light!, dark: own.dark! } : undefined;
}

/** The theme a writer's own colors make: every token derived at WCAG AA. */
export const ownTheme = (own: Own): Theme => ({ id: "own", name: "Your own", line: "Your colors from a short list, checked as you pick", minimum: 4.5, light: own.light, dark: own.dark });

// Colors as numbers: "#rrggbb" ⇄ [r, g, b].

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const hex = (c: readonly number[]) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;

/** `a` moved `w` of the way to `b` (0 is `a`, 1 is `b`). */
export function mix(a: string, b: string, w: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return hex(x.map((v, i) => v + (y[i]! - v) * w));
}

/** `color` at `alpha`, as CSS writes it. */
const alpha = (color: string, a: number) => `rgb(${rgb(color).join(" ")} / ${a})`;

/** WCAG's relative luminance. */
export function luminance(color: string): number {
  const [r, g, b] = rgb(color).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG's contrast ratio of two colors, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Whether a paper is dark: text on it is light. */
export const isDark = (paper: string) => luminance(paper) < 0.2;

/**
 * A boxed text line's focus border (#380): `accent` faded toward `toward` (the box's own surface) as
 * far as it still shows against every one of `surfaces` at `minimum`, the 3 : 1 WCAG asks of a
 * control's outline. The full links' color read as a bright ring there, in every theme.
 */
export function focusShade(accent: string, toward: string, surfaces: readonly string[], minimum: number): string {
  const shows = (c: string) => surfaces.every((s) => contrast(c, s) >= minimum);
  let shade = accent;
  for (let step = 1; step <= 100; step++) {
    const next = mix(accent, toward, step / 100);
    if (!shows(next)) break;
    shade = next;
  }
  return shade;
}

/** The contrast a focus border keeps: 3 : 1, or 4.5 : 1 in a theme for low vision. */
export const focusMinimum = (minimum: number) => (minimum >= 7 ? 4.5 : 3);

/**
 * The nearest shade of `color` that reads at `minimum` on every one of `surfaces`: the color itself
 * if it does, else moved a step at a time toward black on light paper, toward white on dark.
 */
export function readable(color: string, surfaces: readonly string[], minimum: number): string {
  const worst = (c: string) => Math.min(...surfaces.map((s) => contrast(c, s)));
  // A mid-tone paper may read better the other way; failing both, the end that reads best.
  const ends = isDark(surfaces[0]!) ? ["#ffffff", "#000000"] : ["#000000", "#ffffff"];
  for (const to of ends) {
    for (let step = 0; step <= 100; step++) {
      const shade = mix(color, to, step / 100);
      if (worst(shade) >= minimum) return shade;
    }
  }
  return worst(ends[0]!) >= worst(ends[1]!) ? ends[0]! : ends[1]!;
}

/** `color` at `a` over `surface`, as the eye sees it. */
const over = (color: string, a: number, surface: string) => mix(surface, color, a);

/**
 * Every token from a theme's few colors. Text, links and quiet text keep `minimum` on paper, panel
 * and raised; the status colors are Paper's, moved to their nearest readable shade; the chart series
 * stay Paper's, which were checked for color blindness on light and dark surfaces. Whether the
 * result is light or dark goes by the paper, whichever mode it's for.
 */
export function derive(colors: Colors, minimum = 4.5): Tokens {
  const { paper } = colors;
  const dark = isDark(paper);
  const mode: Mode = dark ? "dark" : "light";
  const panel = colors.panel ?? mix(paper, colors.ink, 0.05);
  const raised = dark ? mix(paper, colors.ink, 0.08) : mix(paper, "#ffffff", 0.75);
  const surfaces = [paper, panel, raised];
  // A color's text sits on its own soft tint too: a link on a mention's, a warning in its box. The
  // tint is made from the shade chosen, so check again until the shade reads on its own tint.
  const onTint = (color: string, tint?: number) => {
    let shade = readable(color, surfaces, minimum);
    for (let i = 0; tint && i < 10; i++) {
      const next = readable(shade, [...surfaces, ...surfaces.map((s) => over(shade, tint, s))], minimum);
      if (next === shade) break;
      shade = next;
    }
    return shade;
  };
  const soft = { accent: dark ? 0.14 : 0.1, danger: dark ? 0.12 : 0.09, warn: dark ? 0.12 : 0.1 };
  const accent = onTint(colors.accent, soft.accent);
  // Text sits on a selected row's tint too, the link color's; quiet text in a list or the outline
  // (a chapter's word count), on paper or panel.
  const selected = surfaces.map((s) => over(accent, soft.accent, s));
  const ink = readable(colors.ink, [...surfaces, ...selected], minimum);
  const muted = readable(colors.muted ?? mix(ink, paper, 0.4), [...surfaces, ...selected.slice(0, 2)], minimum);
  const base = PAPER[mode];
  const danger = onTint(base.danger, soft.danger);
  const warn = onTint(base.warn, soft.warn);
  const ground = dark ? paper : panel;
  const bar = colors.bar?.color ?? panel;
  const fill = colors.fill?.color ?? ink;
  return {
    ink,
    muted,
    accent,
    "accent-soft": alpha(accent, soft.accent),
    "raw-bg": alpha(ink, dark ? 0.07 : 0.05),
    selection: alpha(accent, colors.selection ?? (dark ? 0.3 : 0.22)),
    rule: colors.rule ?? mix(paper, ink, 0.15),
    paper,
    panel,
    raised,
    danger,
    "danger-soft": alpha(danger, soft.danger),
    ok: onTint(base.ok),
    warn,
    "warn-soft": alpha(warn, soft.warn),
    shelf: colors.shelf?.color ?? mix(ground, ink, 0.12),
    "shelf-edge": colors.shelf?.edge ?? mix(ground, ink, dark ? 0.2 : 0.24),
    "series-1": base["series-1"],
    "series-2": base["series-2"],
    "series-3": base["series-3"],
    "series-4": base["series-4"],
    "series-5": base["series-5"],
    "series-6": base["series-6"],
    "series-7": base["series-7"],
    "series-8": base["series-8"],
    // A mention in a colored note is a link on its tint, over the note's color.
    ...noteShades(paper, [ink, muted, accent], minimum, { accent, soft: soft.accent }, colors.notes),
    bar,
    "bar-ink": readable(colors.bar?.ink ?? ink, [bar], minimum),
    "bar-muted": readable(colors.bar?.muted ?? muted, [bar], minimum),
    "accent-fill": fill,
    "on-accent": readable(colors.fill?.ink ?? paper, [fill], minimum),
    focus: focusShade(accent, raised, surfaces, focusMinimum(minimum)),
  };
}

/** The colors a note may have (D24), in the order the picker shows them. */
export const NOTE_COLORS = ["red", "orange", "yellow", "green", "teal", "blue", "purple", "gray"] as const;
type NoteToken = `note-${(typeof NOTE_COLORS)[number]}`;

/** Each note color's hue, which a theme's paper is tinted with. Paper's own shades are the mock-ups' (#221). */
const NOTE_HUES: Record<(typeof NOTE_COLORS)[number], string> = {
  red: "#d9534a",
  orange: "#e8873a",
  yellow: "#e3c13b",
  green: "#6aa84f",
  teal: "#3fa596",
  blue: "#4a86d4",
  purple: "#8e6ccf",
  gray: "#8a8580",
};

/** The livelier themes' hues (#275): stronger, for notes that show their color. */
const LIVELY_HUES: Record<(typeof NOTE_COLORS)[number], string> = {
  red: "#e0453a",
  orange: "#f08a24",
  yellow: "#f2c522",
  green: "#5cb043",
  teal: "#1fb3a0",
  blue: "#3b82e8",
  purple: "#8b5cf6",
  gray: "#8a8580",
};

/**
 * A theme's note colors: its paper tinted with each hue, the tint lessened until text, quiet text
 * and links all read on it at `minimum`, and `link`'s color on its own soft tint over it (a mention). At no tint it's the paper, where they read already, so every
 * shade reads, whatever the paper. `lively` starts from the livelier hues at that strength (#276).
 */
export function noteShades(paper: string, text: readonly string[], minimum: number, link?: { accent: string; soft: number }, lively?: number): Record<NoteToken, string> {
  const strength = lively ?? (isDark(paper) ? 0.24 : 0.3);
  const hues = lively === undefined ? NOTE_HUES : LIVELY_HUES;
  const reads = (tinted: string) => text.every((t) => contrast(t, tinted) >= minimum) && (!link || contrast(link.accent, over(link.accent, link.soft, tinted)) >= minimum);
  const shade = (hue: string) => {
    for (let step = Math.round(strength * 100); step > 0; step--) {
      const tinted = mix(paper, hue, step / 100);
      if (reads(tinted)) return tinted;
    }
    return paper;
  };
  return Object.fromEntries(NOTE_COLORS.map((c) => [`note-${c}`, shade(hues[c])])) as Record<NoteToken, string>;
}

/** A theme's tokens in a mode: Paper's as the stylesheets set them, the others made by derive(). */
export const tokensOf = (theme: Theme, mode: Mode): Tokens => (theme.id === "paper" ? PAPER[mode] : derive(theme[mode], theme.minimum));

/** The tokens that the text and controls on a bar paint with: made again for a bar of its own color. */
export const ON_BAR = ["ink", "muted", "accent", "accent-soft", "raw-bg", "selection", "rule", "paper", "panel", "raised", "danger", "danger-soft", "ok", "warn", "warn-soft"] as const satisfies readonly Token[];

/**
 * What's on a theme's bars, when they're a color of their own (#276): every token made from the bar as
 * if it were the paper, with its text and quieter text, and the page's links where they read on it.
 * Undefined for a theme whose bars are its panel: what's on them is the page's.
 */
export function barTokensOf(theme: Theme, mode: Mode): Tokens | undefined {
  const own = theme[mode].bar;
  if (!own) return undefined;
  const { accent } = tokensOf(theme, mode);
  return derive({ paper: own.color, ink: own.ink, muted: own.muted, accent: contrast(accent, own.color) >= theme.minimum ? accent : own.ink }, theme.minimum);
}

const block = (selector: string, tokens: Tokens, names: readonly Token[] = TOKENS, more = `  color-scheme: ${isDark(tokens.paper) ? "dark" : "light"};\n`) =>
  `${selector} {\n${names.map((t) => `  --ghw-${t}: ${tokens[t]};\n`).join("")}${more}}\n`;

/**
 * A theme's rules for one of its places (`at`): its tokens, and for bars of their own color, what's
 * on them (`.ghw-bar`) and, within a bar, what opens from it (a menu, a popover) back to the page's.
 */
function rules(at: string, theme: Theme, mode: Mode): string {
  const page = tokensOf(theme, mode);
  const bar = barTokensOf(theme, mode);
  if (!bar) return block(at, page);
  const popups = `${at} .ghw-bar :is([data-radix-popper-content-wrapper], [role="dialog"])`;
  return [
    block(at, page),
    block(`${at} .ghw-bar`, bar, ON_BAR, `  background-color: ${page.bar};\n  color: ${bar.ink};\n`),
    block(popups, page, ON_BAR, `  color: ${page.ink};\n`),
  ].join("");
}

/**
 * The rules that paint a theme when <html data-palette> names it, in the stylesheets' three places:
 * light; dark when the system is and the writer hasn't chosen light; dark when the writer has chosen
 * it. `html:root` outweighs the stylesheets' `:root` rules whatever their order.
 */
export function themeCss(theme: Theme): string {
  const at = `html:root[data-palette="${theme.id}"]`;
  return [
    rules(at, theme, "light"),
    `@media (prefers-color-scheme: dark) {\n${rules(`${at}:not([data-theme="light"])`, theme, "dark")}}\n`,
    rules(`${at}[data-theme="dark"]`, theme, "dark"),
  ].join("");
}

/** Every theme's rules but Paper's, which the stylesheets hold. */
export const themesCss = () => THEMES.filter((t) => t.id !== "paper").map(themeCss).join("");
