import { bookPictures, ownDescriptions, vocabulary, type Book, type PictureUse } from "@writer/core";
import { showPicture } from "@writer/editor";
import { useQuery } from "@tanstack/react-query";
import { ImagePlus, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { api, keys } from "../api.ts";
import { modulePictureFiles } from "../modules.tsx";
import { useNarrow } from "../narrow.ts";
import { useBookKind } from "../novel/kind.ts";
import { Button } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { PAGE } from "../ui/page.ts";
import { fileName, usePictureActions } from "./actions.ts";
import { imagesIn, PictureChooser } from "./add-pictures.tsx";
import { addPictures, besidePicture, deletePicture, describePicture, focusPicture } from "./book-pictures-store.ts";
import { describedHere, filterGallery, type GalleryPicture, type Where } from "./gallery.ts";
import { usePictureMenuTrigger } from "./picture-menu.tsx";
import { usePictureViewer } from "./picture-viewer.tsx";
import { Thumbnail } from "./thumbnail.tsx";
import { pathOfUse } from "./uses.ts";

/*
 * The Pictures page (#374): every picture the book uses, newest first, as a grid of thumbnails named
 * by their descriptions; filtered by where they're used and by tag, searched by description, all in
 * the address. Pictures nothing uses are listed apart, and have a filter of their own. Pictures are
 * added here (#530), with nothing showing them yet, and deleted only here (#531, D36). The thumbnails
 * are this device's cache, never the book's.
 */

/** The page's choices, from its address: where (several), tag, and the words searched for. */
export function useGalleryFilters() {
  const [params, setParams] = useSearchParams();
  const where = (params.get("in") ?? "").split(",").filter(Boolean) as Where[];
  const tag = params.get("tag") ?? "";
  const q = params.get("q") ?? "";
  const set = (changes: { in?: Where[]; tag?: string; q?: string }) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        for (const [key, value] of Object.entries(changes)) {
          const v = Array.isArray(value) ? value.join(",") : value;
          if (v) next.set(key, v);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  return { where, tag, q, set };
}

/** The book's pictures, newest first, and those nothing uses, from the model and images/ as it is. */
export function useGallery(novelId: string, book: Book): { used: GalleryPicture[]; unused: GalleryPicture[]; loading: boolean } {
  const files = useQuery({ queryKey: [...keys.novel(novelId), "pictures"], queryFn: () => api.pictureFiles(novelId) });
  return useMemo(() => {
    const tagsOf = new Map(book.notes.map((n) => [n.id, n.tags]));
    const uses = new Map(bookPictures(book).map((p) => [p.path, p]));
    const own = ownDescriptions(book);
    const used: GalleryPicture[] = [];
    const unused: GalleryPicture[] = [];
    for (const f of files.data ?? []) {
      const p = uses.get(f.path);
      const picture: GalleryPicture = {
        path: f.path,
        alt: p?.alt ?? own.get(f.path) ?? "",
        caption: p?.caption,
        version: `${f.size.toString(36)}-${f.modified.toString(36)}`,
        modified: f.modified,
        uses: p?.uses ?? [],
        tags: [...new Set((p?.uses ?? []).flatMap((u) => (u.kind === "note" ? (tagsOf.get(u.id) ?? []) : [])))],
      };
      (picture.uses.length ? used : unused).push(picture);
    }
    return { used, unused, loading: files.isPending };
  }, [book, files.data, files.isPending]);
}

/** Pictures dropped anywhere on the page, or pasted with no dialog open: to add. */
function usePicturesDrop() {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const pasted = imagesIn(e.clipboardData?.files ?? []);
      if (e.defaultPrevented || !pasted.length || document.querySelector("[role=dialog], [role=alertdialog]")) return;
      e.preventDefault();
      addPictures(pasted);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);
  return {
    over,
    handlers: {
      onDragOver: (e: DragEvent) => {
        if (![...e.dataTransfer.types].includes("Files")) return;
        e.preventDefault();
        setOver(true);
      },
      // Not from one tile to the next: only out of the page.
      onDragLeave: (e: DragEvent) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false),
      onDrop: (e: DragEvent) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setOver(false);
        addPictures([...e.dataTransfer.files]);
      },
    },
  };
}

