import { canNest } from "./nesting.ts";
import { LISTABLE, reservedPrefixes, type EntityTypeDef, type EntryFieldDef } from "./ids.ts";
import { fieldLabel, HOLDS } from "./entry-fields.ts";
import { storyTimeValue } from "./fields.ts";
import { kindByKey, knownKind, shapeIn, startLevels, NOVEL_KIND, type BookKind, type ItemProp, type LevelDef } from "./kinds.ts";
import { fileTypesOf, logTypesOf, readModuleLog, recordTypesOf, withModules } from "./modules.ts";
import { inOlderFormat, LINKS_FORMAT, MANIFEST, OLDER_FORMAT, readManifest, SCHEMA_VERSION } from "./manifest.ts";
import { isNoteColor, NOTE_COLORS, type Section, type Entity, type ListItem, type FieldChange, type Book, type ModuleRecord, type Relationship, type Piece, type ThemeRef } from "./model.ts";
import { PICTURE_DESCRIPTIONS_FILE, readPictureDescriptions } from "./picture-descriptions.ts";
import { judgementFiles, readDifferent, readNotNames } from "./judgements.ts";
import { parseMarkdown, parseYaml } from "./parse.ts";
import { checkSchema, type SchemaKind } from "./schemas.ts";
import { joinPath, type FileSource } from "./source.ts";
import { DONE_FILE, readLog, readTask, TASKS_FOLDER } from "./tasks.ts";
import { firstWords, UNTITLED_NOTE, untitledNote } from "./words.ts";
import type { CompileFile, Diagnostic, NovelFile, RelationshipTypeFile, PieceStatus } from "./types.ts";

/**
 * The kind of the book in `source`, from its manifest, for what needs its folders or words without
 * loading it. Undefined without one, or for a kind this build doesn't ship.
 */
export async function kindOf(source: Pick<FileSource, "read"> & Partial<Pick<FileSource, "list">>): Promise<BookKind | undefined> {
  const manifest = await readManifest(source);
  const kind = manifest?.kind === undefined ? undefined : knownKind(manifest.kind);
  // In the shape its files are in (D23), where the source can say.
  return kind && source.list ? shapeIn(source as Pick<FileSource, "list" | "read">, kind) : kind;
}

/**
 * Load a book's repository into a story model, as the kind of book its manifest names (D15): book.yaml's
 * `kind`. `kind` reads it as another kind (tests). A book in format 1 or 2 (novel.yaml) isn't read:
 * that's all it reports (E_OLDER_FORMAT).
 *
 * Loading never throws on bad content: parse, schema and structure problems are
 * collected in `novel.diagnostics`, and the model holds whatever could be read.
 * Cross-reference checks are done separately by `validateBook`.
 */
