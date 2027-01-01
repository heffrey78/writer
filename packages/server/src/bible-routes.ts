import type { Context } from "hono";
import type { Hono } from "hono";
import { convertBook } from "./convert.ts";
import { OperationError } from "./operations.ts";
import type { NovelWorkspace } from "./workspace.ts";

export type Env = { Variables: { ws: NovelWorkspace } };

const STATUS = { BAD_REQUEST: 400, NOT_FOUND: 404, STALE: 409, REFERENCED: 409, BLOCKED: 409, NOTES_LEFT: 409 } as const;

/** Answer an operation's result, or its refusal with a code (and the references or path it's about). */
export async function operation(c: Context, run: () => Promise<object>, status: 200 | 201 = 200): Promise<Response> {
  try {
    return c.json(await run(), status);
  } catch (e) {
    if (!(e instanceof OperationError)) throw e;
    return c.json({ code: e.code, error: e.message, ...e.details }, STATUS[e.code]);
  }
}

export async function body(c: Context): Promise<Record<string, unknown>> {
  const data: unknown = await c.req.json().catch(() => ({}));
  return data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
}

/**
 * POST  /:id/bible/entities                    { type, name, …fields, notes?, id? } → 201 { id, file, commit }
 * PATCH /:id/bible/entities/:entity            { base, changes } → { file, commit }
 * POST  /:id/bible/entities/:entity/piece      { section, keep } → 201 { piece, file }: an event written as a piece at the section's end; kept (naming it) or removed (D31)
 * POST  /:id/bible/entities/:entity/delete     { base, confirm? } → { commit }, or 409 REFERENCED { references }
 * POST  /:id/bible/entities/edit               { edits: [{ id, base, changes }] } → { commit, files }: many entries, one commit
 * POST  /:id/bible/relationships/add           { relationships: [{ from, to, type, … }] } → { ids, commit }: several, one commit
 * POST  /:id/bible/undo                        { commit, files } → { commit, files }: that commit's files as they were before it, or 409 STALE
 * POST  /:id/bible/entities/:entity/merge     { into, bases: { keep, other } } → { commit, files }: the entry merged into another of its type (#173)
 * POST  /:id/bible/entities/:entity/link-names { pieces?, bases? } → { commit, linked }: its plain names made mentions, one commit (#172)
 * POST  /:id/bible/not-names                   { entry, piece, sentence, nth } → { commit }: "Not a name here" kept (D19)
 * POST  /:id/bible/not-names/delete            { entry, piece, sentence, nth } → { commit }: a name there again
 * POST  /:id/bible/different                   { a, b } → { commit }: "They're different" kept (D19)
 * POST  /:id/bible/different/delete            { a, b } → { commit }
 * POST  /:id/bible/relationships               { from, to, type, since?, until?, note? } → 201 { id, commit }
 * PATCH /:id/bible/relationships/:rel          { changes }
 * POST  /:id/bible/relationships/:rel/change   { at, type?, note? } → { id, commit }
 * POST  /:id/bible/relationships/:rel/end      { at }
 * POST  /:id/bible/relationships/:rel/delete
 * POST  /:id/bible/links                       { kind, from, to, since?, until?, note?, details? } → 201 { file, commit }: a link, written where its kind lives (D29)
 * POST  /:id/bible/links/add                   { links: [{ kind, from, to, … }] } → 201 { heldIn, commit }: several, in one commit or not at all
 * POST  /:id/bible/links/change                { id, changes: { since?, until?, note?, details? }, base? } → { commit }: null takes one off
 * POST  /:id/bible/links/end                   { id, at, base? } → { commit }
 * POST  /:id/bible/links/delete                { id, base? } → { commit }
 * POST  /:id/bible/link-kinds                 { holders, field } → 201 { kind }: a new kind of link (D29, #439), a field on each holding type
 * POST  /:id/bible/link-kinds/change          { kind, changes: { label?, reverse?, style?, graph?, reverseCard? } } → { commit }: null takes one off
 * POST  /:id/bible/link-kinds/delete          { kind } → { commit }: refused while links of it are written
 * POST  /:id/notes                              { title?, tags?, scenes?, note? } → 201 { id, file }: a writer's note (D12); untitled, its first words are its title
 * PATCH /:id/notes/:note                       { changes: { title?, tags?, scenes?, color?, note? }, base? } → { file }
 * POST  /:id/notes/:note/settle                { base?, named? } → { file }: left; untitled and empty, removed (file null); untitled, named from its first words; `named`, its file follows its new title
 * POST  /:id/notes/:note/pin                   { scene, pinned }: pinned to the top of the scene's notes (its other unpinned), or not
 * POST  /:id/notes/:note/delete                { base? }
 * POST  /:id/notes/:note/promote               { chapter, keep } → 201 { id, file }: the scene it became (what a module makes of one is the module's route)
 * POST  /:id/notes/:note/event                 { type, keep } → 201 { id, file }: the note made an event of the type (D31)
 * POST  /:id/migrate                           { shape?, entryNotes?, links?, sides?, choices?, labels?, leaveOut? } → { migrated, commit }: the book moved on, one commit: its kind's newest shape (D23), entries' notes into its notes (D20), its relationships into its entries as links (D29, format 4), as asked
 * POST  /:id/migrate/links                     { sides?, choices?, labels?, leaveOut? } → { plan }: what moving its relationships would do (#443); plan null when there are none to move
 * POST  /:id/convert                           { to } → { commit, files, notes }: the book made a book of the kind `to`, by its kind's modules' conversion, one commit (#39)
 * PUT   /:id/sidebar                           { sidebar: { groups?, hidden? } | null } → { commit, files }: the writer's arrangement of the sidebar in book.yaml, or the kind's again (#63)
 * POST  /:id/bible/entity-types                { key, prefix, label, folder?, color? }
 * PATCH /:id/bible/entity-types/:key           { label?, color? }
 * PUT   /:id/bible/entity-types/:key/fields    { fields, renames? } → { commit }: a type's fields (D18), the whole list
 * POST  /:id/bible/relationship-types          { key, label, inverse_label?, symmetric?, from_types?, to_types? }
 * PATCH /:id/bible/relationship-types/:key     { …changes }
 * Refusals: 400 BAD_REQUEST, 404 NOT_FOUND, 409 STALE { path }, 409 REFERENCED { references }, 409 BLOCKED (no git identity).
 */