export function PicturesPage({ novelId, novel }: { novelId: string; novel: Book }) {
  const w = vocabulary(novel.kind);
  const narrow = useNarrow();
  const searchId = useId();
  const tagId = useId();
  const { where, tag, q, set } = useGalleryFilters();
  const { used, unused, loading } = useGallery(novelId, novel);
  const places: { value: Where; label: string; count?: number }[] = [
    { value: "note", label: "Notes" },
    { value: "piece", label: w.piece.Many },
    { value: "entry", label: w.entity.Many },
    ...modulePictureFiles(novel.kind).map((t) => ({ value: `file:${t.type}` as Where, label: t.label })),
    ...(unused.length || where.includes("unused") ? [{ value: "unused" as Where, label: "Not used anywhere", count: unused.length }] : []),
  ];
  const chooser = useRef<HTMLInputElement>(null);
  const { over, handlers } = usePicturesDrop();
  const tags = useMemo(() => [...new Set(used.flatMap((p) => p.tags))].sort((a, b) => a.localeCompare(b)), [used]);
  const filters = { where, tag, q };
  const shown = filterGallery(used, filters);
  const apart = filterGallery(unused, filters);
  const matching = shown.length + apart.length;
  const narrowed = where.length > 0 || tag !== "" || q.trim() !== "";
  const total = used.length + unused.length;

  return (
    <div {...handlers} className={cn(PAGE, "grid min-h-full content-start gap-4", narrow && "px-3 pt-3 pb-28", over && "outline-2 -outline-offset-4 outline-accent outline-dashed")}>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">
          Pictures <span className="text-base font-normal text-muted">{total}</span>
        </h1>
        <div className="flex h-10 min-w-56 flex-1 items-center gap-2 rounded-lg border border-rule bg-raised px-3 ghw-field max-md:h-12">
          <Search className="size-4 shrink-0 text-muted" aria-hidden />
          <label htmlFor={searchId} className="sr-only">
            Search the pictures' descriptions
          </label>
          <input id={searchId} type="search" placeholder="Search descriptions" value={q} onChange={(e) => set({ q: e.target.value })} className="h-full w-full bg-transparent text-sm text-ink placeholder:text-muted focus:outline-none max-md:text-base" />
        </div>
        <Button data-add-pictures title="Add pictures: choose them here, or drop or paste them on the page" className="h-10 max-md:h-12" onClick={() => chooser.current?.click()}>
          <ImagePlus className="size-4" aria-hidden />
          Add pictures
        </Button>
        <PictureChooser ref={chooser} onChosen={addPictures} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Where they're used" className="flex flex-wrap gap-1.5">
          {places.map((p) => {
            const on = where.includes(p.value);
            return (
              <button
                key={p.value}
                type="button"
                aria-pressed={on}
                onClick={() => set({ in: on ? where.filter((x) => x !== p.value) : [...where, p.value] })}
                className={cn("h-8 rounded-full border px-3 text-sm max-md:h-11", on ? "border-accent bg-accent-soft text-ink" : "border-rule bg-raised text-muted hover:text-ink")}
              >
                {p.label}
                {p.count !== undefined && <span className="text-muted"> {p.count}</span>}
              </button>
            );
          })}
        </div>
        {tags.length > 0 && (
          <span className="flex items-center gap-1.5 text-sm">
            <label htmlFor={tagId} className="text-muted">
              Tag
            </label>
            <select id={tagId} value={tag} onChange={(e) => set({ tag: e.target.value })} className="h-8 rounded-md border border-rule bg-raised px-2 text-ink max-md:h-11">
              <option value="">Any</option>
              {tags.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </span>
        )}
      </div>
      {narrowed && (
        <p role="status" className="text-sm text-muted">
          {matching === 1 ? "1 picture matches" : `${matching} pictures match`}
        </p>
      )}
      {loading ? (
        <p className="text-sm text-muted">Finding the pictures…</p>
      ) : (
        <>
          <Grid label="Pictures" novelId={novelId} pictures={shown} />
          {!matching && <p className="text-sm text-muted">{total ? "No picture matches." : `No pictures in the ${w.book.one} yet. Add some here, or put one in a note or a ${w.piece.one}.`}</p>}
          {apart.length > 0 && (
            <section aria-labelledby={`${searchId}-unused`} className="grid gap-2 pt-4">
              <h2 id={`${searchId}-unused`} className="text-base font-semibold">
                Not used anywhere <span className="font-normal text-muted">{apart.length}</span>
              </h2>
              <p className="text-sm text-muted">Nothing shows these yet. They stay here until you delete them: Copy to… puts one where it belongs.</p>
              <Grid label="Not used anywhere" novelId={novelId} pictures={apart} />
            </section>
          )}
        </>
      )}
    </div>
  );
}

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3 max-md:grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] max-md:gap-2";

