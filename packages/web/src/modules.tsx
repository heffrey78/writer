import { recordTypesOf, vocabulary, type Book, type BookKind, type Entity, type Piece, type ModuleRecord, type Note, type RecordTypeDef, type Vocabulary } from "@writer/core";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Fragment, useCallback, useState } from "react";
import { usePictureActions, type PictureRef } from "./pictures/actions.ts";
import type { PictureActions, PicturePlace } from "./pictures/menu.ts";
import type { PictureMenuRequest } from "./pictures/picture-menu.tsx";
import { Route, useNavigate } from "react-router";
import { create } from "zustand";
import { useCommands, type Command } from "./commands.ts";
import { Button } from "./ui/button.tsx";
import { Tip } from "./ui/tip.tsx";
import type { SpellService } from "@writer/editor/react";
import type { QuickEntries } from "./bible/quick-entries.ts";
import type { Workspace } from "./novel/workspace.ts";

/*
 * Modules' web halves (D14): the views and commands a module adds to the app, for books of the kinds
 * that list it. The web app's entry point (main.tsx) registers the modules it ships; the base reads
 * them only through webModulesOf. A module's core half (fields, checks) comes with the book's kind.
 */

/** The open book, as a module's view and commands see it. */
export interface BookView {
  novelId: string;
  novel: Book;
  workspace: Workspace;
  /** For a view that writes (a record's page, a run of pieces in the writing view, #64): the book's spell checker and quick entries. */
  spell?: { service: SpellService; onAddWord: (w: string) => void } | undefined;
  entries?: QuickEntries | undefined;
}

/** A page of the book a module adds: its route under the book (and below it), and its place in the sidebar. */
export interface ModuleView {
  path: string;
  label: string;
  icon: LucideIcon;
  /**
   * The sidebar's group it's listed in where the kind's sidebar doesn't place it (#61), after the
   * group's pages; none for a page reached another way (today's entry). Its path is its key in a kind's sidebar.
   */
  group?: "Plan" | "Revise";
  /** Pages below it it lists under it in the sidebar (a book's boards): each at `<path>/<item's path>`. */
  items?(novel: Book): { path: string; label: string }[];
  render(view: BookView): ReactNode;
}

/** A tab of the story map a module adds (the swimlanes, the timeline): at /story-map/<key>, in the order the kind lists its modules, and under "Go to". */
export interface StoryMapTab {
  key: string;
  label: string;
  /** Words the palette also finds it by. */
  keywords?: readonly string[];
  render(view: BookView): ReactNode;
}

/** An order the outline can show its table and cards in, beside reading order (story time): at ?order=<key>, remembered. */
export interface OutlineOrder {
  key: string;
  label: (kind: BookKind) => string;
  table(view: BookView): ReactNode;
  cards(view: BookView): ReactNode;
}

/** A way the outline shows the book, beside its table and cards (the drafting board): at /outline/<key>, remembered. Reading order only. */
export interface OutlineView {
  key: string;
  label: string;
  render(view: BookView): ReactNode;
}

/** What a module offers under a story-time editor once a day of the story has become a date: dating Day 1 from it. */
export type DayToDate = (view: { novelId: string; novel: Book; day: number; date: string; done: () => void }) => ReactNode;

/** What a module asks about a piece on its card, under its details, or nothing: whether it's part of the flashback before it. `piece` as it's written now. */
export type PieceQuestion = (view: BookView & { piece: Piece }) => ReactNode;

/** A section a module adds to the profile of an entry of a type: a plotline's beats. */
export interface ProfileSection {
  entityType: string;
  render(view: BookView & { entity: Entity }): ReactNode;
}

/** A module's record as its page shows it: on its own, beside the codex's list (#134), or in the right sidebar's Entry tab. */
export interface RecordPageView extends BookView {
  record: ModuleRecord;
  /** Beside the codex's list or in the Entry tab: its title is a level-2 heading with this ID; with `modal`, the page's own top heading (the list not showing, or in a modal). */
  embedded?: { headingId: string; modal?: boolean };
  /** The whole page, or the Entry tab's, which leaves out deleting it and links to the page. */
  size?: "page" | "tab";
}

/**
 * How the app shows a module's records (an off-page event): its page at /<key>/<id>, over the codex's
 * gallery; its section of the gallery, after the entries; what a mention of one shows; making one
 * from its title, and from a note.
 */
