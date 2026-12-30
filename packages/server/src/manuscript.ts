import { dirnameOf, nameOf } from "./book-paths.ts";
import { editFrontMatter, editYaml, fieldsOfType, indexById, readFrontMatter, kindByKey, loadBook, numberedName, pieceLevel, slugify, startLevels, storyOrder, textValue, uniqueId, NOVEL_KIND, vocabulary, withoutTrailing, type Book, type BookKind, type LevelDef, type Piece, type Section, type YamlEdit } from "@writer/core";
import { parse, stringify } from "yaml";
import { text as decode } from "./git-port/port.ts";
import { bookSource, filesPort, gitPort } from "./ports.ts";
import { overlay } from "./migrate.ts";
import { OperationError, transaction, type FileWrite, type OperationResult } from "./operations.ts";

/** A piece or section that was deleted and can be brought back. */
export interface DeletedItem {
  /** The commit that deleted it: restore it from the one before. */
  commit: string;
  date: string;
  /** The piece's key in the book's kind ("scene"), or the section's level ("chapter", "part"). */
  kind: string;
  id: string;
  title: string;
  /** Where it was, relative to the novel. */
  path: string;
}

/** What holds a list of children: a section, or the book itself (its _order.yaml). */
type Container = { section: Section } | { top: true };

type Item = { kind: "piece"; piece: Piece } | { kind: "section"; section: Section; level: LevelDef };

/** Pending changes on top of the disk: what every step of an operation reads and writes. */
class Overlay {
  readonly writes = new Map<string, string | null>();
  readonly root: string;
  constructor(root: string) {
    this.root = root;
  }

  async read(path: string): Promise<string | null> {
    if (this.writes.has(path)) return this.writes.get(path)!;
    const bytes = await filesPort().read(filesPort().join(this.root, path));
    return bytes === undefined ? null : new TextDecoder().decode(bytes);
  }

  set(path: string, content: string | null): void {
    this.writes.set(path, content);
  }

  /** Text files under `dir`, as they are now (pending changes included). */
  async files(dir: string): Promise<string[]> {
    const out = new Set<string>();
    const walk = async (d: string): Promise<void> => {
      for (const e of await filesPort().list(filesPort().join(this.root, d))) {
        const p = d ? `${d}/${e.path}` : e.path;
        if (e.kind === "dir") await walk(p);
        else if (!e.path.startsWith(".")) out.add(p);
      }
    };
    await walk(dir);
    for (const [p, c] of this.writes) {
      if (!p.startsWith(`${dir}/`)) continue;
      if (c === null) out.delete(p);
      else out.add(p);
    }
    return [...out].sort();
  }

  /** Move files from → to all at once (contents read first, so names can be swapped). */
  async move(moves: [string, string][]): Promise<void> {
    const real = moves.filter(([a, b]) => a !== b);
    const contents = await Promise.all(real.map(([from]) => this.read(from)));
    for (const [from] of real) this.set(from, null);
    real.forEach(([, to], i) => this.set(to, contents[i]!));
  }

  /** The net changes: a file created and then moved on within the operation was never there. */
  async changes(): Promise<FileWrite[]> {
    const out: FileWrite[] = [];
    for (const [path, content] of this.writes) {
      if (content !== null || (await filesPort().stat(filesPort().join(this.root, path)))) out.push({ path, content });
    }
    return out;
  }
}

/**
 * Reshaping the manuscript: create, rename, move, split, merge, delete and restore pieces and sections
 * at any of the book's kind's levels. Each is one commit. IDs never change; order files are edited in
 * place; numbered file and folder names follow the order (only the number changes, unless the item is
 * renamed).
 */
export class ManuscriptOperations {
  readonly root: string;
  #exclusive: <T>(fn: () => Promise<T>) => Promise<T>;
  #kindOf: () => BookKind;

  /** `kind`: the book's kind (the workspace says; a novel by default). */
  constructor(root: string, exclusive: <T>(fn: () => Promise<T>) => Promise<T>, kind: () => BookKind = () => kindByKey(NOVEL_KIND)) {
    this.root = root;
    this.#exclusive = exclusive;
    this.#kindOf = kind;
  }

