import type { SidebarFile } from "./sidebar.ts";
import type { EntryFieldDef } from "./ids.ts";

// File shapes of the book repository format, mirroring packages/core/schemas.
// Keep these in sync with the JSON Schemas; test/schemas.test.ts checks the examples.

/** One of the book's kind's statuses (BookKind.statuses): a novel's are idea, outlined, drafted, revised and final. */
export type PieceStatus = string;

/** When something happens: a date (`at`: its day, with a time or not, or only its year, or its year and month) or a day of the story. */
export type StoryTime = { at: string } | { day: number; time?: string };

export interface NovelFile {
  schema_version: number;
  id: string;
  title: string;
  author?: string;
  /** The cover image, a repository path (the app saves images/cover.jpg). */
  cover?: string;
  /** BCP 47; default "en". */
  language?: string;
  /** The length to reach, by when, and the words a day aimed for. */
  target?: { words?: number; date?: string; daily?: number };
  entity_types?: CustomEntityTypeFile[];
  /** The fields of the kind's types, by type key, in place of the kind's (D18). */
  entity_fields?: Record<string, EntryFieldDef[]>;
  relationship_types?: RelationshipTypeFile[];
  calendar?: { start?: string };
  /** How long a plotline may go unmentioned before the swimlanes show a gap. */
  plotline_gap?: { scenes: number } | { words: number };
  /** The writer's arrangement of the sidebar (#63). */
  sidebar?: SidebarFile;
  /** Whether the book's tasks are mirrored to its GitHub issues (D26). */
  tasks?: { github?: boolean };
}

export interface CustomEntityTypeFile {
  key: string;
  prefix: string;
  folder: string;
  label?: string;
  color?: string;
  /** Its entries are events (D31): each has a time of its own. */
  is?: "happening";
  /** Its entries' fields, in order (D18). */
  fields?: EntryFieldDef[];
}

export interface RelationshipTypeFile {
  key: string;
  label?: string;
  inverse_label?: string;
  symmetric?: boolean;
  from_types?: string[];
  to_types?: string[];
  /** How diagrams draw it. */
  style?: RelationshipStyle;
}

/**
 * A colour from the chart palette (series-1 … series-8, each with a light and a dark step) and a line
 * style, for drawing a relationship. The older names (accent, danger, ok, warn, ink, muted) still
 * read, each as its nearest slot.
 */
export interface RelationshipStyle {
  color?: "series-1" | "series-2" | "series-3" | "series-4" | "series-5" | "series-6" | "series-7" | "series-8" | "accent" | "danger" | "ok" | "warn" | "ink" | "muted";
  line?: "solid" | "dashed" | "dotted";
}

export type ManuscriptOrderFile = { parts: string[] } | { chapters: string[] };

export interface PartFile {
  id: string;
  title: string;
  synopsis?: string;
  chapters: string[];
}

export interface ChapterFile {
  id: string;
  title?: string;
  synopsis?: string;
  scenes: string[];
}

export type PlotlineRefFile = string | { id: string; weight?: "major" | "minor"; beat?: string };
export type ThemeRefFile = string | { id: string; strength?: number; note?: string };

export interface SceneFrontMatter {
  id: string;
  title: string;
  synopsis?: string;
  status?: PieceStatus;
  pov?: string;
  characters?: string[];
  locations?: string[];
  plotlines?: PlotlineRefFile[];
  themes?: ThemeRefFile[];
  when?: StoryTime;
  duration?: string;
  tags?: string[];
}

export interface EntityFrontMatter {
  id: string;
  name: string;
  aliases?: string[];
  summary?: string;
  image?: string;
  /** Where thumbnails of the image centre: x and y, fractions of its width and height. */
  image_focus?: [number, number];
  /** A list of IDs (an entries field, D18). */
  fields?: Record<string, string | number | boolean | string[]>;
  tags?: string[];
}

export interface RelationshipRecord {
  id: string;
  from: string;
  to: string;
  type: string;
  since?: string;
  until?: string;
  note?: string;
}

export interface RelationshipsFile {
  relationships: RelationshipRecord[];
}

export interface LayoutsFile {
  layouts: Record<string, { nodes: Record<string, { x: number; y: number }> }>;
}

export type Severity = "error" | "warning";

export interface Diagnostic {
  severity: Severity;
  code: string;
  message: string;
  /** Repository-relative path of the file concerned, if any. */
  file?: string;
  /** JSON pointer within the file's data, if any. */
  pointer?: string;
  /** 1-based line number in the file, if known. */
  line?: number;
}

/** compile.yaml: how the manuscript is compiled (heffrey78/gh-writer#19). */
export interface CompileFile {
  presets: Record<string, CompilePreset>;
}

export interface CompilePreset {
  title_page?: { author?: string; contact?: string[]; surname?: string; short_title?: string };
  /** Between scenes, and for a break within one. Default "#". */
  scene_break?: string;
  /** Default "number-and-title". */
  chapter_heading?: "number-and-title" | "number" | "title";
  /** Markdown files before and after the chapters. */
  front?: string[];
  back?: string[];
  /** On the title page: "rounded" (default, as manuscript format asks), "exact" or "none". */
  word_count?: "rounded" | "exact" | "none";
}