export async function loadBook(source: FileSource, kind?: BookKind): Promise<Book> {
  const diagnostics: Diagnostic[] = [];
  const manifest = await readManifest(source);
  const file = MANIFEST;
  const named = manifest?.kind === undefined ? undefined : knownKind(manifest.kind);
  const bookKind = await shapeIn(source, withModules(kind ?? named ?? kindByKey(NOVEL_KIND)));
  const { content, codex, notes: notesFolder } = bookKind.folders;
  const recordTypes = recordTypesOf(bookKind);
  // The front-matter keys of the kind's fields (story time's three).
  const fieldKeys = bookKind.fields.flatMap((f) => (f.type.kind === "story-time" ? [f.key, f.type.durationKey, ...(f.type.apartKey ? [f.type.apartKey] : [])] : [f.key]));
  const order = `${content}/_order.yaml`;
  const novel: Book = {
    kind: bookKind,
    manifest: file,
    config: undefined,
    entityTypes: [...bookKind.entityTypes],
    relationshipTypes: [],
    levels: [],
    sections: [],
    pieces: [],
    allSections: [],
    allPieces: [],
    entities: [],
    relationships: [],
    moduleRecords: [],
    moduleFiles: [],
    logs: {},
    notes: [],
    tasks: [],
    ticks: {},
    layouts: {},
    notNames: [],
    different: [],
    pictureDescriptions: [],
    diagnostics,
  };

  /** Read, parse and schema-check a YAML file. Returns undefined if missing or unparseable. */
  async function yamlFile(path: string, kind: SchemaKind | string): Promise<Record<string, unknown> | undefined> {
    const text = await source.read(path);
    if (text === undefined) return undefined;
    const parsed = parseYaml(text, path);
    diagnostics.push(...parsed.diagnostics);
    if (parsed.diagnostics.length) return undefined;
    diagnostics.push(...checkSchema(kind, parsed.data, path, bookKind));
    return isObject(parsed.data) ? parsed.data : {};
  }

  async function markdownFile(path: string, kind: SchemaKind | string) {
    const parsed = parseMarkdown((await source.read(path)) ?? "", path);
    diagnostics.push(...parsed.diagnostics);
    if (parsed.diagnostics.length) return undefined;
    diagnostics.push(...checkSchema(kind, parsed.data, path, bookKind));
    return { data: isObject(parsed.data) ? parsed.data : {}, body: parsed.body, bodyLine: parsed.bodyLine };
  }

  // The manifest: don't guess at an older or newer format, or at a kind this build doesn't ship. Report only that.
  if (!manifest && (await inOlderFormat(source))) {
    novel.diagnostics = [error("E_OLDER_FORMAT", "novel.yaml", OLDER_FORMAT)];
    return novel;
  }
  if (manifest && manifest.version > SCHEMA_VERSION) {
    novel.diagnostics = [error("E_SCHEMA_VERSION", file, `schema_version ${manifest.version} is newer than this validator supports (${SCHEMA_VERSION}); update Writer`)];
    return novel;
  }
  if (manifest && !kind && !named) {
    novel.diagnostics = [error("E_UNKNOWN_KIND", file, manifest.kind === undefined
      ? `${MANIFEST} doesn't say what kind of book this is (kind)`
      : `This is a book of a kind this Writer doesn't know (“${manifest.kind}”); update Writer`)];
    return novel;
  }
  const config = await yamlFile(file, "book");
  if (config === undefined) {
    if (!manifest) diagnostics.push(error("E_MISSING_FILE", MANIFEST, `${MANIFEST} is missing`));
  } else {
    novel.config = config as unknown as NovelFile;
    novel.entityTypes = entityTypes(config["entity_types"], diagnostics, bookKind, file, isObject(config["entity_fields"]) ? config["entity_fields"] : {});
    // A built-in type's fields, declared for this book (format 3: book.yaml's schema has it), in place of its kind's.
    if (isObject(config["entity_fields"])) {
      for (const [key, list] of Object.entries(config["entity_fields"])) {
        const i = novel.entityTypes.findIndex((t) => t.key === key && t.builtin);
        if (i < 0) {
          const own = novel.entityTypes.some((t) => t.key === key);
          diagnostics.push({ ...error("E_ENTITY_TYPE", file, own ? `“${key}” is the book's own type: its fields go under entity_types` : `entity_fields names “${key}”, which isn't one of the ${bookKind.label.toLowerCase()}'s types`), pointer: `/entity_fields/${key}` });
        } else novel.entityTypes[i] = { ...novel.entityTypes[i]!, fields: fieldDecls(list, novel.entityTypes[i]!.key) };
      }
    }
    novel.relationshipTypes = objList(config["relationship_types"]).filter((t) => str(t["key"])) as unknown as RelationshipTypeFile[];
  }

  await loadManuscript();
  await loadBible();
  await loadNotes();
  await loadTasks();
  await loadModuleFiles();
  await loadModuleLogs();

  // The index's judgements (D19): read leniently, a line that isn't one skipped with a warning.
  const judgements = judgementFiles(bookKind);
  const notNames = await source.read(judgements.notNames);
  if (notNames !== undefined) {
    const read = readNotNames(notNames, judgements.notNames);
    novel.notNames = read.items;
    diagnostics.push(...read.diagnostics);
  }
  const different = await source.read(judgements.different);
  if (different !== undefined) {
    const read = readDifferent(different, judgements.different);
    novel.different = read.items;
    diagnostics.push(...read.diagnostics);
  }

  // What the pictures nothing describes show (D36), read as leniently.
  const described = await source.read(PICTURE_DESCRIPTIONS_FILE);
  if (described !== undefined) {
    const read = readPictureDescriptions(described);
    novel.pictureDescriptions = read.items;
    diagnostics.push(...read.diagnostics);
  }

  const layouts = await yamlFile("diagrams/layouts.yaml", "layouts");
  if (layouts && isObject(layouts["layouts"])) novel.layouts = layouts["layouts"] as Book["layouts"];

  // How it's compiled (heffrey78/gh-writer#19): the front and back matter a preset names must be there.
  const compile = await yamlFile("compile.yaml", "compile");
  if (compile && isObject(compile["presets"])) {
    novel.compile = compile as unknown as CompileFile;
    for (const [name, preset] of Object.entries(novel.compile.presets)) {
      for (const path of [...(preset.front ?? []), ...(preset.back ?? [])]) {
        if ((await source.read(path)) === undefined) diagnostics.push(error("E_MISSING_FILE", "compile.yaml", `Preset “${name}” names ${path}, which is missing`));
      }
    }
  }

  return novel;

  async function loadManuscript() {
    const { levels, piece } = bookKind;
    const label = (key: string) => levels.find((l) => l.key === key)!.label;
    const innermost = levels.at(-1)!;
    const orderData = await yamlFile(order, "manuscript-order");
    if (orderData === undefined && (await source.read(order)) === undefined) {
      diagnostics.push(error("E_MISSING_FILE", order, `${order} is missing`));
    }
    // The level the book starts at is the one its _order.yaml lists; it has every level after it.
    const start = startLevels(bookKind).find((l) => orderData && l.list in orderData);
    novel.levels = start ? levels.slice(levels.indexOf(start)).map((l) => l.key) : [];
    const misplacedPiece = `${piece.label} files must be inside a ${innermost.label.toLowerCase()} folder`;

    const top: Section[] = [];
    for (const entry of await source.list(content)) {
      const path = joinPath(content, entry.name);
      if (!entry.dir) {
        if (entry.name.endsWith(".md")) diagnostics.push(error("E_MISPLACED", path, misplacedPiece));
        continue;
      }
      const names = new Set((await source.list(path)).map((c) => c.name));
      const level = levels.find((l) => names.has(`_${l.key}.yaml`));
      if (!level) {
        diagnostics.push(error("E_MISPLACED", path, `Folder has ${noneOf(levels.map((l) => `_${l.key}.yaml`))}`));
        continue;
      }
      const section = await loadSection(path, level, undefined);
      if (section) top.push(section);
    }

    if (start) {
      for (const s of top.filter((s) => s.level !== start.key)) {
        const deeper = levels.findIndex((l) => l.key === s.level) > levels.indexOf(start);
        diagnostics.push(error("E_MISPLACED", s.file, deeper
          ? `${label(s.level)} folder at the top level of a book organised in ${start.list}`
          : `${label(s.level)} folder in a book organised directly in ${start.list}`));
      }
    }

    // Reading order: each listed section, then what it lists, all the way down.
    const listed = new Set<Section>();
    const visit = (s: Section) => {
      listed.add(s);
      novel.sections.push(s);
      const pieces = childrenOf(s);
      if (pieces.kind === "pieces") novel.pieces.push(...pieces.ordered);
      else pieces.ordered.forEach(visit);
    };
    if (start) {
      const ordered = resolveOrder(strList(orderData?.[start.list]), top.filter((s) => s.level === start.key), order, `/${start.list}`, start.label.toLowerCase());
      ordered.forEach(visit);
    }
    // Sections that aren't listed still need what they hold checked.
    for (const s of novel.allSections) if (!listed.has(s)) childrenOf(s);
    novel.pieces.forEach((p, i) => (p.position = i));

    /** What a section holds, in the order its file lists (reporting what's amiss there). */
    function childrenOf(s: Section): { kind: "pieces"; ordered: Piece[] } | { kind: "sections"; ordered: Section[] } {
      const at = levels.findIndex((l) => l.key === s.level);
      if (s.level === innermost.key) {
        const present = novel.allPieces.filter((p) => p.sectionId === s.id && p.file.startsWith(`${s.dir}/`));
        return { kind: "pieces", ordered: resolveOrder(s.childIds, present, s.file, `/${piece.list}`, piece.label.toLowerCase()) };
      }
      const next = levels[at + 1]!;
      const present = novel.allSections.filter((c) => c.parentId === s.id);
      return { kind: "sections", ordered: resolveOrder(s.childIds, present, s.file, `/${next.list}`, next.label.toLowerCase()) };
    }

    /** A section's folder: its _<level>.yaml, then what's in it. Undefined when its file can't be read. */
    async function loadSection(dir: string, level: LevelDef, parentId: string | undefined): Promise<Section | undefined> {
      const file = joinPath(dir, `_${level.key}.yaml`);
      const data = await yamlFile(file, level.key);
      if (!data || !str(data["id"])) return undefined;
      const inner = level === innermost;
      const next = levels[levels.indexOf(level) + 1];
      const section: Section = {
        id: str(data["id"])!,
        level: level.key,
        title: level.titled ? (str(data["title"]) ?? "") : str(data["title"]),
        synopsis: str(data["synopsis"]),
        ...sectionValues(level, data),
        childIds: strList(data[inner ? piece.list : next!.list]),
        parentId,
        dir,
        file,
      };
      novel.allSections.push(section);
      for (const entry of await source.list(dir)) {
        const path = joinPath(dir, entry.name);
        if (inner) {
          if (entry.dir) diagnostics.push(error("E_MISPLACED", path, `${capitalize(level.list)} cannot contain folders`));
          else if (entry.name.endsWith(".md")) await loadScene(path, section.id);
        } else if (entry.dir) {
          if ((await source.list(path)).some((c) => c.name === `_${next!.key}.yaml`)) await loadSection(path, next!, section.id);
          else diagnostics.push(error("E_MISPLACED", path, `Folder inside a ${level.label.toLowerCase()} has no _${next!.key}.yaml`));
        } else if (entry.name.endsWith(".md")) {
          diagnostics.push(error("E_MISPLACED", path, misplacedPiece));
        }
      }
      return section;
    }
  }

  /** A section's status and its level's fields (D23), as its file has them; none for a level that declares neither. */
  function sectionValues(level: LevelDef, data: Record<string, unknown>): Pick<Section, "status" | "fields"> {
    const keys = (level.fields ?? []).flatMap((f) => (f.type.kind === "story-time" ? [f.key, f.type.durationKey] : [f.key]));
    const fields = Object.fromEntries(keys.filter((k) => data[k] !== undefined).map((k) => [k, data[k]]));
    if (!level.statuses?.length) return { fields };
    const status = str(data["status"]);
    return { status: level.statuses.some((s) => s.key === status) ? status : level.statuses[0]!.key, fields };
  }

  async function loadScene(file: string, chapterId: string) {
    const md = await markdownFile(file, "scene");
    if (!md || !str(md.data["id"])) return;
    const d = md.data;
    const status = str(d["status"]);
    const scene: Piece = {
      id: str(d["id"])!,
      title: str(d["title"]) ?? "",
      synopsis: str(d["synopsis"]),
      status: bookKind.statuses.some((s) => s.key === status) ? (status as PieceStatus) : bookKind.statuses[0]!.key,
      characters: strList(d["characters"]),
      locations: strList(d["locations"]),
      entities: strList(d["entities"]),
      themes: refList(d["themes"]).map((r): ThemeRef => ({
        id: r.id,
        strength: typeof r.obj?.["strength"] === "number" ? r.obj["strength"] : undefined,
        note: str(r.obj?.["note"]),
      })),
      tags: strList(d["tags"]),
      fields: Object.fromEntries(fieldKeys.filter((k) => d[k] !== undefined).map((k) => [k, d[k]])),
      sectionId: chapterId,
      position: -1,
      body: md.body,
      bodyLine: md.bodyLine,
      file,
    };
    novel.allPieces.push(scene);
  }

  async function loadBible() {
    for (const entry of await source.list(codex)) {
      const path = joinPath(codex, entry.name);
      if (!entry.dir || recordTypes.some((t) => t.folder === entry.name)) continue;
      const type = novel.entityTypes.find((t) => t.folder === entry.name);
      const files = (await source.list(path)).filter((f) => !f.dir && f.name.endsWith(".md"));
      if (!type) {
        if (files.length) diagnostics.push(error("E_UNKNOWN_FOLDER", path, `${codex}/${entry.name} is not the folder of any entity type`));
        continue;
      }
      for (const f of files) await loadEntity(joinPath(path, f.name), type.key);
    }

    // A book moved to links (format 4, D29) has none: a relationships.yaml there is never read.
    const relationshipsFile = `${codex}/relationships.yaml`;
    const rels = (manifest?.version ?? 3) >= LINKS_FORMAT ? undefined : await yamlFile(relationshipsFile, "relationships");
    objList(rels?.["relationships"]).forEach((r, index) => {
      const id = str(r["id"]), from = str(r["from"]), to = str(r["to"]), type = str(r["type"]);
      if (!id || !from || !to || !type) return;
      const rel: Relationship = { id, from, to, type, file: relationshipsFile, index };
      const since = str(r["since"]), until = str(r["until"]), note = str(r["note"]);
      if (since) rel.since = since;
      if (until) rel.until = until;
      if (note) rel.note = note;
      novel.relationships.push(rel);
    });

    // The records the kind's modules keep (D14): a file each in their type's folder.
    for (const t of recordTypes) {
      const folder = `${codex}/${t.folder}`;
      for (const f of await source.list(folder)) if (!f.dir && f.name.endsWith(".md")) await loadRecord(t.key, joinPath(folder, f.name));
    }
  }

  /** A module's record: front matter, and prose. */
  async function loadRecord(type: string, file: string) {
    const md = await markdownFile(file, type);
    if (!md || !str(md.data["id"])) return;
    const fields = Object.fromEntries(Object.entries(md.data).filter(([k]) => k !== "id" && k !== "title"));
    const record: ModuleRecord = { type, id: str(md.data["id"])!, title: str(md.data["title"]) ?? "", fields, body: md.body, bodyLine: md.bodyLine, file };
    novel.moduleRecords.push(record);
  }

  /** The files the kind's modules keep in folders of their own (D14): boards/*.yaml, in file-name order. */
  async function loadModuleFiles() {
    for (const t of fileTypesOf(bookKind)) {
      const names = (await source.list(t.folder)).filter((f) => !f.dir && f.name.endsWith(".yaml")).map((f) => f.name).sort();
      for (const name of names) {
        const file = joinPath(t.folder, name);
        const data = await yamlFile(file, t.key);
        const id = str(data?.["id"]);
        if (!data || !id) continue;
        novel.moduleFiles.push({ type: t.key, id, title: str(data["title"]) ?? "", data, pictures: t.pictures?.(data) ?? [], file });
      }
    }
  }

  /** The logs the kind's modules keep at the book's root (D34): cooked.yaml. */
  async function loadModuleLogs() {
    for (const log of logTypesOf(bookKind)) {
      const read = readModuleLog(log, (await source.read(log.file)) ?? "");
      novel.logs[log.key] = read.lines;
      diagnostics.push(...read.diagnostics);
    }
  }

  /** The writer's notes (D12): notes/*.md. */
  async function loadNotes() {
    for (const f of await source.list(notesFolder)) {
      if (f.dir || !f.name.endsWith(".md")) continue;
      const file = joinPath(notesFolder, f.name);
      const md = await markdownFile(file, "note");
      if (!md || !str(md.data["id"])) continue;
      const d = md.data;
      const created = str(d["created"]), became = str(d["became"]);
      // A color is one of the names every theme draws (D24); another is shown as none, and said.
      const color = d["color"] === undefined ? undefined : isNoteColor(d["color"]) ? d["color"] : null;
      if (color === null) {
        const named = typeof d["color"] === "string" ? `“${d["color"]}”` : "something that isn't a name";
        diagnostics.push({ severity: "warning", code: "W_NOTE_COLOR", file, pointer: "/color", message: `The note's color is ${named}, which isn't one of ${NOTE_COLORS.join(", ")}; it's shown without one` });
      }
      const id = str(d["id"])!;
      const untitled = untitledNote(d["title"]);
      novel.notes.push({
        id,
        // Without a title, its first words, as Keep shows a note: they have one home, its prose.
        title: untitled ? firstWords(md.body) || UNTITLED_NOTE : str(d["title"])!,
        ...(untitled ? { untitled: true as const } : {}),
        tags: strList(d["tags"]),
        scenes: strList(d["scenes"]),
        pinned: strList(d["pinned"]),
        ...(created ? { created } : {}),
        ...(became ? { became } : {}),
        ...(color ? { color } : {}),
        body: md.body,
        bodyLine: md.bodyLine,
        file,
      });
    }
  }

  /** The book's tasks (D26): tasks/*.md, and the occurrences ticked in tasks/_done.yaml. */
  async function loadTasks() {
    for (const f of await source.list(TASKS_FOLDER)) {
      if (f.dir || !f.name.endsWith(".md")) continue;
      const file = joinPath(TASKS_FOLDER, f.name);
      const read = readTask((await source.read(file)) ?? "", file, bookKind);
      diagnostics.push(...read.diagnostics);
      if (read.task) novel.tasks.push(read.task);
    }
    const log = await source.read(DONE_FILE);
    if (log === undefined) return;
    const read = readLog(log, DONE_FILE);
    novel.ticks = read.ticks;
    diagnostics.push(...read.diagnostics);
  }

  async function loadEntity(file: string, type: string) {
    const md = await markdownFile(file, "entity");
    if (!md || !str(md.data["id"])) return;
    const d = md.data;
    const fields: Entity["fields"] = {};
    if (isObject(d["fields"])) {
      for (const [k, v] of Object.entries(d["fields"])) {
        if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") fields[k] = v;
        // A list (D18, D28): of IDs, `{ id, … }` items, text, numbers or times; the schema reports anything else.
        else if (listValue(v)) fields[k] = v;
      }
    }
    // A field's changes at pieces (D18).
    const changes = objList(d["changes"]).flatMap((c): FieldChange[] => {
      const field = str(c["field"]), since = str(c["since"]), v = c["value"];
      const value = v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? v : listValue(v) ? v : undefined;
      return field && since && value !== undefined ? [{ field, value, since }] : [];
    });
    const when = storyTimeValue(d["when"]), duration = str(d["duration"]);
    novel.entities.push({
      id: str(d["id"])!,
      type,
      name: str(d["name"]) ?? "",
      aliases: strList(d["aliases"]),
      summary: str(d["summary"]),
      image: str(d["image"]),
      imageFocus: focus(d["image_focus"]),
      fields,
      ...(changes.length ? { changes } : {}),
      ...(when ? { when } : {}),
      ...(duration ? { duration } : {}),
      tags: strList(d["tags"]),
      body: md.body,
      bodyLine: md.bodyLine,
      file,
    });
  }

  /**
   * Resolve an order list against the children found on disk: report unknown,
   * duplicate and missing entries, and return the listed children in order.
   */
  function resolveOrder<T extends { id: string; file: string }>(
    listed: string[], present: T[], orderFile: string, pointer: string, what: string,
  ): T[] {
    const byId = new Map<string, T>();
    for (const c of present) if (!byId.has(c.id)) byId.set(c.id, c);
    const seen = new Set<string>();
    const out: T[] = [];
    listed.forEach((id, i) => {
      if (seen.has(id)) {
        diagnostics.push({ ...error("E_ORDER_DUPLICATE", orderFile, `${id} is listed more than once`), pointer: `${pointer}/${i}` });
        return;
      }
      seen.add(id);
      const child = byId.get(id);
      if (!child) {
        diagnostics.push({ ...error("E_ORDER_UNKNOWN", orderFile, `Lists ${what} ${id}, which is not in this folder`), pointer: `${pointer}/${i}` });
        return;
      }
      out.push(child);
    });
    for (const c of present) {
      if (!seen.has(c.id)) diagnostics.push(error("E_ORDER_MISSING", c.file, `${capitalize(what)} ${c.id} is not listed in ${orderFile}`));
    }
    return out;
  }
}

