import { Extension, type Editor } from "@tiptap/core";
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { Node as ProseNode } from "@tiptap/pm/model";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { appContextMenu } from "./context-menu.ts";
import { watchLongPress, type LongPress } from "./long-press.ts";
import { insertBlock } from "./structure.ts";

/*
 * Pictures in the prose (D10, heffrey78/gh-writer#203): the editor hands image files dropped or pasted in, and a picture
 * to change (Enter on it, or a double-click), to the app, which asks for its description and caption
 * and saves its file; then puts it in, or changes it, with these commands. Backspace and Delete remove
 * a selected picture like any other block; Alt+↑ and Alt+↓ move it past the block before or after (#200).
 */

export interface PictureAttrs {
  /** As written in the Markdown: /images/<name>, from the repository's root. */
  url: string;
  alt: string;
  caption?: string | null;
}

export interface PictureCallbacks {
  /** Image files dropped or pasted into the text, to put in at `at` (a position in the document). */
  add?: (files: File[], at: number) => void;
  /** The picture at `at` to change: Enter on it while it's selected, or a double-click. */
  edit?: (at: number) => void;
  /** The picture at `at` to replace with another: Change… on its toolbar (#200). */
  change?: (at: number) => void;
  /**
   * The picture at `at`'s menu (#371): a right-click on it (`event`, for the app's own right-click
   * menu to add its items to), a long press (`touch`), the Menu key or Shift+F10 on it selected, or
   * More… on its toolbar. `x` and `y` are where the menu goes. The picture is selected first.
   */
  menu?: (at: number, how: PictureMenuOpening) => void;
}

export interface PictureMenuOpening {
  x: number;
  y: number;
  /** The right-click that asked for it; none from the keyboard, the toolbar or a long press. */
  event?: MouseEvent;
  /** A long press: a phone's sheet rather than a menu. */
  touch?: boolean;
  /** From the keyboard: the menu's first item takes the focus. */
  keyboard?: boolean;
}

export const PicturesExtension = Extension.create<{ callbacks: () => PictureCallbacks }>({
  name: "ghwPictures",
  addOptions: () => ({ callbacks: () => ({}) }),
  addProseMirrorPlugins() {
    const callbacks = this.options.callbacks;
    return [
      new Plugin({
        key: ROWS,
        state: {
          init: (_, state) => pictureRows(state.doc),
          apply: (tr, rows) => (tr.docChanged ? pictureRows(tr.doc) : rows),
        },
        props: { decorations: (state) => ROWS.getState(state) },
      }),
      new Plugin({ key: new PluginKey("ghwPictureShown"), view: (view) => watchForPicture(view) }),
      new Plugin({
        key: new PluginKey("ghwPictures"),
        view: (view) => new PictureToolbar(view, callbacks),
        props: {
          handleDOMEvents: {
            // A right-click on a picture selects it, and only it: the browser would select the text by it.
            mousedown: (view, event) => {
              if (event.button !== 2 || !callbacks().menu) return false;
              const at = pictureFrom(view, event.target);
              if (at === undefined) return false;
              event.preventDefault();
              view.focus();
              select(view, at);
              return true;
            },
            contextmenu: (view, event) => {
              const menu = callbacks().menu;
              if (!menu) return false;
              // A long press just opened it: this is the same press, Android's own menu not wanted.
              if (pressing.get(view)?.justFired()) {
                event.preventDefault();
                return true;
              }
              // On a picture, or (from the keyboard, the app's menu sent to the text) with one selected.
              const at = pictureFrom(view, event.target) ?? (event.target === view.dom ? selectedPicture(view.state) : undefined);
              if (at === undefined) return false;
              select(view, at);
              menu(at, { x: event.clientX, y: event.clientY, event });
              return true;
            },
          },
          handleDrop: (view, event, _slice, moved) => {
            const files = imageFiles(event.dataTransfer);
            const add = callbacks().add;
            if (moved || !files.length || !add) return false;
            event.preventDefault();
            add(files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.from);
            return true;
          },
          handlePaste: (view, event) => {
            const files = imageFiles(event.clipboardData);
            const add = callbacks().add;
            if (!files.length || !add) return false;
            event.preventDefault();
            add(files, view.state.selection.from);
            return true;
          },
          handleKeyDown: (view, event) => {
            const { selection } = view.state;
            // The Menu key and Shift+F10 on a selected picture: its menu, under it. The desktop app's
            // own menu sends them on as a right-click on the text, which comes to the picture's (above).
            if ((event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) && !appContextMenu()) {
              const at = selectedPicture(view.state);
              const menu = callbacks().menu;
              if (at === undefined || !menu) return false;
              event.preventDefault();
              menu(at, { ...under(view, at), keyboard: true });
              return true;
            }
            if (event.altKey && !event.shiftKey && !event.ctrlKey && !event.metaKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
              if (!(selection instanceof NodeSelection) || selection.node.type.name !== "picture") return false;
              event.preventDefault();
              const tr = movePictureTr(view.state, selection.from, event.key === "ArrowUp" ? -1 : 1);
              if (tr) view.dispatch(tr.scrollIntoView());
              return true;
            }
            const edit = callbacks().edit;
            if (event.key !== "Enter" || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || !edit) return false;
            if (!(selection instanceof NodeSelection) || selection.node.type.name !== "picture") return false;
            event.preventDefault();
            edit(selection.from);
            return true;
          },
          handleDoubleClickOn: (view, _pos, node, nodePos) => {
            const edit = callbacks().edit;
            if (node.type.name !== "picture" || !edit) return false;
            view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, nodePos)));
            edit(nodePos);
            return true;
          },
        },
      }),
    ];
  },
});

