import type { EntityFields } from "@writer/client";
import type { Book, Entity, StoryTime, YamlEdit } from "@writer/core";
import { useRef, useState } from "react";
import { useNotice } from "../novel/notice.tsx";
import { StoryTimeFields, whenOf } from "../novel/scene-details.tsx";
import { AddButton, EditorButtons, EditorFrame, Lead, PencilButton, type InPlace } from "./profile.tsx";
import { typeOf } from "./types.ts";

/*
 * When an event happened, on its page (D31, #471): an entry whose type says its entries are events has a
 * time of its own, read under its name and edited with the same editor as a scene's.
 */

/** The part of the profile the time is, for its pencil and its command. */
export const WHEN = "when";

/** Whether an entry is an event: its type says so. */
export const isEvent = (book: Book, entity: Entity) => typeOf(book, entity)?.is === "happening";

type Time = { when?: StoryTime | undefined; duration?: string | undefined };

/** An event's time with the shared editor's edits made to it: they name `when`, `duration`, or a key in `when`. */
function edited(time: Time, edits: readonly YamlEdit[]): Time {
  let next = { ...time };
  for (const e of edits) {
    const [key, inner] = e.path;
    const value = "value" in e ? e.value : undefined;
    if (key === "duration") next = { ...next, duration: value as string | undefined };
    else if (inner === undefined) next = { ...next, when: value as StoryTime | undefined };
    else {
      const { [String(inner)]: _, ...rest } = (next.when ?? {}) as Record<string, unknown>;
      next = { ...next, when: (value === undefined ? rest : { ...rest, [String(inner)]: value }) as unknown as StoryTime };
    }
  }
  return next;
}

export function EventTime({ novel, entity, place, change, compact }: { novel: Book; entity: Entity; place: InPlace; change: (changes: EntityFields) => Promise<unknown>; compact?: boolean }) {
  const show = useNotice((n) => n.show);
  // As last changed here, until the book is read again: a day and then its time, one straight after the
  // other, are both kept.
  const [draft, setDraft] = useState<Time>();
  const latest = useRef<Time>(undefined);
  const unsaved = useRef(0);
  const time: Time = draft ?? { when: entity.when, duration: entity.duration };
  const edit = (edits: YamlEdit[]) => {
    const next = edited(latest.current ?? { when: entity.when, duration: entity.duration }, edits);
    latest.current = next;
    setDraft(next);
    unsaved.current++;
    void change({ ...(edits.some((e) => e.path[0] === "when") ? { when: next.when ?? null } : {}), ...(edits.some((e) => e.path[0] === "duration") ? { duration: next.duration ?? null } : {}) })
      .catch((e: unknown) => show({ message: `Couldn't change when it happened: ${e instanceof Error ? e.message : String(e)}` }))
      .finally(() => {
        // Saved, and the book read again (or not saved): what the file says is what's shown.
        if (--unsaved.current) return;
        latest.current = undefined;
        setDraft(undefined);
      });
  };
  if (place.editing === WHEN)
    return (
      <EditorFrame place={place}>
        <StoryTimeFields when={time.when} duration={time.duration ?? ""} edit={edit} novel={novel} />
        <EditorButtons onCancel={() => place.done()} hint="Each change is saved as it's made · Esc returns" />
      </EditorFrame>
    );
  const read = whenOf({ when: time.when, duration: time.duration });
  if (!read.when && !read.duration)
    return (
      <AddButton place={place} part={WHEN}>
        Add when it happened
      </AddButton>
    );
  return (
    <div className="group flex items-start gap-1">
      <div className="flex-1">
        <Lead size={compact ? "tab" : "page"}>
          {read.when || "Some time"}
          {read.duration && <span className="text-muted"> · {read.duration}</span>}
        </Lead>
      </div>
      <PencilButton place={place} part={WHEN} label="when and how long" />
    </div>
  );
}