function entityTypes(raw: unknown, diagnostics: Diagnostic[], kind: BookKind, file: string, declared: Record<string, unknown>): EntityTypeDef[] {
  const types = [...kind.entityTypes];
  const reserved = reservedPrefixes(kind);
  objList(raw).forEach((t, i) => {
    const key = str(t["key"]), prefix = str(t["prefix"]), folder = str(t["folder"]);
    if (!key || !prefix || !folder) return;
    // A type the kind gained later steps aside for one the book had already, unless the book uses it.
    const aside = types.findIndex((x) => x.later && declared[x.key] === undefined && (x.key === key || x.prefix === prefix || x.folder === folder));
    if (aside >= 0) types.splice(aside, 1);
    const clash =
      types.find((x) => x.key === key) ? `key "${key}"` :
      reserved.has(prefix) || types.find((x) => x.prefix === prefix) ? `prefix "${prefix}"` :
      recordTypesOf(kind).some((r) => r.folder === folder) || types.find((x) => x.folder === folder) ? `folder "${folder}"` : undefined;
    if (clash) {
      diagnostics.push({ ...error("E_ENTITY_TYPE", file, `Entity type ${clash} is reserved or already used`), pointer: `/entity_types/${i}` });
      return;
    }
    types.push({ key, prefix, folder, label: str(t["label"]) ?? key, color: str(t["color"]), builtin: false, ...(t["is"] === "happening" ? { is: "happening" as const } : {}), ...(t["fields"] !== undefined ? { fields: fieldDecls(t["fields"], key) } : {}) });
  });
  return types;
}