/** Each editor's long presses on its pictures: what the right-click after one asks of it. */
const pressing = new WeakMap<EditorView, LongPress>();

/** The position of the picture `target` is in, in `view`'s text; undefined if it isn't in one. */
function pictureFrom(view: EditorView, target: EventTarget | null): number | undefined {
  const figure = target instanceof Element ? target.closest(".ghw-picture") : null;
  if (!figure || !view.dom.contains(figure)) return undefined;
  let at: number | undefined;
  view.state.doc.descendants((node, pos) => {
    if (at !== undefined) return false;
    if (node.type.name === "picture" && view.nodeDOM(pos) === figure) at = pos;
    return !node.isTextblock;
  });
  return at;
}

function selectedPicture(state: EditorState): number | undefined {
  const { selection } = state;
  return selection instanceof NodeSelection && selection.node.type.name === "picture" ? selection.from : undefined;
}

function select(view: EditorView, at: number): void {
  if (selectedPicture(view.state) !== at) view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, at)));
}

/** Where a picture's menu goes when the keyboard asks for it: at its image's bottom left. */
function under(view: EditorView, at: number): PictureMenuOpening {
  const figure = view.nodeDOM(at) as HTMLElement | null;
  const box = (figure?.querySelector("img") ?? figure)?.getBoundingClientRect?.();
  return box ? { x: box.left + 16, y: Math.min(box.bottom, window.innerHeight - 8) } : { x: 0, y: 0 };
}

/**
 * A selected picture's small toolbar (#200): Describe…, Change… and Remove, over its top right corner
 * while the text has the focus. A press on it leaves the focus in the text. The keys do the same
 * (Enter, Delete), so it's for a pointer or a finger, and out of the Tab order. More… opens the
 * picture's menu (#371), as the Menu key does.
 */
class PictureToolbar {
  readonly #view: EditorView;
  readonly #callbacks: () => PictureCallbacks;
  readonly #bar: HTMLDivElement;
  readonly #change: HTMLButtonElement;
  readonly #more: HTMLButtonElement;
  readonly #pressing: LongPress;
  #at = -1;
  readonly #follow = () => this.update(this.#view);

