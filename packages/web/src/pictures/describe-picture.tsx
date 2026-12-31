import { imageUrl } from "@writer/client";
import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api, keys } from "../api.ts";
import { ErrorAlert } from "../ui/alert.tsx";
import { Button } from "../ui/button.tsx";
import { Modal } from "../ui/dialog.tsx";
import { Field } from "../ui/field.tsx";
import { pictureTile, useBookPictures, type Asking } from "./book-pictures-store.ts";

/** Describe… on the Pictures page (#530): what a picture shows, while no text or board describes it (D36). */
export function DescribePictureDialog({ novelId, asking }: { novelId: string; asking: Asking }) {
  const { path, alt } = asking.picture;
  const queryClient = useQueryClient();
  const [description, setDescription] = useState(alt);
  const [problem, setProblem] = useState<string>();
  const [saving, setSaving] = useState(false);
  const close = () => useBookPictures.setState({ describing: undefined });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setProblem(undefined);
    try {
      await api.pictures.describe(novelId, path, description.trim());
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      close();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  };
  return (
    <Modal title="Describe the picture" onClose={close} focusAfter={() => pictureTile([path])}>
      <form onSubmit={(e) => void submit(e)} className="grid gap-4 text-sm">
        <img src={imageUrl(novelId, path)} alt="" className="max-h-48 max-w-full justify-self-center rounded-md object-contain" />
        <Field label="Description" value={description} data-autofocus className="max-md:[&_input]:h-11 max-md:[&_input]:text-base" onChange={(e) => setDescription(e.target.value)} hint="What the picture shows, read aloud by screen readers in place of it." />
        {problem && <ErrorAlert title="Couldn't save the description">{problem}</ErrorAlert>}
        <div className="flex justify-end gap-2">
          <Button className="max-md:h-11" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" className="max-md:h-11" disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