/** A list of field declarations (D18), as far as each is well formed: the schema reports the rest. */
/** Whether a value is a list an entry's field may hold (D28): of text, numbers and `{ id, … }` items whose details are text or numbers. */
function listValue(v: unknown): v is ListItem[] {
  return Array.isArray(v) && v.every((x) => typeof x === "string" || typeof x === "number" || (isObject(x) && typeof x["id"] === "string" && Object.values(x).every((d) => typeof d === "string" || typeof d === "number")));
}

/** What each item of an entries field carries (D28), as its declaration writes it: a choice's words, a scale's range, text or a time. */
function itemProps(raw: unknown): ItemProp[] {
  return objList(raw).flatMap((d): ItemProp[] => {
    const key = str(d["key"]);
    if (!key) return [];
    const base = { key, label: str(d["label"]) ?? fieldLabel({ key }), ...(d["card"] === false ? { onCard: false } : {}) };
    switch (d["kind"]) {
      case "choice": {
        const values = strList(d["values"]);
        const def = str(d["default"]);
        return values.length ? [{ ...base, kind: "choice", values, ...(def !== undefined ? { default: def } : {}) }] : [];
      }
      case "scale": {
        const min = d["min"], max = d["max"];
        if (typeof min !== "number" || typeof max !== "number" || !Number.isInteger(min) || !Number.isInteger(max) || min > max) return [];
        const labels = isObject(d["labels"]) ? Object.fromEntries(Object.entries(d["labels"]).filter((e): e is [string, string] => typeof e[1] === "string")) : {};
        const options = Object.fromEntries(Array.from({ length: max - min + 1 }, (_, i) => [String(min + i), labels[String(min + i)] ?? String(min + i)]));
        return [{ ...base, kind: "scale", min, max, labels, options }];
      }
      case "text":
      case "time":
        return [{ ...base, kind: d["kind"] }];
      default:
        return [];
    }
  });
}