  /** A new scene in a chapter (a piece in a section of the innermost level), after `after` (null: first; omitted: last). */
  createScene(chapterId: string, { title, after }: { title: string; after?: string | null }): Promise<OperationResult & { id: string }> {
    return this.#exclusive(async () => {
      const novel = await this.#load();
      const { id, title: name, writes } = await this.sceneWrites(novel, chapterId, { title, ...(after !== undefined ? { after } : {}) });
      return { ...(await transaction(this.root, writes, `${content(novel)}: add ${vocabulary(novel.kind).piece.one} “${name}”`)), id };
    });
  }

  /**
   * What adding a piece to a section writes, for an operation to commit with its own changes: the
   * piece's file, with `front` after its ID, title and status, and `body` after its kind's template,
   * and the section's order and numbering.
   */
  async sceneWrites(novel: Book, chapterId: string, piece: { title: string; after?: string | null; front?: Record<string, unknown>; body?: string }): Promise<{ id: string; title: string; file: string; writes: FileWrite[] }> {
    return this.#sceneWrites(novel, new Overlay(this.root), chapterId, piece);
  }

  /** sceneWrites, on top of an operation's pending changes `o`. */
  async #sceneWrites(novel: Book, o: Overlay, chapterId: string, { title, after, front = {}, body = "" }: { title: string; after?: string | null; front?: Record<string, unknown>; body?: string }): Promise<{ id: string; title: string; file: string; writes: FileWrite[] }> {
    const chapter = this.#holder(novel, chapterId);
    const name = required(title, "title");
    const id = uniqueId(novel.kind.piece.prefix, new Set(indexById(novel).keys()));
    const path = `${chapter.dir}/${slugify(name)}.md`;
    // In a piece's usual order: ID, title, synopsis and status, then the rest.
    const { synopsis, status = novel.kind.statuses[0]!.key, ...rest } = front;
    // A new piece starts with its kind's template, where it has one.
    const template = novel.kind.piece.template ?? "";
    const prose = template && body ? `${withoutTrailing(template, "\n")}\n\n${body}` : template || body;
    o.set(path, `---\n${stringify({ id, title: name, ...(synopsis ? { synopsis } : {}), status, ...rest }, { lineWidth: 0 })}---\n${prose}`);
    await this.#insert(o, novel, { section: chapter }, id, after);
    await this.#renumber(o, novel, { section: chapter }, new Map([[id, path]]));
    const writes = await o.changes();
    // Where it is once numbered.
    const file = writes.find((w) => typeof w.content === "string" && w.path.endsWith(".md") && w.content.startsWith(`---\nid: ${id}\n`))!.path;
    return { id, title: name, file, writes };
  }

  /**
   * A piece placed in sections found by their titles, outermost first from the level the book starts
   * at (a journal's year and month, or its month alone), each made at the end of its parent where it's
   * missing, and the piece added at the end of the innermost: today's entry. One commit; `message` is
   * told what was made.
   */
  placePiece(path: string[], piece: { title: string; front?: Record<string, unknown> }, message: (made: { sections: string[]; piece: string }) => string): Promise<OperationResult & { id: string; file: string }> {
    return this.#exclusive(async () => {
      const o = new Overlay(this.root);
      // The book as it will be: each step reads what the ones before it made.
      const load = () => loadBook(overlay(bookSource(this.root), [...o.writes].map(([p, content]) => ({ path: p, content }))), this.#kindOf());
      let novel = await load();
      const levels = novel.kind.levels.slice(novel.kind.levels.findIndex((l) => l.key === novel.levels[0]));
      if (path.length !== levels.length) throw new OperationError("BAD_REQUEST", `A ${vocabulary(novel.kind).piece.one} here is in ${levels.length} section${levels.length === 1 ? "" : "s"}, not ${path.length}.`);
      const made: string[] = [];
      let parent: string | null = null;
      for (const [i, title] of path.entries()) {
        const level = levels[i]!;
        const found = novel.allSections.find((s) => s.level === level.key && s.title === title && (s.parentId ?? null) === parent);
        if (found) {
          parent = found.id;
          continue;
        }
        parent = (await this.#createSection(novel, o, level.key, parent, { title })).id;
        made.push(title);
        novel = await load();
      }
      const { id, title, file, writes } = await this.#sceneWrites(novel, o, parent!, piece);
      return { ...(await transaction(this.root, writes, message({ sections: made, piece: title }))), id, file };
    });
  }

  /** A new, empty chapter in a part (or at the top level), after `after`. */
  createChapter(partId: string | null, options: { title?: string; after?: string | null }): Promise<OperationResult & { id: string }> {
    return this.#run(async (novel, o) => this.#createSection(novel, o, pieceLevel(novel), partId, options));
  }

  /** A new, empty part, after `after`: the level out from the chapters, only in a book that uses it. */
  createPart(options: { title: string; after?: string | null }): Promise<OperationResult & { id: string }> {
    return this.#run(async (novel, o) => {
      const level = novel.kind.levels.at(-2);
      if (!level) throw new OperationError("BAD_REQUEST", `${vocabulary(novel.kind).book.A} has no level out from its ${vocabulary(novel.kind).level(novel.kind.levels.at(-1)!.key).many}.`);
      return this.#createSection(novel, o, level.key, null, options);
    });
  }

  /** A new, empty section at a level of the book's kind, in `parentId` (null: at the top), after `after`. */
  createSection(level: string, parentId: string | null, options: { title?: string; after?: string | null }): Promise<OperationResult & { id: string }> {
    return this.#run(async (novel, o) => this.#createSection(novel, o, level, parentId, options));
  }

  async #createSection(novel: Book, o: Overlay, levelKey: string, parentId: string | null, { title, after }: { title?: string; after?: string | null }): Promise<{ message: string; id: string }> {
    const level = novel.kind.levels.find((l) => l.key === levelKey);
    if (!level) throw new OperationError("BAD_REQUEST", `${vocabulary(novel.kind).book.A} has no level “${levelKey}”.`);
    const parent = this.#containerFor(novel, level, parentId);
    const name = level.titled ? required(title, "title") : title?.trim();
    const id = uniqueId(level.prefix, new Set(indexById(novel).keys()));
    const dir = `${this.#dir(novel, parent)}/${slugify(name || level.key)}`;
    // A level with statuses (D23) starts its sections at the first.
    const status = level.statuses?.[0]?.key;
    o.set(`${dir}/_${level.key}.yaml`, stringify({ id, ...(name ? { title: name } : {}), ...(status ? { status } : {}), [childList(novel.kind, level)]: [] }, { lineWidth: 0, flowCollectionPadding: false }));
    await this.#insert(o, novel, parent, id, after);
    await this.#renumber(o, novel, parent, new Map([[id, dir]]));
    const said = `${content(novel)}: add ${vocabulary(novel.kind).level(level.key).one}${name ? ` “${name}”` : ""}`;
    // A section that starts with a piece (a session's Prep, D23): made in the same change.
    const first = level.firstPiece;
    if (first && level === novel.kind.levels.at(-1)) {
      const made = await loadBook(overlay(bookSource(this.root), [...o.writes].map(([p, content]) => ({ path: p, content }))), this.#kindOf());
      await this.#sceneWrites(made, o, id, { title: first.title, body: first.template ?? "" });
      return { message: `${said}, with its first ${vocabulary(novel.kind).piece.one}, ${first.title}`, id };
    }
    return { message: said, id };
  }

  /** A new title for a piece or section; its file or folder name follows. */
  rename(id: string, title: string): Promise<OperationResult> {
    return this.#run(async (novel, o) => {
      const name = title.trim();
      const item = this.#find(novel, id);
      if ((item.kind === "piece" || item.level.titled) && !name) throw new OperationError("BAD_REQUEST", "A title is required.");
      if (item.kind === "piece") {
        o.set(item.piece.file, editFrontMatter((await o.read(item.piece.file))!, [{ path: ["title"], value: name }]));
        await o.move([[item.piece.file, rename(item.piece.file, slugify(name), ".md")]]);
      } else {
        const { file, dir } = item.section;
        o.set(file, editYaml((await o.read(file))!, [name ? { path: ["title"], value: name } : { path: ["title"], remove: true }]));
        await this.#moveDir(o, dir, rename(dir, slugify(name || item.level.key), ""));
      }
      return { message: `${content(novel)}: rename ${kindOf(novel, item)} to “${name || "untitled"}”` };
    });
  }

  /**
   * Move a piece into a section (or a section into one of the level above, or at the top) at position
   * `index` among its new siblings. Reordering is a move within the same container.
   */
  move(id: string, { to, index }: { to?: string | null; index: number }): Promise<OperationResult> {
    return this.#run(async (novel, o) => {
      const item = this.#find(novel, id);
      let from: Container, target: Container;
      if (item.kind === "piece") {
        from = { section: this.#holder(novel, item.piece.sectionId!) };
        target = { section: this.#holder(novel, to ?? item.piece.sectionId!) };
      } else if (item.section.level === novel.levels[0]) {
        from = target = { top: true };
      } else {
        from = this.#containerFor(novel, item.level, item.section.parentId ?? null);
        target = this.#containerFor(novel, item.level, to === undefined ? (item.section.parentId ?? null) : to);
      }
      await this.#removeFrom(o, novel, from, id);
      const list = await this.#list(o, novel, target);
      const position = Math.max(0, Math.min(index, list.length));
      await this.#setList(o, novel, target, [...list.slice(0, position), id, ...list.slice(position)]);
      const paths = new Map<string, string>();
      if (!sameContainer(from, target)) {
        const dir = this.#dir(novel, target);
        if (item.kind === "piece") {
          const dest = `${dir}/${nameOf(item.piece.file)}`;
          await o.move([[item.piece.file, dest]]);
          paths.set(id, dest);
        } else {
          const dest = `${dir}/${nameOf(item.section.dir)}`;
          await this.#moveDir(o, item.section.dir, dest);
          paths.set(id, dest);
        }
        await this.#renumber(o, novel, from, new Map());
      }
      await this.#renumber(o, novel, target, paths);
      return { message: `${content(novel)}: move ${described(novel, item)}` };
    });
  }

  /**
   * Split a scene before its paragraph `paragraph` (0-based, counting blocks separated by blank lines):
   * the rest becomes a new scene, right after, titled `title`, keeping the first's status, point of view,
   * people, places, plotlines, themes and tags.
   */
  split(sceneId: string, { paragraph, title }: { paragraph: number; title: string }): Promise<OperationResult & { id: string }> {
    return this.#run(async (novel, o) => {
      const scene = this.#piece(novel, sceneId);
      const name = required(title, "title");
      const text = (await o.read(scene.file))!;
      const fmEnd = text.length - bodyOf(text).length;
      const body = text.slice(fmEnd);
      const starts = paragraphStarts(body);
      if (paragraph < 1 || paragraph >= starts.length) throw new OperationError("BAD_REQUEST", `Split between two paragraphs of the ${vocabulary(novel.kind).piece.one}.`);
      const cut = starts[paragraph]!;
      const first = text.slice(0, fmEnd) + body.slice(0, cut).replace(/\s*$/, "\n");
      const id = uniqueId(novel.kind.piece.prefix, new Set(indexById(novel).keys()));
      // The rest keeps its status, tags and who and what it's about: the kind's fields of entries.
      const kept = ["status", "tags", ...novel.kind.fields.filter((f) => f.type.kind === "entity" || f.type.kind === "entities").map((f) => f.key)];
      const keep = Object.fromEntries(
        Object.entries(parse(text.slice(0, fmEnd).replace(/^\uFEFF?---\r?\n/, "").replace(/---[ \t]*\r?\n?$/, "")) ?? {}).filter(([k]) => kept.includes(k)),
      );
      const path = `${dirnameOf(scene.file)}/${slugify(name)}.md`;
      o.set(scene.file, first);
      o.set(path, `---\n${stringify({ id, title: name, ...keep }, { lineWidth: 0 })}---\n${body.slice(cut)}`);
      const holder: Container = { section: this.#holder(novel, scene.sectionId!) };
      await this.#insert(o, novel, holder, id, sceneId);
      await this.#renumber(o, novel, holder, new Map([[id, path]]));
      return { message: `${content(novel)}: split “${scene.title}”, the rest as “${name}”`, id };
    });
  }

  /**
   * Merge a scene with the next one in its chapter: the next one's prose follows, its people and places
   * join the first's, its text fields go where the first has none, and its file goes. Relationships that started or ended at it move to the first.
   */
  merge(sceneId: string): Promise<OperationResult> {
    return this.#run(async (novel, o) => {
      const scene = this.#piece(novel, sceneId);
      const chapter = this.#holder(novel, scene.sectionId!);
      const at = chapter.childIds.indexOf(sceneId);
      const next = novel.allPieces.find((s) => s.id === chapter.childIds[at + 1]);
      if (!next) throw new OperationError("BAD_REQUEST", `“${scene.title}” is the last ${vocabulary(novel.kind).piece.one} of its ${vocabulary(novel.kind).level(chapter.level).one}.`);
      const firstText = (await o.read(scene.file))!;
      const nextText = (await o.read(next.file))!;
      const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];
      const edits = [
        ...(union(scene.characters, next.characters).length > scene.characters.length ? [{ path: ["characters"], value: union(scene.characters, next.characters) }] : []),
        ...(union(scene.locations, next.locations).length > scene.locations.length ? [{ path: ["locations"], value: union(scene.locations, next.locations) }] : []),
        ...novel.kind.fields.flatMap((f) => (f.type.kind === "text" && !textValue(scene.fields[f.key]) && textValue(next.fields[f.key]) ? [{ path: [f.key], value: next.fields[f.key] }] : [])),
      ];
      const merged = editFrontMatter(firstText, edits).replace(/\s*$/, "\n") + "\n" + bodyOf(nextText).replace(/^\s+/, "");
      o.set(scene.file, merged);
      o.set(next.file, null);
      await this.#removeFrom(o, novel, { section: chapter }, next.id);
      await this.#retarget(o, novel, next.id, sceneId);
      await this.#renumber(o, novel, { section: chapter }, new Map());
      return { message: `${content(novel)}: merge “${next.title}” into “${scene.title}”` };
    });
  }

  /**
   * Delete a piece or a section (with what's in it). Its pieces are taken off the notes on them
   * (heffrey78/gh-writer#222); a note left on no piece is kept unattached or deleted as `notes` says,
   * and without it the delete is refused (NOTES_LEFT { notes }) for the app to ask. It stays in
   * history: see recentlyDeleted.
   */
  delete(id: string, { notes }: { notes?: "keep" | "delete" } = {}): Promise<OperationResult> {
    return this.#run(async (novel, o) => {
      const item = this.#find(novel, id);
      const gone = new Set(item.kind === "piece" ? [id] : novel.allPieces.filter((p) => within(novel, p.sectionId, id)).map((p) => p.id));
      const touched = novel.notes.filter((n) => n.scenes.some((s) => gone.has(s)) || n.pinned.some((s) => gone.has(s)));
      const left = touched.filter((n) => n.scenes.every((s) => gone.has(s)));
      if (left.length && !notes) {
        throw new OperationError("NOTES_LEFT", `${left.length === 1 ? "A note is" : `${left.length} notes are`} only on what's being deleted.`, { notes: left.map((n) => ({ id: n.id, title: n.title })) });
      }
      for (const n of touched) {
        const text = (await o.read(n.file)) ?? "";
        if (left.includes(n) && notes === "delete") {
          o.set(n.file, null);
          continue;
        }
        const scenes = n.scenes.filter((s) => !gone.has(s));
        const pinned = n.pinned.filter((s) => !gone.has(s));
        o.set(n.file, editFrontMatter(text, [scenes.length ? { path: ["scenes"], value: scenes } : { path: ["scenes"], remove: true }, pinned.length ? { path: ["pinned"], value: pinned } : { path: ["pinned"], remove: true }]));
      }
      // Spans at what's gone move to the piece after it in the story (D32), or (a start, at the very end) the piece before.
      const pieces = new Set(novel.pieces.map((p) => p.id));
      const order = [...storyOrder(novel).keys()].filter((p) => pieces.has(p));
      const moved = [...gone].map((g) => {
        const after = order.slice(order.indexOf(g) + 1).find((p) => !gone.has(p));
        const before = order.slice(0, Math.max(0, order.indexOf(g))).findLast((p) => !gone.has(p));
        return [g, { since: after ?? before, until: after }] as const;
      });
      await this.#moveSpans(o, novel, new Map(moved));
      if (item.kind === "piece") {
        const holder: Container = { section: this.#holder(novel, item.piece.sectionId!) };
        o.set(item.piece.file, null);
        await this.#removeFrom(o, novel, holder, id);
        await this.#renumber(o, novel, holder, new Map());
        return { message: `${content(novel)}: delete ${described(novel, item)}` };
      }
      for (const f of await o.files(item.section.dir)) o.set(f, null);
      const parent = item.section.parentId ? ({ section: this.#section(novel, item.section.parentId) } as Container) : ({ top: true } as Container);
      await this.#removeFrom(o, novel, parent, id);
      await this.#renumber(o, novel, parent, new Map());
      return { message: `${content(novel)}: delete ${vocabulary(novel.kind).level(item.level.key).one} “${item.section.title ?? "untitled"}”` };
    });
  }

  /** Pieces and sections deleted from the manuscript, newest first, that aren't back already. */
  async recentlyDeleted(limit = 30): Promise<DeletedItem[]> {
    const kind = await this.#kind();
    const log = await gitPort().deletions(this.root, kind.folders.content, 200).catch(() => []);
    const present = new Set(indexById(await this.#load()).keys());
    const sectionFile = new RegExp(`/_(${kind.levels.map((l) => l.key).join("|")})\\.yaml$`);
    const out: DeletedItem[] = [];
    for (const { oid: commit, committed: date, files } of log) {
      const deleted = files;
      const containers = deleted.filter((f) => sectionFile.test(f)).map((f) => dirnameOf(f));
      // A section's own files are part of it; the outermost sections are the items.
      const tops = containers.filter((d) => !containers.some((other) => other !== d && d.startsWith(`${other}/`)));
      for (const dir of tops) {
        const level = kind.levels.find((l) => deleted.includes(`${dir}/_${l.key}.yaml`))!;
        const data = parse((await this.#show(`${commit}^`, `${dir}/_${level.key}.yaml`)) ?? "") as { id?: string; title?: string } | null;
        if (data?.id && !present.has(data.id)) out.push({ commit, date, kind: level.key, id: data.id, title: data.title ?? "untitled", path: dir });
      }
      for (const file of deleted.filter((f) => f.endsWith(".md") && !tops.some((d) => f.startsWith(`${d}/`)))) {
        const text = (await this.#show(`${commit}^`, file)) ?? "";
        const fm = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1];
        const data = (fm ? parse(fm) : null) as { id?: string; title?: string } | null;
        if (data?.id && !present.has(data.id)) out.push({ commit, date, kind: kind.piece.key, id: data.id, title: data.title ?? nameOf(file), path: file });
      }
      if (out.length >= limit) break;
    }
    return out.slice(0, limit);
  }

  /** Bring back a deleted item from the commit before `commit` deleted it, into its place in the order. */
  restore(commit: string, id: string): Promise<OperationResult> {
    return this.#exclusive(async () => {
      const item = (await this.recentlyDeleted(200)).find((d) => d.commit === commit && d.id === id);
      if (!item) throw new OperationError("NOT_FOUND", "That isn't among the recently deleted.");
      const novel = await this.#load();
      const { kind } = novel;
      const o = new Overlay(this.root);
      const before = `${commit}^`;
      const isPiece = item.kind === kind.piece.key;
      const at = kind.levels.findIndex((l) => l.key === item.kind);
      // Where it was: its old container (by ID), and the sibling it followed.
      const parentDir = dirnameOf(item.path);
      const parentLevel = isPiece ? kind.levels.at(-1)! : parentDir === kind.folders.content ? undefined : kind.levels[at - 1];
      const parentFile = parentLevel ? `${parentDir}/_${parentLevel.key}.yaml` : orderPath(kind);
      const oldParent = (parse((await this.#show(before, parentFile)) ?? "") ?? {}) as Record<string, unknown>;
      const key = isPiece ? kind.piece.list : kind.levels[at]!.list;
      const oldList = Array.isArray(oldParent[key]) ? (oldParent[key] as string[]) : [];
      let container: Container;
      if (parentLevel) {
        const section = novel.allSections.find((s) => s.id === oldParent["id"]);
        if (!section) throw new OperationError("BAD_REQUEST", `The ${parentLevel.key} it was in is gone: bring that back first.`);
        container = { section };
      } else container = { top: true };

      // Its files, back under the container's current folder.
      const destDir = this.#dir(novel, container);
      const files = isPiece ? [item.path] : (await gitPort().listTree(this.root, before, item.path)).map((e) => e.path);
      const taken = new Set((await o.files(destDir)).map((f) => f.slice(destDir.length + 1).split("/")[0]!));
      const base = nameOf(item.path);
      let name = base;
      for (let n = 2; taken.has(name); n++) name = isPiece ? base.replace(/\.md$/, `-${n}.md`) : `${base}-${n}`;
      const newPath = `${destDir}/${name}`;
      for (const f of files) o.set(isPiece ? newPath : `${newPath}${f.slice(item.path.length)}`, (await this.#show(before, f)) ?? "");

      const current = await this.#list(o, novel, container);
      const previous = oldList.slice(0, oldList.indexOf(id)).reverse().find((s) => current.includes(s));
      const at2 = previous === undefined ? 0 : current.indexOf(previous) + 1;
      await this.#setList(o, novel, container, [...current.slice(0, at2), id, ...current.slice(at2)]);
      await this.#renumber(o, novel, container, new Map([[id, newPath]]));
      return transaction(this.root, await o.changes(), `${content(novel)}: restore ${vocabulary(novel.kind).of(item.kind).one} “${item.title}”`);
    });
  }

  // ——— Steps ———

  #run<T extends object>(fn: (novel: Book, o: Overlay) => Promise<T & { message: string }>): Promise<OperationResult & Omit<T, "message">> {
    return this.#exclusive(async () => {
      const novel = await this.#load();
      const o = new Overlay(this.root);
      const { message, ...rest } = await fn(novel, o);
      return { ...(await transaction(this.root, await o.changes(), message)), ...(rest as Omit<T, "message">) };
    });
  }

  /** The book's kind, without reading the book. */
  async #kind(): Promise<BookKind> {
    return this.#kindOf();
  }

  #load(): Promise<Book> {
    return loadBook(bookSource(this.root), this.#kindOf());
  }

  async #show(rev: string, path: string): Promise<string | undefined> {
    const bytes = await gitPort().readFile(this.root, rev, path).catch(() => null);
    return bytes ? decode(bytes) : undefined;
  }

  #find(novel: Book, id: string): Item {
    const piece = novel.allPieces.find((s) => s.id === id);
    if (piece) return { kind: "piece", piece };
    const section = novel.allSections.find((s) => s.id === id);
    if (section) return { kind: "section", section, level: novel.kind.levels.find((l) => l.key === section.level)! };
    throw new OperationError("NOT_FOUND", `Nothing in the ${vocabulary(novel.kind).content.one} has the ID “${id}”.`);
  }

  #piece(novel: Book, id: string): Piece {
    const piece = novel.allPieces.find((s) => s.id === id);
    if (!piece) throw new OperationError("NOT_FOUND", `No ${vocabulary(novel.kind).piece.one} “${id}”.`);
    return piece;
  }

  /** A section of the innermost level: one that holds pieces (a chapter). */
  #holder(novel: Book, id: string): Section {
    const section = novel.allSections.find((s) => s.id === id && s.level === pieceLevel(novel));
    if (!section) throw new OperationError("NOT_FOUND", `No ${vocabulary(novel.kind).level(pieceLevel(novel)).one} “${id}”.`);
    return section;
  }

  #section(novel: Book, id: string): Section {
    const section = novel.allSections.find((s) => s.id === id);
    if (!section) throw new OperationError("NOT_FOUND", `Nothing in the ${vocabulary(novel.kind).content.one} has the ID “${id}”.`);
    return section;
  }

  /**
   * Where a section of `level` goes: in `parentId`, a section of the level above, or (null) at the top,
   * where only the level the book starts at may be.
   */
  #containerFor(novel: Book, level: LevelDef, parentId: string | null): Container {
    const { levels } = novel.kind;
    const above = levels[levels.indexOf(level) - 1];
    if (parentId) {
      const parent = novel.allSections.find((s) => s.id === parentId && s.level === above?.key);
      if (!parent) throw new OperationError("NOT_FOUND", `No ${above?.key ?? "section"} “${parentId}”.`);
      return { section: parent };
    }
    const top = levels.find((l) => l.key === novel.levels[0]);
    if (top && levels.indexOf(level) > levels.indexOf(top)) throw new OperationError("BAD_REQUEST", `In a book organised in ${top.list}, a ${level.key} belongs to a ${above!.key}.`);
    if (top && levels.indexOf(level) < levels.indexOf(top)) throw new OperationError("BAD_REQUEST", `This book is organised in ${top.list}, not ${level.list}.`);
    return { top: true };
  }

  /** The order file of a container, and the key its list is under. */
  async #orderFile(o: Overlay, novel: Book, c: Container): Promise<{ path: string; key: string }> {
    if ("section" in c) {
      const level = novel.kind.levels.find((l) => l.key === c.section.level)!;
      return { path: c.section.file, key: childList(novel.kind, level) };
    }
    // The top: the list _order.yaml has, else the first level a book must have (a novel's chapters).
    const path = orderPath(novel.kind);
    const data = (parse((await o.read(path)) ?? "") ?? {}) as Record<string, unknown>;
    const starts = startLevels(novel.kind);
    return { path, key: (starts.find((l) => l.list in data) ?? starts.at(-1)!).list };
  }

  async #list(o: Overlay, novel: Book, c: Container): Promise<string[]> {
    const { path, key } = await this.#orderFile(o, novel, c);
    const data = (parse((await o.read(path)) ?? "") ?? {}) as Record<string, unknown>;
    return Array.isArray(data[key]) ? (data[key] as string[]) : [];
  }

  async #setList(o: Overlay, novel: Book, c: Container, list: string[]): Promise<void> {
    const { path, key } = await this.#orderFile(o, novel, c);
    o.set(path, editYaml((await o.read(path)) ?? "", [{ path: [key], value: list }]));
  }

  async #insert(o: Overlay, novel: Book, c: Container, id: string, after: string | null | undefined): Promise<void> {
    const list = await this.#list(o, novel, c);
    const at = after === undefined ? list.length : after === null ? 0 : list.indexOf(after) + 1;
    if (after && !list.includes(after)) throw new OperationError("BAD_REQUEST", `“${after}” isn't in that ${"section" in c ? c.section.level : "list"}.`);
    await this.#setList(o, novel, c, [...list.slice(0, at), id, ...list.slice(at)]);
  }

  async #removeFrom(o: Overlay, novel: Book, c: Container, id: string): Promise<void> {
    await this.#setList(o, novel, c, (await this.#list(o, novel, c)).filter((x) => x !== id));
  }

  /** A container's folder: a section's, or the book's content folder. */
  #dir(novel: Book, c: Container): string {
    return "section" in c ? c.section.dir : novel.kind.folders.content;
  }

  /** Move every file under `from` to `to`. */
  async #moveDir(o: Overlay, from: string, to: string): Promise<void> {
    if (from === to) return;
    await o.move((await o.files(from)).map((f) => [f, `${to}${f.slice(from.length)}`] as [string, string]));
  }

  /**
   * Give a container's children their numbered names in list order. `paths` has the current path of
   * children that moved or are new in this operation (the model has the rest).
   */
  async #renumber(o: Overlay, novel: Book, c: Container, paths: Map<string, string>): Promise<void> {
    const list = await this.#list(o, novel, c);
    const current = (id: string): string | undefined => paths.get(id) ?? novel.allPieces.find((s) => s.id === id)?.file ?? novel.allSections.find((x) => x.id === id)?.dir;
    const fileMoves: [string, string][] = [];
    const dirMoves: [string, string][] = [];
    list.forEach((id, i) => {
      const path = current(id);
      if (!path) return;
      const isFile = path.endsWith(".md");
      const base = nameOf(path, isFile ? ".md" : "");
      const slug = base.replace(/^\d+-/, "") || "untitled";
      const wanted = `${this.#dir(novel, c)}/${numberedName(i, list.length, slug)}${isFile ? ".md" : ""}`;
      if (wanted !== path) (isFile ? fileMoves : dirMoves).push([path, wanted]);
    });
    await o.move(fileMoves);
    // Folders move file by file; reading them all first lets two folders swap names.
    const all: [string, string][] = [];
    for (const [from, to] of dirMoves) for (const f of await o.files(from)) all.push([f, `${to}${f.slice(from.length)}`]);
    await o.move(all);
  }

  /** Relationships that start or end at `from` now do at `to`, and notes on it are on `to` (merged scenes). */
  async #retarget(o: Overlay, novel: Book, from: string, to: string): Promise<void> {
    // Notes on it are on the merged scene now (heffrey78/gh-writer#222); a pin goes too, unless that scene has one already.
    const pinnedThere = novel.notes.some((n) => n.pinned.includes(to));
    for (const n of novel.notes.filter((x) => x.scenes.includes(from) || x.pinned.includes(from))) {
      const scenes = [...new Set(n.scenes.map((s) => (s === from ? to : s)))];
      const pinned = [...new Set(n.pinned.flatMap((s) => (s !== from ? [s] : pinnedThere ? [] : [to])))];
      o.set(n.file, editFrontMatter((await o.read(n.file)) ?? "", [{ path: ["scenes"], value: scenes }, pinned.length ? { path: ["pinned"], value: pinned } : { path: ["pinned"], remove: true }]));
    }
    await this.#moveSpans(o, novel, new Map([[from, { since: to, until: to, piece: to }]]));
  }

  /**
   * Spans that start or end at a piece that's gone now do where `moved` says (D29): relationships in
   * relationships.yaml, link items in entry files and a field's changes, so none names a piece that
   * isn't there. A bound moved to none is taken off: an end then holds to the end. A key the field
   * declares as a detail of its items (a member's own `until`) is the field's, not a span, and is left.
   * A field that holds a piece (D31) names the one it was merged into (`piece`), and none where it was deleted.
   */
  async #moveSpans(o: Overlay, novel: Book, moved: Map<string, { since: string | undefined; until: string | undefined; piece?: string }>): Promise<void> {
    const edit = (bound: "since" | "until", at: unknown, path: (string | number)[]): YamlEdit[] => {
      if (typeof at !== "string" || !moved.has(at)) return [];
      const next = moved.get(at)![bound];
      return [next === undefined ? { path, remove: true } : { path, value: next }];
    };
    const path = `${novel.kind.folders.codex}/relationships.yaml`;
    let text = await o.read(path);
    if (text !== null) {
      for (const r of novel.relationships) for (const bound of ["since", "until"] as const) text = editYaml(text, edit(bound, r[bound], ["relationships", r.index, bound]));
      o.set(path, text);
    }
    for (const entry of novel.entities) {
      const was = await o.read(entry.file);
      if (was === null) continue;
      const data = readFrontMatter(was) ?? {};
      const edits: YamlEdit[] = [];
      const fields = (data["fields"] ?? {}) as Record<string, unknown>;
      const isPiece = new Set(fieldsOfType(novel, entry.type).flatMap((f) => (f.holds === "piece" ? [f.key] : [])));
      for (const f of fieldsOfType(novel, entry.type)) {
        const items = fields[f.key];
        if (f.holds === "piece" && typeof items === "string" && moved.has(items)) {
          const to = moved.get(items)!.piece;
          const others = Object.entries(fields).some(([k, v]) => k !== f.key && !(isPiece.has(k) && typeof v === "string" && moved.has(v) && !moved.get(v)!.piece));
          edits.push(to ? { path: ["fields", f.key], value: to } : { path: others ? ["fields", f.key] : ["fields"], remove: true });
          continue;
        }
        if (f.holds !== "entries" || !Array.isArray(items)) continue;
        const details = new Set((f.item ?? []).map((p) => p.key));
        items.forEach((item, i) => {
          if (item === null || typeof item !== "object") return;
          for (const bound of ["since", "until"] as const) if (!details.has(bound)) edits.push(...edit(bound, (item as Record<string, unknown>)[bound], ["fields", f.key, i, bound]));
        });
      }
      const changes = data["changes"];
      if (Array.isArray(changes))
        changes.forEach((c, i) => {
          // A change is from a piece on: one with nowhere to start is left for the writer to see.
          const value = c !== null && typeof c === "object" ? (c as Record<string, unknown>)["value"] : undefined;
          if (typeof value === "string" && moved.has(value) && isPiece.has(String((c as Record<string, unknown>)["field"]))) edits.push({ path: ["changes", i, "value"], value: moved.get(value)!.piece ?? null });
          if (c !== null && typeof c === "object") edits.push(...edit("since", (c as Record<string, unknown>)["since"], ["changes", i, "since"]).filter((e) => "value" in e));
        });
      if (edits.length) o.set(entry.file, editFrontMatter(was, edits));
    }
  }
}

