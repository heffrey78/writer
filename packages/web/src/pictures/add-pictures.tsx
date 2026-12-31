import { vocabulary, type Book } from "@writer/core";
import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { api, keys } from "../api.ts";
import { refusal, savedSize } from "../bible/pictures.ts";
import { decodeImage, renderCrop } from "../bible/resize.ts";
import { useNotice } from "../novel/notice.tsx";
import { ErrorAlert } from "../ui/alert.tsx";
import { Button } from "../ui/button.tsx";
import { Modal } from "../ui/dialog.tsx";
import { Field } from "../ui/field.tsx";
import { pictureTile, useBookPictures } from "./book-pictures-store.ts";

/*
 * Pictures added to the book with nothing showing them yet (#530): chosen (from the phone's photos
 * too), dropped or pasted, several at once, each with a description or none. Resized here, one at a
 * time, since a phone's photos are large; each is saved with its description as one change.
 */

interface Adding {
  key: number;
  name: string;
  description: string;
  /** What will be saved, once it's been read and resized, and where it's shown from. */
  ready?: { blob: Blob; url: string };
}

let added = 0;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The images among what was dropped or pasted. */
export const imagesIn = (files: Iterable<File>): File[] => [...files].filter((f) => f.type.startsWith("image/"));

export function AddPicturesDialog({ novelId, novel, files }: { novelId: string; novel: Book; files: File[] }) {
  const w = vocabulary(novel.kind);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const show = useNotice((s) => s.show);
  const [items, setItems] = useState<Adding[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const chooser = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  const hint = useId();
  const reading = useRef<Promise<void>>(Promise.resolve());
  const urls = useRef(new Set<string>());
  const gone = useRef(false);
  const close = () => useBookPictures.setState({ adding: undefined });

  const take = (chosen: Iterable<File>) => {
    const refused: string[] = [];
    const ok: { item: Adding; file: File }[] = [];
    for (const file of chosen) {
      const why = refusal(file, w.book.one);
      if (why) refused.push(why);
      else ok.push({ item: { key: ++added, name: file.name || "Pasted image", description: "" }, file });
    }
    setProblems(refused);
    setItems((now) => [...now, ...ok.map((o) => o.item)]);
    for (const { item, file } of ok) {
      reading.current = reading.current.then(async () => {
        if (gone.current) return;
        try {
          const bitmap = await decodeImage(file);
          const size = savedSize(bitmap);
          const { blob } = await renderCrop(bitmap, { x: 0, y: 0, width: bitmap.width, height: bitmap.height }, size.width, size.height, { keepTransparency: file.type !== "image/jpeg" }).finally(() => bitmap.close());
          if (gone.current) return;
          const url = URL.createObjectURL(blob);
          urls.current.add(url);
          setItems((now) => now.map((i) => (i.key === item.key ? { ...i, ready: { blob, url } } : i)));
        } catch (e) {
          setItems((now) => now.filter((i) => i.key !== item.key));
          setProblems((now) => [...now, `${item.name}: ${message(e)}`]);
        }
      });
    }
  };

  useEffect(() => {
    gone.current = false;
    take(files);
    const made = urls.current;
    return () => {
      gone.current = true;
      setItems([]);
      for (const url of made) URL.revokeObjectURL(url);
      made.clear();
    };
    // The files it was opened with, once.
  }, []);

  const ready = items.length > 0 && items.every((i) => i.ready);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    setProblems([]);
    const paths: string[] = [];
    let left = items;
    try {
      for (const item of items) {
        const { path } = await api.pictures.add(novelId, item.ready!.blob, { description: item.description.trim(), name: item.name });
        paths.push(path);
        // One that's saved is done with, whatever comes of the next.
        left = left.filter((i) => i.key !== item.key);
        setItems(left);
      }
    } catch (err) {
      setProblems([message(err)]);
    }
    if (paths.length) await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
    setSaving(false);
    if (left.length) return;
    close();
    const page = `/novels/${novelId}/pictures`;
    const there = location.pathname.endsWith("/pictures");
    show({
      message: paths.length === 1 ? `Added the picture to the ${w.book.one}.` : `Added ${paths.length} pictures to the ${w.book.one}.`,
      ...(there ? {} : { action: { label: "See Pictures", run: () => void navigate(page) } }),
    });
  };

  const remove = (key: number) => {
    setItems((now) => now.filter((i) => i.key !== key));
    choose.current?.focus();
  };

  return (
    <Modal title="Add pictures" onClose={() => !saving && close()} focusAfter={() => pictureTile([])} className="w-[min(40rem,calc(100vw-2rem))]">
      <form
        onSubmit={(e) => void submit(e)}
        className="grid gap-4 text-sm"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e: DragEvent) => {
          e.preventDefault();
          take(e.dataTransfer.files);
        }}
        onPaste={(e: ClipboardEvent) => {
          const pasted = imagesIn(e.clipboardData.files);
          if (!pasted.length) return;
          e.preventDefault();
          take(pasted);
        }}
      >
        <p id={hint} className="text-muted">
          A description says what the picture shows, for those who can't see it, and is how you find it again. It goes with the picture when you add it to a note or a {w.piece.one}.
        </p>
        {items.length > 0 && (
          <ul aria-label="Pictures to add" className="grid gap-3">
            {items.map((item, i) => (
              <li key={item.key} className="grid grid-cols-[5rem_minmax(0,1fr)_auto] items-center gap-3">
                <span className="grid size-20 place-items-center overflow-hidden rounded-md border border-rule bg-panel text-xs text-muted">
                  {item.ready ? <img src={item.ready.url} alt="" className="size-full object-cover" /> : "Reading…"}
                </span>
                <Field
                  label={items.length > 1 ? `Description of picture ${i + 1}` : "Description"}
                  value={item.description}
                  disabled={saving}
                  aria-describedby={hint}
                  data-autofocus={i === 0 || undefined}
                  className="max-md:[&_input]:h-11 max-md:[&_input]:text-base"
                  hint={<span className="block truncate">{item.name}</span>}
                  onChange={(e) => setItems((now) => now.map((x) => (x.key === item.key ? { ...x, description: e.target.value } : x)))}
                />
                <Button variant="ghost" size="sm" disabled={saving} aria-label={`Leave out ${item.description.trim() || item.name}`} title="Leave out" className="max-md:size-11" onClick={() => remove(item.key)}>
                  <X className="size-4" aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <p className="flex flex-wrap items-center gap-2">
          <Button ref={choose} disabled={saving} className="max-md:h-11" data-autofocus={!items.length || undefined} onClick={() => chooser.current?.click()}>
            {items.length ? "Choose more…" : "Choose pictures…"}
          </Button>
          <span className="text-muted">or drop or paste them here</span>
        </p>
        <PictureChooser ref={chooser} onChosen={take} />
        {problems.length > 0 && (
          <ErrorAlert title={problems.length === 1 ? "Couldn't add a picture" : "Couldn't add some pictures"}>
            {problems.map((p, i) => (
              <span key={i} className="block">
                {p}
              </span>
            ))}
          </ErrorAlert>
        )}
        <div className="flex justify-end gap-2">
          <Button className="max-md:h-11" disabled={saving} onClick={close}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" className="max-md:h-11" disabled={!ready || saving}>
            {saving ? "Adding…" : items.length > 1 ? `Add ${items.length} pictures` : "Add"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** The system's file chooser for pictures, several at once: on a phone, its photos. */
export function PictureChooser({ ref, onChosen }: { ref: React.Ref<HTMLInputElement>; onChosen: (files: File[]) => void }) {
  return (
    <input
      ref={ref}
      type="file"
      accept="image/*"
      multiple
      hidden
      aria-label="Picture files"
      onChange={(e) => {
        const files = [...(e.target.files ?? [])];
        // The same file can be chosen again.
        e.target.value = "";
        if (files.length) onChosen(files);
      }}
    />
  );
}