export interface WebRecordType {
  /** Its record type's key, as the module's core half declares it: "event". */
  type: string;
  page(view: RecordPageView): ReactNode;
  /** Its section of the codex's gallery, found by the gallery's search, in its order ("name", or by first appearance). */
  gallery(view: { novelId: string; novel: Book; query: string; sort: string }): ReactNode;
  /** What a mention card says of one, under its title: `open` opens it in the Entry tab. */
  card(view: { novelId: string; novel: Book; record: ModuleRecord; open: () => void }): ReactNode;
  /** Making one from its title, in its modal: what the title field suggests, a line said under it, and the new one's ID. */
  create: { placeholder: string; hint?(view: BookView): ReactNode; make(view: BookView, title: string): Promise<string> };
  /** Making one of a note (heffrey78/gh-writer#205): the choice ("An off-page event, the note as its note"), its button, a line under them, and the new one's ID. */
  fromNote?: { label: string; action: string; hint?(view: BookView): ReactNode; make(view: BookView, note: Note, keep: boolean): Promise<string> };
}

/**
 * Something a module offers on a book's tile on the shelf (Today's entry): it opens the book at
 * `path`. `command` is its palette command's id in the book (daily.today), which the shelf offers too,
 * for the book most recently opened.
 */
export interface ShelfAction {
  label: string;
  path: string;
  command: string;
}

/**
 * A place a module offers for words dictated before a place was chosen (#259): Today's entry. Its
 * label in the book's words; `piece` finds the piece, or makes it, and says its ID.
 */
export interface PlaceTarget {
  key: string;
  label(words: Vocabulary): string;
  piece(bookId: string): Promise<string>;
}

/** The note or entry a page shows, as a module's action on it sees it. */
export type PageSubject = { note: Note } | { entity: Entity };

/**
 * Something a module offers on a note's page and an entry's (Put on a board…, #208): a button among
 * the page's own, and a command in the palette while the page is open. Either shows what `render`
 * returns (its dialog) until it calls `close`.
 */
export interface PageAction {
  key: string;
  label: string;
  icon: LucideIcon;
  /** Words the palette also finds it by. */
  keywords?: readonly string[];
  /** The pages it's on. */
  on: readonly ("note" | "entry")[];
  render(view: { novelId: string; novel: Book; subject: PageSubject; close: () => void }): ReactNode;
}

/**
 * Something a module offers on a piece (Cook this, #494): on its own page under its title, and on its
 * card in the details beside the text. `commands` are in the palette while the piece is open, or has
 * the caret in its section. `piece` as it's written now. `onCard` is one place it leads, offered where
 * the piece is a card elsewhere (a mood board's, D35): a name, an icon and the page under the book.
 */
export interface PieceAction {
  key: string;
  render(view: BookView & { piece: Piece; on: "page" | "card" }): ReactNode;
  commands?(view: BookView & { piece: Piece; navigate: (to: string) => void }): Command[];
  onCard?(view: { novelId: string; novel: Book; piece: Piece }): { label: string; icon: LucideIcon; path: string };
}

/**
 * A file type of a module's that shows pictures (a mood board, #372): its files are places the picture
 * menu copies to and goes to. Its core half's FileTypeDef edits the file; this names them and opens one.
 */
export interface PictureFileType {
  /** Its FileTypeDef's key: "board". */
  type: string;
  /** Its files, together, in a list of places: "Boards". */
  label: string;
  /** One of them, inside a sentence: "board". */
  one: string;
  /** A file's page, under the book, by its ID: "boards/board_t0llhs". */
  path(id: string): string;
}

export interface WebModule {
  /** The module's id, as its kind lists it. */
  id: string;
  views?: readonly ModuleView[];
  shelfActions?: readonly ShelfAction[];
  /** Places it offers a dictation, first in the picker (Today's entry). */
  placeTargets?: readonly PlaceTarget[];
  records?: readonly WebRecordType[];
  storyMapTabs?: readonly StoryMapTab[];
  profileSections?: readonly ProfileSection[];
  outlineOrders?: readonly OutlineOrder[];
  outlineViews?: readonly OutlineView[];
  dayToDate?: DayToDate;
  pieceQuestion?: PieceQuestion;
  pageActions?: readonly PageAction[];
  pieceActions?: readonly PieceAction[];
  pictureFiles?: readonly PictureFileType[];
  /** What it keeps in sight over every page of the book (a recipe's timers), or null while there's nothing to. */
  strip?(view: BookView): ReactNode;
  /** Commands in the palette while a book that uses it is open. Its views are offered under "Go to" without asking. */
  commands?(view: BookView & { navigate: (to: string) => void }): Command[];
}

const registry = new Map<string, WebModule>();

/** Make a module's web half known: done by the web app's entry point, for each module it ships. */
export function registerWebModule(module: WebModule): void {
  registry.set(module.id, module);
}

/** The web halves of the modules a kind lists, in its order. A module without one adds nothing here. */
export function webModulesOf(kind: BookKind): WebModule[] {
  return (kind.modules ?? []).flatMap((id) => registry.get(id) ?? []);
}

