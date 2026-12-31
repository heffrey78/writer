import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Book } from "@writer/core";
import { durationMs, entryWords, eventTypes } from "@writer/module-story-time/core";
import { useId, useState, type FormEvent } from "react";
import { api, keys } from "@writer/web/api.ts";
import { ErrorAlert } from "@writer/web/ui/alert.tsx";
import { Button } from "@writer/web/ui/button.tsx";
import { Modal } from "@writer/web/ui/dialog.tsx";
import type { FocusMark } from "@writer/web/ui/focus.ts";
import { Field } from "@writer/web/ui/field.tsx";
import { isDay, type Day } from "../core/index.ts";

/** How long an event may be said to last: each unit as an ISO 8601 duration has it. */
const UNITS = {
  minutes: (n: number) => `PT${n}M`,
  hours: (n: number) => `PT${n}H`,
  days: (n: number) => `P${n}D`,
  weeks: (n: number) => `P${n}W`,
};
type Unit = keyof typeof UNITS;

const input = "h-9 rounded-md border border-rule bg-raised px-2 text-sm text-ink max-md:h-11";

/** An event added from the calendar (#535): its name and day, and if the writer likes its time and how long it lasts. An entry like any other, made as the index makes one. */
export function AddEvent({ novelId, novel, day: on, returnTo, onAdded, onClose }: { novelId: string; novel: Book; day: Day; /** Where the focus goes back to: what was pressed. */ returnTo: FocusMark | undefined; onAdded: (event: { id: string; name: string; day: Day }) => void; onClose: () => void }) {
  const queryClient = useQueryClient();
  const types = eventTypes(novel);
  const [type, setType] = useState(types[0]!);
  const [name, setName] = useState("");
  const [day, setDay] = useState(on);
  const [time, setTime] = useState("");
  const [long, setLong] = useState("");
  const [unit, setUnit] = useState<Unit>("days");
  const id = useId();
  const w = entryWords(novel, type);
  const n = long.trim();
  const duration = /^[1-9]\d{0,3}$/.test(n) ? UNITS[unit](Number(n)) : undefined;
  const wrong = n !== "" && !durationMs(duration);
  const add = useMutation({
    mutationFn: () => api.bible.createEntity(novelId, type, { name: name.trim(), when: { at: time ? `${day}T${time.slice(0, 5)}` : day }, ...(duration ? { duration } : {}) }),
    onSuccess: async (made) => {
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      onAdded({ id: made.id, name: name.trim(), day });
    },
  });
  const ready = !!name.trim() && isDay(day) && !wrong && !add.isPending;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) add.mutate();
  };
  return (
    <Modal title={`Add ${w.a}`} onClose={onClose} {...(returnTo ? { returnTo } : {})}>
      <form onSubmit={submit} className="grid gap-3">
        <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} required data-autofocus />
        {types.length > 1 && (
          <label className="grid gap-1.5 text-sm font-medium">
            Type
            <select value={type} onChange={(e) => setType(e.target.value)} className={`${input} font-normal`}>
              {types.map((t) => (
                <option key={t} value={t}>
                  {entryWords(novel, t).One}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Day" type="date" value={day} onChange={(e) => setDay(e.target.value)} required />
          <Field label="Time (optional)" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={`${id}-long`} className="text-sm font-medium">
            How long (optional)
          </label>
          <div className="flex gap-2">
            <input id={`${id}-long`} inputMode="numeric" value={long} onChange={(e) => setLong(e.target.value)} aria-invalid={wrong} aria-describedby={wrong ? `${id}-wrong` : undefined} className={`${input} w-20`} />
            <select aria-label="Minutes, hours, days or weeks" value={unit} onChange={(e) => setUnit(e.target.value as Unit)} className={input}>
              {Object.keys(UNITS).map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          </div>
          {wrong && (
            <p id={`${id}-wrong`} role="alert" className="text-xs text-danger">
              A whole number, like 2.
            </p>
          )}
        </div>
        {add.isError && <ErrorAlert title="Couldn't add it">{add.error.message}</ErrorAlert>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} className="max-md:h-11">
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!ready} className="max-md:h-11">
            Add {w.one}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