  constructor(view: EditorView, callbacks: () => PictureCallbacks) {
    this.#view = view;
    this.#callbacks = callbacks;
    const bar = (this.#bar = document.createElement("div"));
    bar.className = "ghw-picture-toolbar";
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "Picture");
    bar.hidden = true;
    const button = (label: string, run: (at: number) => void) => {
      const b = document.createElement("button");
      b.type = "button";
      b.tabIndex = -1;
      b.textContent = label;
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", () => this.#at >= 0 && run(this.#at));
      bar.append(b);
      return b;
    };
    button("Describe…", (at) => this.#callbacks().edit?.(at));
    this.#change = button("Change…", (at) => (this.#callbacks().change ?? this.#callbacks().edit)?.(at));
    button("Remove", (at) => {
      const tr = removePictureTr(this.#view.state, at);
      if (!tr) return;
      this.#view.dispatch(tr);
      this.#view.focus();
    });
    this.#more = button("More…", (at) => {
      const box = this.#more.getBoundingClientRect();
      this.#callbacks().menu?.(at, { x: box.left, y: box.bottom });
    });
    this.#more.setAttribute("aria-haspopup", "menu");
    // A finger held on a picture: its menu, as a sheet.
    this.#pressing = watchLongPress(
      view.dom,
      (target) => (this.#callbacks().menu ? pictureFrom(view, target) : undefined),
      (at, where) => {
        if (!this.#view.state.doc.nodeAt(at) || this.#view.state.doc.nodeAt(at)?.type.name !== "picture") return;
        select(this.#view, at);
        this.#callbacks().menu?.(at, { ...where, touch: true });
      },
    );
    pressing.set(view, this.#pressing);
    // Beside the text, so it's in the same dialog as the text when there is one (a note's page, #200).
    (view.dom.parentElement ?? document.body).append(bar);
    view.dom.addEventListener("focus", this.#follow);
    view.dom.addEventListener("blur", this.#follow);
    window.addEventListener("scroll", this.#follow, true);
    window.addEventListener("resize", this.#follow);
  }

  update(view: EditorView): void {
    const { selection } = view.state;
    const picture = selection instanceof NodeSelection && selection.node.type.name === "picture" && view.editable && view.hasFocus() && !!this.#callbacks().edit;
    const figure = picture ? (view.nodeDOM(selection.from) as HTMLElement | null) : null;
    if (!picture || !figure?.getBoundingClientRect) {
      this.#at = -1;
      this.#bar.hidden = true;
      return;
    }
    this.#at = selection.from;
    this.#change.hidden = !this.#callbacks().change;
    this.#more.hidden = !this.#callbacks().menu;
    this.#bar.hidden = false;
    const img = figure.querySelector("img") ?? figure;
    const box = img.getBoundingClientRect();
    // From where the bar is placed: its offset parent, scrolled as it is.
    const parent = this.#bar.offsetParent ?? document.documentElement;
    const origin = parent === document.body ? { top: -scrollY, left: -scrollX } : parent.getBoundingClientRect();
    const top = box.top - origin.top + parent.scrollTop + 6;
    const left = box.right - origin.left + parent.scrollLeft - this.#bar.offsetWidth - 6;
    this.#bar.style.top = `${Math.max(4, top)}px`;
    this.#bar.style.left = `${Math.max(4, left)}px`;
  }

  destroy(): void {
    this.#pressing.stop();
    pressing.delete(this.#view);
    this.#view.dom.removeEventListener("focus", this.#follow);
    this.#view.dom.removeEventListener("blur", this.#follow);
    window.removeEventListener("scroll", this.#follow, true);
    window.removeEventListener("resize", this.#follow);
    this.#bar.remove();
  }
}

const ROWS = new PluginKey<DecorationSet>("ghwPictureRows");
/** The most pictures side by side; a run of more starts another row. */
const ROW = 3;

/**
 * Pictures on neighbouring lines, shown as rows of up to three (#201): each picture of a run is
 * marked with its row's size, for the styles to put them side by side. Only how they're shown: each
 * is still a block of its own, on its own line in the file, in the order it's read and moved.
 */
function pictureRows(doc: ProseNode): DecorationSet {
  const marks: Decoration[] = [];
  // The blocks in `node`, whose content starts at `start`: a chapter's scenes hold theirs.
  const visit = (node: ProseNode, start: number) => {
    let run: { at: number; size: number }[] = [];
    const end = () => {
      for (let i = 0; i < run.length; i += ROW) {
        const row = run.slice(i, i + ROW);
        if (row.length < 2) continue;
        row.forEach(({ at, size }, j) => marks.push(Decoration.node(at, at + size, { class: j === 0 ? "ghw-picture-row ghw-picture-row-first" : "ghw-picture-row", style: `--ghw-row: ${row.length}` })));
      }
      run = [];
    };
    node.forEach((child, offset) => {
      if (child.type.name === "picture") return void run.push({ at: start + offset, size: child.nodeSize });
      end();
      if (!child.isTextblock && !child.isAtom) visit(child, start + offset + 1);
    });
    end();
  };
  visit(doc, 0);
  return DecorationSet.create(doc, marks);
}

function imageFiles(data: DataTransfer | null): File[] {
  return [...(data?.files ?? [])].filter((f) => f.type.startsWith("image/"));
}

/**
 * Put a picture in at `at` (after the block holding it, or in place of an empty paragraph), with an
 * empty paragraph after it to write on in, the caret there.
 */
export function insertPicture(editor: Editor, picture: PictureAttrs, at = editor.state.selection.from): boolean {
  const { schema } = editor.state;
  const node = schema.nodes.picture!.create({ url: picture.url, alt: picture.alt, caption: picture.caption || null });
  const { tr, at: start } = insertBlock(editor.state, node, Math.min(at, editor.state.doc.content.size));
  const after = start + node.nodeSize;
  const next = tr.doc.resolve(after).nodeAfter;
  if (!next?.isTextblock) tr.insert(after, schema.nodes.paragraph!.create());
  tr.setSelection(TextSelection.create(tr.doc, after + 1));
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
  return true;
}

/** The picture at `at`, or undefined if there isn't one. */
/*
 * A picture asked for from elsewhere (#375: the viewer's Go to where it's used): the first editor that
 * has it, once its text is in, selects it and scrolls it into view. A request lapses after a few
 * seconds, so a picture never found doesn't select itself later.
 */
let wanted: { path: string; until: number } | undefined;
const watching = new Set<() => void>();

/** The picture at `path` (images/…) selected and shown by whichever editor has it, now or within a few seconds. */
export function showPicture(path: string): void {
  wanted = { path, until: Date.now() + 5000 };
  for (const check of watching) check();
}

/** "images/plans.jpg" for "/images/plans.jpg?v=1" and "images/plans.jpg". */
const pathOf = (url: string) => decodeURI(url.split(/[?#]/)[0]!.replace(/^\//, ""));

function watchForPicture(view: EditorView) {
  const check = () => {
    if (!wanted || view.isDestroyed) return;
    if (Date.now() > wanted.until) return void (wanted = undefined);
    const path = wanted.path;
    let at: number | undefined;
    view.state.doc.descendants((node, pos) => {
      if (at === undefined && node.type.name === "picture" && pathOf(String(node.attrs.url)) === path) at = pos;
      return at === undefined;
    });
    if (at === undefined) return;
    wanted = undefined;
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, at)).scrollIntoView());
    view.focus();
    (view.nodeDOM(at) as HTMLElement | null)?.scrollIntoView?.({ block: "center" });
  };
  watching.add(check);
  // Once the editor is in the page, and whenever its text changes (loaded after it was made).
  requestAnimationFrame(check);
  return { update: check, destroy: () => void watching.delete(check) };
}

export function pictureAt(editor: Editor, at: number): PictureAttrs | undefined {
  const node = at >= 0 && at < editor.state.doc.content.size ? editor.state.doc.nodeAt(at) : null;
  return node?.type.name === "picture" ? { url: node.attrs.url, alt: node.attrs.alt, caption: node.attrs.caption } : undefined;
}

/** Change the description and caption of the picture at `at` (and, given `url`, the picture it shows), leaving it selected. */
export function setPicture(editor: Editor, at: number, { url, alt, caption }: { url?: string; alt: string; caption?: string | null }): boolean {
  const node = editor.state.doc.nodeAt(at);
  if (node?.type.name !== "picture") return false;
  const tr = editor.state.tr.setNodeMarkup(at, undefined, { ...node.attrs, ...(url ? { url } : {}), alt, caption: caption || null });
  tr.setSelection(NodeSelection.create(tr.doc, at));
  editor.view.dispatch(tr);
  editor.view.focus();
  return true;
}

/** Select the picture at `at` and give the text the focus: back from its menu or the viewer (#371). False if there's no picture there. */
export function selectPicture(editor: Editor, at: number): boolean {
  if (!pictureAt(editor, at)) return false;
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, at)));
  editor.view.focus();
  return true;
}

/** Take the picture at `at` out of the text, a caret in the text before it (or after, at the start). */
export function removePicture(editor: Editor, at: number): boolean {
  const tr = removePictureTr(editor.state, at);
  if (!tr) return false;
  editor.view.dispatch(tr);
  editor.view.focus();
  return true;
}

/** Move the picture at `at` past the block before it (`by` -1) or after it (1), still selected; false at the start or end. */
export function movePicture(editor: Editor, at: number, by: -1 | 1): boolean {
  const tr = movePictureTr(editor.state, at, by);
  if (!tr) return false;
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
  return true;
}

function removePictureTr(state: EditorState, at: number): Transaction | undefined {
  const node = state.doc.nodeAt(at);
  if (node?.type.name !== "picture") return undefined;
  const tr = state.tr.delete(at, at + node.nodeSize);
  // A caret in the text before, or else after: not the next picture, selected.
  const $at = tr.doc.resolve(Math.min(at, tr.doc.content.size));
  return tr.setSelection(Selection.findFrom($at, -1, true) ?? Selection.findFrom($at, 1, true) ?? TextSelection.near($at));
}

function movePictureTr(state: EditorState, at: number, by: -1 | 1): Transaction | undefined {
  const node = state.doc.nodeAt(at);
  if (node?.type.name !== "picture") return undefined;
  const $at = state.doc.resolve(at);
  const parent = $at.parent;
  // Past the next block with something in it: an empty paragraph (the line left to write on after a
  // picture) isn't in the file, and moving past it alone would change nothing there.
  let i = $at.index() + by;
  while (i >= 0 && i < parent.childCount && isEmptyLine(parent.child(i))) i += by;
  if (i < 0 || i >= parent.childCount) return undefined;
  const start = $at.start();
  let edge = start;
  for (let k = 0; k < (by < 0 ? i : i + 1); k++) edge += parent.child(k).nodeSize;
  const tr = state.tr.delete(at, at + node.nodeSize);
  const to = by < 0 ? edge : edge - node.nodeSize;
  tr.insert(to, node);
  return tr.setSelection(NodeSelection.create(tr.doc, to));
}

function isEmptyLine(node: ProseNode): boolean {
  return node.type.name === "paragraph" && node.childCount === 0;
}