function Grid({ label, novelId, pictures }: { label: string; novelId: string; pictures: GalleryPicture[] }): ReactNode {
  if (!pictures.length) return null;
  return (
    <ul aria-label={label} className={GRID}>
      {pictures.map((p, i) => (
        <li key={p.path} className="[contain-intrinsic-size:auto_12rem] [content-visibility:auto]">
          <Tile novelId={novelId} pictures={pictures} index={i} />
        </li>
      ))}
    </ul>
  );
}

/** Where it's used, said short: "In the note “Ideas”", "In 3 places", "Not used". */
const whereSaid = (p: GalleryPicture) => (p.uses.length === 0 ? "Not used" : p.uses.length === 1 ? `In ${p.uses[0]!.title || "one place"}` : `In ${p.uses.length} places`);

function Tile({ novelId, pictures, index }: { novelId: string; pictures: GalleryPicture[]; index: number }) {
  const p = pictures[index]!;
  const name = p.alt || fileName(p.path);
  const navigate = useNavigate();
  const common = usePictureActions(novelId);
  const kind = useBookKind();
  const goTo = p.uses[0] ? pathOfUse(novelId, kind, p.uses[0]) : undefined;
  const open = () => usePictureViewer.getState().open({ novelId, pictures, index, kind });
  const ref = { path: p.path, alt: p.alt, caption: p.caption };
  const remove = () => deletePicture({ ...ref, alt: name }, () => focusPicture([p.path]), besidePicture(pictures, index));
  const menu = usePictureMenuTrigger(() => ({
    place: "gallery",
    alt: name,
    actions: { ...common(ref), open, delete: remove, ...(describedHere(p.uses) ? { describe: () => describePicture(ref) } : {}), ...(goTo ? { "go-to": () => (navigate(goTo, { state: { fromGallery: true } }), showPicture(p.path)) } : {}) },
  }));
  return (
    <figure className="grid gap-1">
      <button
        ref={menu.ref}
        type="button"
        onClick={open}
        onContextMenu={menu.onContextMenu}
        onKeyDown={(e) => {
          if (e.key === "Delete" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
            e.preventDefault();
            remove();
          } else menu.onKeyDown(e);
        }}
        aria-keyshortcuts="Delete"
        data-picture={p.path}
        aria-label={name}
        className="block aspect-square overflow-hidden rounded-md border border-rule bg-panel [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
      >
        <Thumbnail novelId={novelId} path={p.path} version={p.version} alt="" className="size-full" />
      </button>
      <figcaption className="min-w-0 text-xs">
        <span className="block truncate text-ink">{name}</span>
        <span className="block truncate text-muted">{whereSaid(p)}</span>
      </figcaption>
    </figure>
  );
}
