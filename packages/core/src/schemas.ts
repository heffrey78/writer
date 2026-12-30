import Ajv2020 from "ajv/dist/2020.js";
import type { ErrorObject, ValidateFunction } from "ajv";
import common from "../schemas/common.schema.json" with { type: "json" };
import book from "../schemas/book.schema.json" with { type: "json" };
import manuscriptOrder from "../schemas/manuscript-order.schema.json" with { type: "json" };
import part from "../schemas/part.schema.json" with { type: "json" };
import chapter from "../schemas/chapter.schema.json" with { type: "json" };
import scene from "../schemas/scene.schema.json" with { type: "json" };
import entity from "../schemas/entity.schema.json" with { type: "json" };
import relationships from "../schemas/relationships.schema.json" with { type: "json" };
import note from "../schemas/note.schema.json" with { type: "json" };
import task from "../schemas/task.schema.json" with { type: "json" };
import layouts from "../schemas/layouts.schema.json" with { type: "json" };
import compile from "../schemas/compile.schema.json" with { type: "json" };
import { kindByKey, schemaKey, startLevels, NOVEL_KIND, type BookKind, type FieldDef, type LevelDef } from "./kinds.ts";
import { fileTypesOf, recordTypesOf } from "./modules.ts";
import type { Diagnostic } from "./types.ts";

export const SCHEMAS = {
  book,
  "manuscript-order": manuscriptOrder,
  part,
  chapter,
  scene,
  entity,
  relationships,
  note,
  task,
  layouts,
  compile,
} as const;

export type SchemaKind = keyof typeof SCHEMAS;

/**
 * A schema as books of `bookKind` have it. The committed schemas are a novel's; a scene's statuses
 * are its kind's. A module's record type has its own (`<key>`), and so does a module's file type.
 */
export function schemaFor(name: SchemaKind | string, bookKind: BookKind): object {
  const level = bookKind.levels.find((l) => l.key === name);
  if (level) return sectionSchema(bookKind, level);
  for (const t of recordTypesOf(bookKind)) {
    if (name === t.key) return t.schema;
  }
  const file = fileTypesOf(bookKind).find((t) => t.key === name);
  if (file) return file.schema;
  if (name === "manuscript-order") return orderSchema(bookKind);
  if (name === "scene") return pieceSchema(bookKind);
  return SCHEMAS[name as SchemaKind];
}

const ref = (def: string) => ({ $ref: `common.schema.json#/$defs/${def}` });
/** Where the schemas' $ids are: common.schema.json's folder, so their $refs to it resolve. */
const BASE = common.$id.slice(0, common.$id.lastIndexOf("/") + 1);

/** _<level>.yaml: its ID, title, synopsis, its status and fields (D23), and its children under the next level's (or the pieces') list. */
function sectionSchema(kind: BookKind, level: LevelDef): object {
  const next = kind.levels[kind.levels.indexOf(level) + 1];
  const list = next ? next.list : kind.piece.list;
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: `${BASE}${level.key}.schema.json`,
    title: `_${level.key}.yaml`,
    type: "object",
    properties: {
      id: ref("id"),
      title: ref(level.titled ? "nonEmptyText" : "text"),
      synopsis: ref("text"),
      ...(level.statuses?.length ? { status: { enum: level.statuses.map((s) => s.key) } } : {}),
      ...fieldProperties(level.fields ?? []),
      [list]: ref("orderList"),
    },
    required: ["id", ...(level.titled ? ["title"] : []), list],
    additionalProperties: false,
  };
}

/** A piece's front matter: what every kind's has (id, title, synopsis, status, tags), then the kind's fields. */
function pieceSchema(kind: BookKind): object {
  const properties: Record<string, object> = {
    id: ref("id"),
    title: ref("nonEmptyText"),
    synopsis: ref("text"),
    status: { enum: kind.statuses.map((s) => s.key) },
  };
  Object.assign(properties, fieldProperties(kind.fields, !!kind.words.time?.flashback));
  properties["tags"] = ref("tags");
  return { $schema: scene.$schema, $id: scene.$id, title: scene.title, type: "object", properties, required: ["id", "title"], additionalProperties: false };
}