/** The key a section of `level` lists its children under: the next level's list, or the pieces'. */
function childList(kind: BookKind, level: LevelDef): string {
  const next = kind.levels[kind.levels.indexOf(level) + 1];
  return next ? next.list : kind.piece.list;
}

const orderPath = (kind: BookKind) => `${kind.folders.content}/_order.yaml`;

/** Whether a section is `id` or inside it. */
function within(novel: Book, sectionId: string | undefined, id: string): boolean {
  const section = novel.allSections.find((s) => s.id === sectionId);
  return !!section && (section.id === id || within(novel, section.parentId, id));
}

/** What an item is, in the kind's words: "scene", "chapter", "part". */
const kindOf = (novel: Book, item: Item) => vocabulary(novel.kind).of(item.kind === "piece" ? novel.kind.piece.key : item.level.key).one;

/** An item as a commit message names it: scene “The Bridge”, chapter, part “Act One”. */
function described(novel: Book, item: Item): string {
  if (item.kind === "piece") return `${kindOf(novel, item)} “${item.piece.title}”`;
  const { title } = item.section;
  return item.level.titled || title ? `${kindOf(novel, item)} “${title ?? ""}”` : kindOf(novel, item);
}

/** A commit message's prefix: the kind's word for all its sections and pieces, "Manuscript". */
const content = (novel: Book) => vocabulary(novel.kind).content.One;

function required(value: string | undefined, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new OperationError("BAD_REQUEST", `A ${field} is required.`);
  return value.trim();
}

const sameContainer = (a: Container, b: Container) => ("top" in a && "top" in b) || ("section" in a && "section" in b && a.section.id === b.section.id);

/** `path` with a new slug, keeping its number prefix: 03-old.md → 03-new.md. */
function rename(path: string, slug: string, ext: string): string {
  const base = nameOf(path, ext);
  const number = /^(\d+)-/.exec(base)?.[1];
  return `${dirnameOf(path)}/${number ? `${number}-` : ""}${slug}${ext}`;
}

/** The body after front matter. */
function bodyOf(text: string): string {
  const m = /^﻿?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  return m ? text.slice(m[0].length) : text;
}

/** Offsets where each paragraph (block separated by blank lines) starts in `body`: at the start of its first line. */
function paragraphStarts(body: string): number[] {
  const first = body.search(/\S/);
  if (first < 0) return [];
  const starts = [body.lastIndexOf("\n", first) + 1];
  for (const m of body.matchAll(/\n[ \t]*\r?\n(?=[ \t]*\S)/g)) starts.push(m.index + m[0].length);
  return [...new Set(starts)].sort((a, b) => a - b);
}
