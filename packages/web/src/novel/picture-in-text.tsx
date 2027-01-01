import { imageUrl } from "@writer/client";
import { slugify } from "@writer/core";
import type { PictureAttrs } from "@writer/editor";
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent } from "react";
import { api } from "../api.ts";
import { megabytes, refusal, savedSize } from "../bible/pictures.ts";
import { decodeImage, renderCrop, type Rendered } from "../bible/resize.ts";
import { ErrorAlert } from "../ui/alert.tsx";
import { Button } from "../ui/button.tsx";
import { Modal } from "../ui/dialog.tsx";
import { Field } from "../ui/field.tsx";
import { sizeOf } from "../pictures/book-pictures.tsx";
import { FromBookDialog } from "../pictures/from-book.tsx";
import type { GalleryPicture } from "../pictures/gallery.ts";
import { useWords } from "./kind.ts";

/**
 * What the dialog is for: a new picture to put in at `at` (from a file dropped or pasted, one to
 * choose, or `book`, the book's own to choose from at once), or the picture at `at` to change: its description and caption, or (`change`, #200) the
 * picture itself, for another chosen in its place.
 */
export type PictureRequest = { kind: "add"; at: number; file?: File; book?: boolean } | { kind: "edit"; at: number; picture: PictureAttrs; change?: boolean };

/**
 * A picture between paragraphs (heffrey78/gh-writer#203): the image (chosen, dropped or pasted), its description for
 * screen readers (required) and an optional caption, and what it's saved as. Resized here, in the
 * browser, and saved under images/ before it's put in the text. One the book has already (#557) is
 * shown from its own file, its description there to keep or change. Changing one changes its
 * description and caption, and the picture too if another is chosen.
 */