/** The web halves of the modules named, in their order: a book on the shelf, whose kind's modules its entry lists. */
export const webModulesByIds = (ids: readonly string[]): WebModule[] => ids.flatMap((id) => registry.get(id) ?? []);

/**
 * The picture menu (#370) for a module's own pictures (a board's cards, #373): what every place does
 * with a picture of the book (Open, Copy picture, Copy to…, Save a copy…, Delete from the book…), and
 * what the module adds (`own`: Remove, Go to where it's used). The module opens it with
 * `usePictureMenuTrigger`'s handlers, or `pictureMenuKey` and `openPictureMenu` where what has the
 * focus isn't the picture (a board's card, around it).
 */
export function usePictureMenuFor(novelId: string): (picture: PictureRef, own: PictureActions, options?: { place?: PicturePlace; refocus?: () => void }) => PictureMenuRequest {
  const common = usePictureActions(novelId);
  return useCallback(
    (picture, own, { place = "board", refocus } = {}) => ({ place, alt: picture.alt, actions: { ...common(picture, refocus ? { refocus } : {}), ...own } }),
    [common],
  );
}
export { openPictureMenu, pictureMenuKey, usePictureMenuTrigger, type PictureMenuRequest } from "./pictures/picture-menu.tsx";
export type { PictureActions, PicturePlace } from "./pictures/menu.ts";
export type { PictureRef } from "./pictures/actions.ts";

/** The file types of the book's modules that show pictures, for the picture menu. */
export const modulePictureFiles = (kind: BookKind): PictureFileType[] => webModulesOf(kind).flatMap((m) => m.pictureFiles ?? []);

/** The views the book's modules add. */
export const moduleViews = (kind: BookKind): ModuleView[] => webModulesOf(kind).flatMap((m) => m.views ?? []);

/** The story map tabs the book's modules add, in the order its kind lists them. */
export const moduleStoryMapTabs = (kind: BookKind): StoryMapTab[] => webModulesOf(kind).flatMap((m) => m.storyMapTabs ?? []);

/** The profile sections the book's modules add for an entry of `type`. */
export const moduleProfileSections = (kind: BookKind, type: string): ProfileSection[] => webModulesOf(kind).flatMap((m) => (m.profileSections ?? []).filter((s) => s.entityType === type));

/** What the book's modules offer on a note's page or an entry's. */
export const modulePageActions = (kind: BookKind, on: "note" | "entry"): PageAction[] => webModulesOf(kind).flatMap((m) => (m.pageActions ?? []).filter((a) => a.on.includes(on)));

/**
 * The book's modules' actions on a note's or an entry's page: their buttons (icons alone with
 * `narrow`, named for a screen reader), their commands in the palette, and the dialog one opened.
 */
export function ModulePageActions({
  novelId,
  novel,
  subject,
  narrow,
  className,
  labelClassName,
  iconSize,
  tip = false,
}: {
  novelId: string;
  novel: Book;
  subject: PageSubject;
  /** Icons alone, each named by its label. */
  narrow?: boolean;
  className?: string;
  labelClassName?: string;
  /** The icon's size, when it isn't the default for `narrow`. */
  iconSize?: string;
  /** Each icon's name shown beside it on hover and focus (#359), where pointers are. */
  tip?: boolean;
}) {
  const actions = modulePageActions(novel.kind, "note" in subject ? "note" : "entry");
  const [open, setOpen] = useState<string>();
  useCommands(
    () => actions.map((a) => ({ id: `page.${a.key}`, title: a.label, group: "note" in subject ? "Notes" : vocabulary(novel.kind).codex.One, keywords: [...(a.keywords ?? [])], run: () => setOpen(a.key) })),
    [actions.map((a) => a.key).join()],
  );
  const opened = actions.find((a) => a.key === open);
  return (
    <>
      {actions.map(({ key, label, icon: Icon }) => (
        <Tip key={key} label={label} off={!tip}>
          <Button variant="ghost" size="sm" className={className} aria-label={narrow ? label : undefined} title={tip ? undefined : label} onClick={() => setOpen(key)}>
            <Icon className={iconSize ?? (narrow ? "size-5" : "size-4")} aria-hidden /> {!narrow && <span className={labelClassName}>{label}</span>}
          </Button>
        </Tip>
      ))}
      {opened?.render({ novelId, novel, subject, close: () => setOpen(undefined) })}
    </>
  );
}