export function bibleRoutes(routes: Hono<Env>): void {
  const bible = (c: Context<Env>) => c.var.ws.bible;
  routes.post("/:id/bible/entities", async (c) => {
    const { type, notes, id, ...fields } = await body(c);
    return operation(c, () => bible(c).createEntity(String(type ?? ""), fields as never, typeof notes === "string" ? notes : "", id === undefined ? undefined : String(id)), 201);
  });
  routes.patch("/:id/bible/entities/:entity", async (c) => {
    const { base, changes } = await body(c);
    return operation(c, async () => {
      const result = await bible(c).updateEntity(c.req.param("entity"), String(base ?? ""), (changes ?? {}) as never);
      // A new name: its GitHub label follows (heffrey78/gh-writer#10).
      if ((changes as { name?: unknown } | undefined)?.name !== undefined) void c.var.ws.issues?.refresh().catch(() => {});
      return result;
    });
  });
  routes.post("/:id/bible/entities/edit", async (c) => {
    const { edits } = await body(c);
    return operation(c, () => bible(c).editEntries(edits as never));
  });
  routes.post("/:id/bible/relationships/add", async (c) => {
    const { relationships } = await body(c);
    return operation(c, () => bible(c).addRelationships(relationships as never), 201);
  });
  routes.post("/:id/bible/undo", async (c) => {
    const { commit, files } = await body(c);
    return operation(c, () => bible(c).undo(String(commit ?? ""), files as never));
  });
  routes.post("/:id/bible/entities/:entity/merge", async (c) => {
    const { into, bases } = await body(c);
    return operation(c, () => bible(c).mergeEntries(String(into ?? ""), c.req.param("entity"), (bases ?? {}) as never));
  });
  routes.post("/:id/bible/entities/:entity/link-names", async (c) => {
    const { pieces, bases } = await body(c);
    return operation(c, () => bible(c).linkNames(c.req.param("entity"), Array.isArray(pieces) ? pieces.map(String) : undefined, (bases ?? {}) as Record<string, string>));
  });
  routes.post("/:id/bible/not-names", async (c) => operation(c, async () => bible(c).notAName((await body(c)) as never)));
  routes.post("/:id/bible/not-names/delete", async (c) => operation(c, async () => bible(c).forgetNotAName((await body(c)) as never)));
  routes.post("/:id/bible/different", async (c) => {
    const { a, b } = await body(c);
    return operation(c, () => bible(c).areDifferent(String(a ?? ""), String(b ?? "")));
  });
  routes.post("/:id/bible/different/delete", async (c) => {
    const { a, b } = await body(c);
    return operation(c, () => bible(c).forgetDifferent(String(a ?? ""), String(b ?? "")));
  });
  routes.post("/:id/bible/entities/:entity/piece", async (c) => {
    const { section, keep } = await body(c);
    return operation(c, () => bible(c).writeEvent(c.req.param("entity"), { section: String(section ?? ""), keep: keep === true }, c.var.ws.manuscript), 201);
  });
  routes.post("/:id/bible/entities/:entity/delete", async (c) => {
    const { base, confirm } = await body(c);
    return operation(c, () => bible(c).deleteEntity(c.req.param("entity"), String(base ?? ""), confirm === true));
  });
  routes.post("/:id/bible/relationships", async (c) => operation(c, async () => bible(c).createRelationship((await body(c)) as never), 201));
  routes.patch("/:id/bible/relationships/:rel", async (c) => {
    const { changes } = await body(c);
    return operation(c, () => bible(c).updateRelationship(c.req.param("rel"), (changes ?? {}) as never));
  });
  routes.post("/:id/bible/relationships/:rel/change", async (c) => {
    const { at, ...changes } = await body(c);
    return operation(c, () => bible(c).changeRelationship(c.req.param("rel"), String(at ?? ""), changes as never));
  });
  routes.post("/:id/bible/relationships/:rel/end", async (c) => {
    const { at } = await body(c);
    return operation(c, () => bible(c).endRelationship(c.req.param("rel"), String(at ?? "")));
  });
  routes.post("/:id/bible/links", async (c) => operation(c, async () => bible(c).addLink((await body(c)) as never), 201));
  routes.post("/:id/bible/links/add", async (c) => operation(c, async () => bible(c).addLinks((await body(c))["links"] as never), 201));
  routes.post("/:id/bible/links/change", async (c) => {
    const { id, changes, base } = await body(c);
    return operation(c, () => bible(c).changeLink(String(id ?? ""), (changes ?? {}) as never, typeof base === "string" ? base : undefined));
  });
  routes.post("/:id/bible/links/end", async (c) => {
    const { id, at, base } = await body(c);
    return operation(c, () => bible(c).endLink(String(id ?? ""), String(at ?? ""), typeof base === "string" ? base : undefined));
  });
  routes.post("/:id/bible/links/delete", async (c) => {
    const { id, base } = await body(c);
    return operation(c, () => bible(c).removeLink(String(id ?? ""), typeof base === "string" ? base : undefined));
  });
  routes.post("/:id/bible/link-kinds", async (c) => {
    const { holders, field } = await body(c);
    return operation(c, () => bible(c).addLinkKind(Array.isArray(holders) ? holders.map(String) : [], field as never), 201);
  });
  routes.post("/:id/bible/link-kinds/change", async (c) => {
    const { kind, changes } = await body(c);
    return operation(c, () => bible(c).changeLinkKind(String(kind ?? ""), (changes ?? {}) as never));
  });
  routes.post("/:id/bible/link-kinds/delete", async (c) => {
    const { kind } = await body(c);
    return operation(c, () => bible(c).removeLinkKind(String(kind ?? "")));
  });
  routes.post("/:id/notes", async (c) => operation(c, async () => bible(c).createNote((await body(c)) as never), 201));
  routes.patch("/:id/notes/:note", async (c) => {
    const { changes, base } = await body(c);
    return operation(c, () => bible(c).updateNote(c.req.param("note"), (changes ?? {}) as never, typeof base === "string" ? { base } : {}));
  });
  routes.post("/:id/notes/:note/settle", async (c) => {
    const { base, named } = await body(c);
    return operation(c, () => bible(c).settleNote(c.req.param("note"), { ...(typeof base === "string" ? { base } : {}), named: named === true }));
  });
  routes.post("/:id/notes/:note/pin", async (c) => {
    const { scene, pinned } = await body(c);
    return operation(c, () => bible(c).pinNote(c.req.param("note"), String(scene ?? ""), pinned !== false));
  });
  routes.post("/:id/notes/:note/delete", async (c) => {
    const { base } = await body(c);
    return operation(c, () => bible(c).deleteNote(c.req.param("note"), typeof base === "string" ? { base } : {}));
  });
  routes.post("/:id/notes/:note/promote", async (c) => {
    const { chapter, keep } = await body(c);
    return operation(c, () => bible(c).promoteNote(c.req.param("note"), String(chapter ?? ""), { keep: keep === true }, c.var.ws.manuscript), 201);
  });
  routes.post("/:id/notes/:note/event", async (c) => {
    const { type, keep } = await body(c);
    return operation(c, () => bible(c).eventFromNote(c.req.param("note"), { type: String(type ?? ""), keep: keep === true }), 201);
  });
  routes.post("/:id/migrate", async (c) => {
    const { entryNotes, shape, links, sides, choices, labels, leaveOut } = await body(c);
    return operation(c, () => bible(c).migrate({ entryNotes: entryNotes === true, shape: shape === true, links: links === true, ...linkOptions(sides, choices, labels, leaveOut) }));
  });
  routes.post("/:id/migrate/links", async (c) => {
    const { sides, choices, labels, leaveOut } = await body(c);
    return operation(c, async () => ({ plan: (await bible(c).linksMove(linkOptions(sides, choices, labels, leaveOut))) ?? null }));
  });
  routes.post("/:id/convert", async (c) => {
    const { to } = await body(c);
    const ws = c.var.ws;
    return operation(c, () => ws.exclusive(() => convertBook(ws.root, String(to ?? ""))));
  });
  routes.put("/:id/sidebar", async (c) => {
    const { sidebar } = await body(c);
    return operation(c, () => bible(c).updateSidebar(sidebar as never));
  });
  routes.post("/:id/bible/relationships/:rel/delete", async (c) => operation(c, () => bible(c).deleteRelationship(c.req.param("rel"))));
  routes.post("/:id/bible/entity-types", async (c) => operation(c, async () => bible(c).createEntityType((await body(c)) as never), 201));
  routes.patch("/:id/bible/entity-types/:key", async (c) => operation(c, async () => bible(c).updateEntityType(c.req.param("key"), (await body(c)) as never)));
  routes.put("/:id/bible/entity-types/:key/fields", async (c) => {
    const { fields, renames, events } = await body(c);
    return operation(c, () => bible(c).setTypeFields(c.req.param("key"), fields as never, (renames ?? []) as never, typeof events === "boolean" ? events : undefined));
  });
  routes.post("/:id/bible/tools", async (c) => operation(c, () => bible(c).updateTools()));
  routes.get("/:id/bible/sets", async (c) => c.json({ sets: await bible(c).sets() }));
  routes.post("/:id/bible/sets/:key", async (c) => {
    const { use } = await body(c);
    return operation(c, () => bible(c).addSet(c.req.param("key"), Array.isArray(use) ? use.map(String) : []));
  });
  routes.post("/:id/bible/relationship-types", async (c) => operation(c, async () => bible(c).createRelationshipType((await body(c)) as never), 201));
  routes.patch("/:id/bible/relationship-types/:key", async (c) => operation(c, async () => bible(c).updateRelationshipType(c.req.param("key"), (await body(c)) as never)));
}

/** A move's sides and choices from a request: only the values they may be. */
function linkOptions(sides: unknown, choices: unknown, labels: unknown, leaveOut: unknown): { sides?: Record<string, "from" | "to">; choices?: Record<string, "field" | "links">; labels?: Record<string, "own" | "default" | "apart">; leaveOut?: string[] } {
  const only = <T extends string>(o: unknown, values: readonly T[]) =>
    o && typeof o === "object" ? (Object.fromEntries(Object.entries(o).filter(([, v]) => values.includes(v as T))) as Record<string, T>) : undefined;
  const s = only(sides, ["from", "to"] as const);
  const c = only(choices, ["field", "links"] as const);
  const l = only(labels, ["own", "default", "apart"] as const);
  return { ...(s ? { sides: s } : {}), ...(c ? { choices: c } : {}), ...(l ? { labels: l } : {}), ...(Array.isArray(leaveOut) ? { leaveOut: leaveOut.map(String) } : {}) };
}