/** The schema of declared fields' values, by key, a piece's or a section's; with `flashbacks`, story time's answer that a piece isn't part of one. */
function fieldProperties(fields: readonly FieldDef[], flashbacks = false): Record<string, object> {
  const properties: Record<string, object> = {};
  for (const f of fields) {
    const t = f.type;
    if (t.kind === "entity") properties[f.key] = ref("id");
    else if (t.kind === "own-entities") properties[f.key] = ref("idList");
    // Written by hand without quotes, `4` is a number in YAML: it's read as its text (textValue).
    else if (t.kind === "text") properties[f.key] = { anyOf: [ref("text"), { type: "number" }] };
    else if (t.kind === "story-time") {
      properties[f.key] = ref("storyTime");
      properties[t.durationKey] = ref("duration");
      if (flashbacks && t.apartKey) properties[t.apartKey] = ref("id");
    } else if (!t.item?.length) properties[f.key] = ref("idList");
    else {
      // Each item a plain ID, or an object with its ID and what it carries.
      const item = Object.fromEntries(
        t.item.map((p) => [p.key, p.kind === "choice" ? { enum: [...p.values] } : p.kind === "scale" ? { type: "integer", minimum: p.min, maximum: p.max } : ref("text")]),
      );
      properties[f.key] = {
        type: "array",
        items: { if: { type: "string" }, then: ref("id"), else: { type: "object", properties: { id: ref("id"), ...item }, required: ["id"], additionalProperties: false } },
      };
    }
  }
  return properties;
}

/** _order.yaml: exactly one list, of the level the book starts at. */
function orderSchema(kind: BookKind): object {
  const lists = startLevels(kind).map((l) => l.list);
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: `${BASE}manuscript-order.schema.json`,
    title: `${kind.folders.content}/_order.yaml`,
    description: `Top-level reading order: ${lists.length > 1 ? `exactly one of ${lists.join(" or ")}` : lists[0]}.`,
    type: "object",
    properties: Object.fromEntries(lists.map((l) => [l, ref("orderList")])),
    minProperties: 1,
    maxProperties: 1,
    additionalProperties: false,
  };
}

/** The schemas a book of `bookKind` has: one for each of its kind's levels in place of a novel's part and chapter, and its modules' records' and files'. */
const schemaNames = (bookKind: BookKind) => [
  ...(Object.keys(SCHEMAS) as string[]).filter((n) => n !== "part" && n !== "chapter"),
  ...bookKind.levels.map((l) => l.key),
  ...recordTypesOf(bookKind).map((t) => t.key),
  ...fileTypesOf(bookKind).map((t) => t.key),
];

/** How every schema is compiled, here and ahead of time (scripts/compile-schemas.ts). */
export const AJV_OPTIONS = { allErrors: true, strict: true, strictRequired: false, allowUnionTypes: true } as const;

/** A kind's schemas, by name, and the common one they refer to: what its validators are compiled from. */
export function schemasOf(bookKind: BookKind): { common: object; schemas: [string, object][] } {
  return { common, schemas: schemaNames(bookKind).map((name) => [name, schemaFor(name, bookKind)]) };
}

/** A fingerprint of a kind's schemas (FNV-1a, 64-bit): validators compiled ahead of time for it are used only while it matches. */
export function schemaFingerprint(bookKind: BookKind): string {
  const text = JSON.stringify(schemasOf(bookKind));
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) h = BigInt.asUintN(64, (h ^ BigInt(text.charCodeAt(i))) * 0x100000001b3n);
  return h.toString(16).padStart(16, "0");
}

/** Validators compiled ahead of time, by kind, where code can't be compiled at run time (a page's CSP: the engine in a browser, #51). */
const ahead = new Map<string, { fingerprint: string; validators: Record<string, ValidateFunction> }>();