export function PictureInTextDialog({
  novelId,
  request,
  pictureUrl,
  onDone,
  onClose,
  words,
}: {
  novelId: string;
  request: PictureRequest;
  pictureUrl: (path: string) => string | undefined;
  /** The picture to put in, or the changed one, with the size it's saved at when it's another. */
  onDone: (picture: PictureAttrs, saved?: { width: number; height: number }) => void;
  onClose: () => void;
  /** For a picture put somewhere other than the text (a mood board's, #208): the dialog's title, its button, and no caption. */
  words?: { title: string; action: string };
}) {
  const editing = request.kind === "edit" ? request.picture : undefined;
  const w = useWords();
  const [file, setFile] = useState<File | undefined>(request.kind === "add" ? request.file : undefined);
  const change = request.kind === "edit" && !!request.change;
  const [image, setImage] = useState<{ bitmap: ImageBitmap; url: string }>();
  const [rendered, setRendered] = useState<Rendered>();
  const [alt, setAlt] = useState(editing?.alt ?? "");
  const [caption, setCaption] = useState(editing?.caption ?? "");
  const [problem, setProblem] = useState<string>();
  const [saving, setSaving] = useState(false);
  const chooser = useRef<HTMLInputElement>(null);
  // One of the book's own, in place of a file.
  const [own, setOwn] = useState<GalleryPicture>();
  const fromStart = request.kind === "add" && !!request.book;
  const [browsing, setBrowsing] = useState(fromStart);
  const description = useRef<HTMLInputElement>(null);
  const chooseOwn = (picture: GalleryPicture) => {
    // Its description, over none or the last one's chosen: never over the writer's own words.
    if (!alt.trim() || alt === (own?.alt ?? editing?.alt)) setAlt(picture.alt);
    setOwn(picture);
    setFile(undefined);
    setImage(undefined);
    setRendered(undefined);
    setProblem(undefined);
    setBrowsing(false);
    // Once its dialog has closed, which gives the focus back to the button.
    setTimeout(() => description.current?.focus(), 50);
  };

  // Read the image chosen, and make what will be saved.
  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    let made: { bitmap: ImageBitmap; url: string } | undefined;
    setProblem(undefined);
    setImage(undefined);
    setRendered(undefined);
    const refused = refusal(file, w.book.one);
    if (refused) return setProblem(refused);
    decodeImage(file).then(
      async (bitmap) => {
        made = { bitmap, url: URL.createObjectURL(file) };
        if (cancelled) return release(made);
        setImage(made);
        const size = savedSize(bitmap);
        const result = await renderCrop(bitmap, { x: 0, y: 0, width: bitmap.width, height: bitmap.height }, size.width, size.height, { keepTransparency: file.type !== "image/jpeg" });
        if (!cancelled) setRendered(result);
      },
      (e: unknown) => !cancelled && setProblem(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      cancelled = true;
      if (made) release(made);
    };
  }, [file]);

  const take = (f: File | null | undefined) => {
    if (!f) return;
    setOwn(undefined);
    setFile(f);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const description = alt.trim();
    if (!description) return;
    if (own) {
      setSaving(true);
      const { width, height } = await sizeOf(imageUrl(novelId, own.path, own.version));
      onDone({ url: `/${own.path}`, alt: description, caption: caption.trim() || null }, width && height ? { width, height } : undefined);
      return;
    }
    if (editing && !file) {
      onDone({ url: editing.url, alt: description, caption: caption.trim() || null });
      return;
    }
    if (!rendered) return;
    setSaving(true);
    setProblem(undefined);
    try {
      const { path } = await api.addPicture(novelId, rendered.blob, description);
      onDone({ url: `/${path}`, alt: description, caption: caption.trim() || null }, image ? savedSize(image.bitmap) : undefined);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  };

  const size = image && savedSize(image.bitmap);
  const shown = own ? imageUrl(novelId, own.path, own.version) : editing && !file ? pictureUrl(editing.url.replace(/^\//, "")) : image?.url;
  const first = browsing && fromStart && !own && !file;
  const asked = (
    <Modal title={words?.title ?? (editing ? "Change the picture" : "Insert a picture")} onClose={onClose} className="w-[min(40rem,calc(100vw-2rem))]">
      <form
        onSubmit={(e) => void submit(e)}
        className="grid gap-4 text-sm"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e: DragEvent) => {
          e.preventDefault();
          take(e.dataTransfer.files[0]);
        }}
        onPaste={(e: ClipboardEvent) => {
          const pasted = [...e.clipboardData.files].find((f) => f.type.startsWith("image/"));
          if (pasted) {
            e.preventDefault();
            take(pasted);
          }
        }}
      >
        <div className="grid gap-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
          <div className="grid h-48 place-items-center overflow-hidden rounded-md border border-rule bg-panel">
            {shown ? (
              // The description being written is the preview's too.
              <img src={shown} alt={alt.trim() || "The picture"} className="max-h-48 max-w-full object-contain" />
            ) : (
              <p className="px-3 text-center text-muted">{file && !problem ? "Reading…" : "No picture chosen"}</p>
            )}
          </div>
          <div className="grid content-start gap-3">
            {(own || (editing && !file)) && (
              <p className="break-words">
                <code className="rounded bg-panel px-1.5 py-0.5 text-[13px]">{own?.path ?? editing!.url.replace(/^\//, "")}</code>
              </p>
            )}
            {file && (
              <p className="break-words">
                {file.name || "Pasted image"}
                {image && (
                  <span className="text-muted">
                    {" "}
                    · {image.bitmap.width} × {image.bitmap.height} px · {megabytes(file.size)}
                  </span>
                )}
              </p>
            )}
            <p className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={() => chooser.current?.click()} data-autofocus={(editing ? change : !file && !own) || undefined}>
                {file || own || editing ? "Choose another…" : "Choose a picture…"}
              </Button>
              <Button size="sm" onClick={() => setBrowsing(true)}>
                From the {w.book.one}'s pictures…
              </Button>
              <span className="text-muted">or drop or paste one here</span>
            </p>
            <input ref={chooser} type="file" accept="image/*" hidden aria-label="Picture file" onChange={(e) => take(e.target.files?.[0])} />
            {size && (
              <p className="text-muted">
                Saved as <code className="rounded bg-panel px-1.5 py-0.5 text-[13px] text-ink">{`images/${alt.trim() ? slugify(alt) : "picture"}.${rendered?.png ? "png" : "jpg"}`}</code>
                {", "}
                {size.width === image.bitmap.width ? "at" : "resized to"} {size.width} × {size.height} px{rendered ? `, about ${megabytes(rendered.blob.size)}` : ""}.
              </p>
            )}
          </div>
        </div>
        <Field
          ref={description}
          label="Description"
          value={alt}
          onChange={(e) => setAlt(e.target.value)}
          required
          data-autofocus={(editing ? !change : !!file || !!own) || undefined}
          hint="What the picture shows, read aloud by screen readers in place of it, and shown if it can't be."
        />
        {!words && <Field label="Caption (optional)" value={caption} onChange={(e) => setCaption(e.target.value)} hint="Shown under the picture, in the text and in the compiled book." />}
        {problem && <ErrorAlert title={editing ? "Couldn't change the picture" : "Couldn't add the picture"}>{problem}</ErrorAlert>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!alt.trim() || saving || (!!file && !rendered) || (!editing && !file && !own)}>
            {saving ? "Saving…" : editing ? "Save" : (words?.action ?? "Insert")}
          </Button>
        </div>
      </form>
    </Modal>
  );
  return (
    <>
      {/* Asked for the book's own at once: they come alone, and with none chosen there's nothing to go back to. */}
      {!first && asked}
      {browsing && <FromBookDialog novelId={novelId} onChoose={chooseOwn} onClose={first ? onClose : () => setBrowsing(false)} />}
    </>
  );
}

function release(made: { bitmap: ImageBitmap; url: string }) {
  made.bitmap.close();
  URL.revokeObjectURL(made.url);
}