/** What the book's modules offer on a piece, on its page or its card. */
export function ModulePieceActions(view: BookView & { piece: Piece; on: "page" | "card" }) {
  const actions = webModulesOf(view.novel.kind).flatMap((m) => m.pieceActions ?? []);
  // An action may be on one of the two only: with nothing to show, there's no gap for it.
  return actions.length ? <div className="flex flex-wrap items-center gap-2 empty:hidden">{actions.map((a) => <Fragment key={a.key}>{a.render(view)}</Fragment>)}</div> : null;
}

/** Where the book's modules' actions on a piece lead, for a card that stands for it on another page. */
export const modulePieceLinks = (view: { novelId: string; novel: Book; piece: Piece }) => webModulesOf(view.novel.kind).flatMap((m) => (m.pieceActions ?? []).flatMap((a) => (a.onCard ? [{ key: a.key, ...a.onCard(view) }] : [])));

/** What the book's modules keep in sight, over the page. */
export const ModuleStrips = (view: BookView) => webModulesOf(view.novel.kind).map((m) => <Fragment key={m.id}>{m.strip?.(view)}</Fragment>);

/** The commands of what the book's modules offer on the open piece. */
export function ModulePieceCommands(view: BookView & { piece: Piece }) {
  const navigate = useNavigate();
  const { novelId, novel, piece } = view;
  useCommands(() => webModulesOf(novel.kind).flatMap((m) => (m.pieceActions ?? []).flatMap((a) => a.commands?.({ ...view, navigate: (to) => void navigate(to) }) ?? [])), [novelId, novel.kind, piece.id, piece.title, navigate]);
  return null;
}

/** The orders the book's modules add to the outline. */
export const moduleOutlineOrders = (kind: BookKind): OutlineOrder[] => webModulesOf(kind).flatMap((m) => m.outlineOrders ?? []);

/** The views the book's modules add to the outline. */
export const moduleOutlineViews = (kind: BookKind): OutlineView[] => webModulesOf(kind).flatMap((m) => m.outlineViews ?? []);

/** What the book's modules offer once a day of the story has become a date. */
export const moduleDayToDate = (kind: BookKind): DayToDate[] => webModulesOf(kind).flatMap((m) => (m.dayToDate ? [m.dayToDate] : []));

/** What the book's modules ask about a piece. */
export const modulePieceQuestions = (kind: BookKind): PieceQuestion[] => webModulesOf(kind).flatMap((m) => (m.pieceQuestion ? [m.pieceQuestion] : []));

/** The book's modules' records as the app shows them, each with its type's declaration (its words), in the order its kind lists them. */
export const moduleRecordTypes = (kind: BookKind): (WebRecordType & { def: RecordTypeDef })[] =>
  webModulesOf(kind).flatMap((m) => (m.records ?? []).flatMap((r) => {
    const def = recordTypesOf(kind).find((t) => t.key === r.type);
    return def ? [{ ...r, def }] : [];
  }));

/** How the app shows one of the book's modules' records, by its type's key. */
export const moduleRecordType = (kind: BookKind, type: string) => moduleRecordTypes(kind).find((t) => t.type === type);

/**
 * A new record of a module's type asked for (the codex's gallery, the Timeline, the palette): it
 * opens in its modal over the codex, from its title (heffrey78/gh-writer#236).
 */
export const useNewRecord = create<{ type: string | null; ask: (type: string | null) => void }>((set) => ({ type: null, ask: (type) => set({ type }) }));

/** Routes for the book's modules' views, to go among the book's own. */
export function moduleRoutes(view: BookView) {
  return moduleViews(view.novel.kind).map((v) => <Route key={v.path} path={`${v.path}/*`} element={v.render(view)} />);
}

/** Offers the book's modules' commands in the palette while it's open, and a way to each of their views. */
export function ModuleCommands(view: BookView) {
  const navigate = useNavigate();
  const { novelId, novel, workspace } = view;
  useCommands(
    (): Command[] =>
      webModulesOf(novel.kind).flatMap((m) => [
        // A view without a place in the sidebar is reached another way (today's entry, by its own command).
        ...(m.views ?? []).filter((v) => v.group).map((v) => ({ id: `${m.id}.view.${v.path}`, title: v.label, group: "Go to", run: () => void navigate(`/novels/${novelId}/${v.path}`) })),
        ...(m.storyMapTabs ?? []).map((t) => ({ id: `${m.id}.story-map.${t.key}`, title: `${vocabulary(novel.kind).map.One}: ${t.label}`, group: "Go to", keywords: ["diagram", ...(t.keywords ?? [])], run: () => void navigate(`/novels/${novelId}/story-map/${t.key}`) })),
        ...(m.commands?.({ ...view, navigate: (to) => void navigate(to) }) ?? []),
      ]),
    [novelId, novel, workspace, navigate],
  );
  return null;
}
