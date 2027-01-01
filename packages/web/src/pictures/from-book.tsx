import type { Book } from "@writer/core";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { api, keys } from "../api.ts";
import { useNarrow } from "../narrow.ts";
import { useWords } from "../novel/kind.ts";
import { Button } from "../ui/button.tsx";
import { Modal } from "../ui/dialog.tsx";
import { Field } from "../ui/field.tsx";
import { fileName } from "./actions.ts";
import { filterGallery, type GalleryPicture } from "./gallery.ts";
import { useGallery } from "./pictures-page.tsx";
import { Thumbnail } from "./thumbnail.tsx";

/**
 * Choosing a picture the book has already (#557), wherever one is added: all of them, newest first,
 * those nothing shows yet too, found by description or file name. Choosing one hands it to `onChoose`.
 */
export function FromBookDialog({ novelId, onChoose, onClose }: { novelId: string; onChoose: (picture: GalleryPicture) => void; onClose: () => void }) {
  // The book's own query, already loaded by its page: only read here, never fetched again.
  const book = useQuery({ queryKey: keys.novel(novelId), queryFn: () => api.novel<Book>(novelId), enabled: false }).data?.novel;
  const w = useWords();
  return (
    <Modal title={`Pictures in the ${w.book.one}`} onClose={onClose} className="w-[min(44rem,calc(100vw-2rem))] grid-rows-[auto_minmax(0,1fr)_auto] max-md:h-[85vh]">
      {book && <Choices novelId={novelId} book={book} onChoose={onChoose} />}
      <div className="flex justify-end">
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </Modal>
  );
}

function Choices({ novelId, book, onChoose }: { novelId: string; book: Book; onChoose: (picture: GalleryPicture) => void }) {
  const w = useWords();
  const narrow = useNarrow();
  const [q, setQ] = useState("");
  const countId = useId();
  const { used, unused, loading } = useGallery(novelId, book);
  const all = [...used, ...unused].sort((a, b) => b.modified - a.modified);
  const shown = filterGallery(all, { where: [], tag: "", q });
  return (
    <div className="grid min-h-0 grid-rows-[auto_auto_minmax(0,1fr)] gap-3 text-sm">
      <Field label="Search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="A description or a file name" aria-describedby={countId} data-autofocus={!narrow || undefined} />
      {/* On a phone the focus starts here: in the search, the keyboard would come up over the pictures. */}
      <p id={countId} role="status" tabIndex={-1} data-autofocus={narrow || undefined} className="text-muted outline-none">
        {loading ? "Finding the pictures…" : !all.length ? `No pictures in the ${w.book.one} yet.` : !shown.length ? "No picture matches." : shown.length === 1 ? "1 picture" : `${shown.length} pictures`}
      </p>
      <ul aria-label="Pictures to choose from" className="grid min-h-0 auto-rows-max grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2 overflow-y-auto p-1">
        {shown.map((p) => {
          const name = p.alt || fileName(p.path);
          return (
            <li key={p.path} className="min-w-0 [contain-intrinsic-size:auto_9rem] [content-visibility:auto]">
              <button type="button" aria-label={name} title={name} onClick={() => onChoose(p)} className="grid w-full cursor-pointer gap-1 rounded-md p-1 text-left hover:bg-accent-soft focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none focus-visible:ring-inset">
                <span className="block aspect-square overflow-hidden rounded border border-rule bg-panel">
                  <Thumbnail novelId={novelId} path={p.path} version={p.version} alt="" className="size-full" />
                </span>
                <span className="block truncate text-xs">{name}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