/** Give the validators compiled ahead of time for a kind (@writer/kinds/compiled-schemas does it for the shipped kinds). */
export function useCompiledSchemas(kindKey: string, fingerprint: string, validators: Record<string, ValidateFunction>): void {
  ahead.set(kindKey, { fingerprint, validators });
  compiled.delete(kindKey);
}

/** The compiled schemas, for each kind of book: one Ajv each, since the schemas share their $ids. */
const compiled = new Map<string, Map<string, ValidateFunction>>();

function validators(bookKind: BookKind): Map<string, ValidateFunction> {
  const key = schemaKey(bookKind);
  const done = compiled.get(key);
  if (done) return done;
  const given = ahead.get(key);
  if (given && given.fingerprint === schemaFingerprint(bookKind)) {
    const map = new Map(Object.entries(given.validators));
    compiled.set(key, map);
    return map;
  }
  const ajv = new Ajv2020.default(AJV_OPTIONS);
  ajv.addSchema(common);
  const map = new Map<string, ValidateFunction>();
  for (const name of schemaNames(bookKind)) map.set(name, ajv.compile(schemaFor(name, bookKind)));
  compiled.set(key, map);
  return map;
}

/**
 * Check parsed file data against its schema, as a book of `bookKind` has it (by default a novel's).
 * Unknown fields are reported as W_UNKNOWN_KEY warnings; every other violation is an
 * E_SCHEMA error.
 */
export function checkSchema(kind: SchemaKind | string, data: unknown, file?: string, bookKind: BookKind = kindByKey(NOVEL_KIND)): Diagnostic[] {
  const validate = validators(bookKind).get(kind);
  if (!validate) throw new Error(`A ${bookKind.label.toLowerCase()} has no schema “${kind}”`);
  if (validate(data)) return [];
  return (validate.errors ?? []).flatMap((e) => toDiagnostic(kind, e, file, bookKind));
}

function toDiagnostic(kind: string, e: ErrorObject, file: string | undefined, bookKind: BookKind): Diagnostic[] {
  // An if/then/else failure is always accompanied by the specific errors from the taken branch.
  if (e.keyword === "if") return [];
  const at = (pointer: string) => (pointer ? ` at ${pointer}` : "");
  const base = { file, pointer: e.instancePath || undefined };

  if (e.keyword === "additionalProperties") {
    const key = String(e.params["additionalProperty"]);
    return [{
      ...base,
      severity: "warning",
      code: "W_UNKNOWN_KEY",
      pointer: `${e.instancePath}/${key}`,
      message: `Unknown field "${key}"${at(e.instancePath)}`,
    }];
  }
  if (kind === "manuscript-order" && (e.keyword === "minProperties" || e.keyword === "maxProperties")) {
    const lists = startLevels(bookKind).map((l) => `\`${l.list}\``);
    return [{ ...base, severity: "error", code: "E_SCHEMA", message: lists.length > 1 ? `Must list exactly one of ${lists.join(" or ")}` : `Must list ${lists[0]}` }];
  }
  if (e.keyword === "required") {
    const key = String(e.params["missingProperty"]);
    return [{ ...base, severity: "error", code: "E_SCHEMA", message: `Missing required field "${key}"${at(e.instancePath)}` }];
  }
  if (e.keyword === "pattern" && isIdSchema(e.schemaPath)) {
    return [{ ...base, severity: "error", code: "E_SCHEMA", message: `Not a valid ID${at(e.instancePath)}: ${JSON.stringify(e.data)}` }];
  }
  const detail = e.keyword === "enum" ? ` (${(e.params["allowedValues"] as unknown[]).join(", ")})` : "";
  return [{ ...base, severity: "error", code: "E_SCHEMA", message: `Value${at(e.instancePath)} ${e.message}${detail}` }];
}

function isIdSchema(schemaPath: string): boolean {
  return schemaPath.includes("#/$defs/id/");
}