function fieldDecls(raw: unknown, ofType: string): EntryFieldDef[] {
  const decls = objList(raw).flatMap((d): EntryFieldDef[] => {
    const key = str(d["key"]);
    const holds = HOLDS.find((h) => h === d["holds"]);
    if (!key || !holds) return [];
    const label = str(d["label"]), heading = str(d["heading"])?.trim(), reverse = str(d["reverse"])?.trim();
    const item = holds === "entries" ? itemProps(d["item"]) : [];
    const link = holds === "entry" || holds === "entries";
    // One type, or several (D29); a list of one reads as that one.
    const types = Array.isArray(d["type"]) ? [...new Set(strList(d["type"]))] : [];
    const type = str(d["type"]) ?? (types.length > 1 ? types : types[0]);
    const style = isObject(d["style"]) ? { ...(str(d["style"]["color"]) ? { color: str(d["style"]["color"]) } : {}), ...(str(d["style"]["line"]) ? { line: str(d["style"]["line"]) } : {}) } : {};
    return [
      {
        key,
        holds,
        ...(label ? { label } : {}),
        ...(Array.isArray(d["options"]) ? { options: strList(d["options"]) } : {}),
        ...(type ? { type } : {}),
        ...(d["card"] === true ? { card: true } : {}),
        ...(d["changes"] === true ? { changes: true } : {}),
        ...(heading ? { heading } : {}),
        ...(d["list"] === true && LISTABLE.includes(holds) ? { list: true } : {}),
        ...(item.length ? { item } : {}),
        ...(reverse && link && d["symmetric"] !== true ? { reverse } : {}),
        // D29: a two-way link, whether and how the graph draws it, and its reverse on cards.
        ...(link && d["symmetric"] === true ? { symmetric: true } : {}),
        ...(link && d["graph"] === false ? { graph: false } : {}),
        ...(link && Object.keys(style).length ? { style: style as EntryFieldDef["style"] & object } : {}),
        ...(link && !d["symmetric"] && d["reverse_card"] === true ? { reverseCard: true } : {}),
        ...(d["nests"] === true ? { nests: true } : {}),
      },
    ];
  });
  // D30: a type nests by one field that can; said of any other, it isn't read (the validator reports it).
  const nests = decls.findIndex((f) => f.nests && canNest(f, ofType));
  return decls.map((f, i) => {
    if (!f.nests || i === nests) return f;
    const { nests: _, ...rest } = f;
    return rest;
  });
}

function error(code: string, file: string, message: string): Diagnostic {
  return { severity: "error", code, file, message };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

/** A focal point: two fractions, x and y; anything else (the schema reports it) is none. */
function focus(v: unknown): [number, number] | undefined {
  if (!Array.isArray(v) || v.length !== 2 || !v.every((n) => typeof n === "number" && n >= 0 && n <= 1)) return undefined;
  return [v[0], v[1]];
}

function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function objList(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? v.filter(isObject) : [];
}

/** A list of IDs given either as plain strings or as objects with an id. */
function refList(v: unknown): { id: string; obj?: Record<string, unknown> }[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x) => {
    if (typeof x === "string") return [{ id: x }];
    if (isObject(x) && typeof x["id"] === "string") return [{ id: x["id"], obj: x }];
    return [];
  });
}

/** "neither _part.yaml nor _chapter.yaml", "no _chapter.yaml", "none of _a.yaml, _b.yaml or _c.yaml". */
function noneOf(names: string[]): string {
  if (names.length === 1) return `no ${names[0]}`;
  if (names.length === 2) return `neither ${names[0]} nor ${names[1]}`;
  return `none of ${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
