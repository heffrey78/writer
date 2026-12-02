import type { DictationFile, DictationListed } from "@writer/client";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { api } from "../api.ts";

/*
 * Dictations not yet placed (#254, D25): begun from the shelf before the writer chooses where the
 * words go, each kept on this device as a file of its own, `dictations/<id>.md` in the config folder.
 * Here: the list the shelf shows, a new one's ID, and the saver that writes one as its words come.
 */

export const dictationKeys = { all: ["dictations"] as const, one: (id: string) => ["dictations", id] as const };

/**
 * After one is placed or discarded: the list again, and not the one the page still shows, whose file
 * has just gone. Refetched, it fails, and the page flashes "Couldn't open the dictation" (#287).
 */
export const forgetDictation = (queryClient: QueryClient) => queryClient.invalidateQueries({ queryKey: dictationKeys.all, exact: true });

/** What's waiting to be placed on this device, newest first. */
export const useDictations = () => useQuery({ queryKey: dictationKeys.all, queryFn: () => api.dictations.list() });

/** A new dictation's ID: its time, then a little chance, so two begun in one millisecond differ. */
export const newDictationId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Whether the words on screen are on disk: what the page says beside the words. */
export type KeptState = "kept" | "keeping" | "failed";

export const useKept = create<{ state: KeptState; error?: string }>(() => ({ state: "kept" }));

/**
 * Writes one dictation's text as it changes: one write at a time, always the latest text, over the
 * hash the last write left. The page in front is its only writer (D25), so a write refused over a
 * change, Android's app having kept phrases while the page slept, is read again and the page's text
 * written over it only where the page already has those words (`merge`).
 */
export class DictationSaver {
  readonly id: string;
  private base: string | null;
  private text: string;
  private written: string;
  private running: Promise<void> | undefined;
  /** What's to be kept where the file changed underneath: the page's text by default. */
  private readonly merge: (ours: string, theirs: string) => string;

  constructor(id: string, file: DictationFile | null, merge: (ours: string, theirs: string) => string = (ours) => ours) {
    this.id = id;
    this.merge = merge;
    this.base = file?.hash ?? null;
    this.text = this.written = file?.text ?? "";
  }

  /** The text as last written. */
  get kept(): string {
    return this.written;
  }

  /** Handed over to Android's app (#262): its file is the app's to write until `resume`. */
  private held = false;

  /** Stop writing: what's asked for meanwhile waits. */
  async hold(): Promise<void> {
    this.held = true;
    await this.settled();
  }

  /** Write again, over the file as it's been read now. */
  resume(file: DictationFile | null): void {
    this.held = false;
    this.base = file?.hash ?? null;
    this.written = file?.text ?? "";
  }

  /** Keep `text`: written at once, or once the write under way is done. */
  save(text: string): Promise<void> {
    this.text = text;
    if (this.held) return Promise.resolve();
    if (text === this.written && this.base !== null) return this.running ?? Promise.resolve();
    useKept.setState({ state: "keeping", error: undefined });
    this.running ??= this.run();
    return this.running;
  }

  private async run(): Promise<void> {
    try {
      for (let tries = 0; this.text !== this.written || this.base === null; ) {
        const text = this.text;
        const result = await api.dictations.write(this.id, text, this.base);
        if (result.ok) {
          this.base = result.hash;
          this.written = text;
          continue;
        }
        if (++tries > 5) throw new Error("The dictation kept changing as it was saved.");
        this.base = result.current?.hash ?? null;
        if (result.current) this.text = this.merge(this.text, result.current.text);
      }
      useKept.setState({ state: "kept" });
    } catch (e) {
      useKept.setState({ state: "failed", error: e instanceof Error ? e.message : String(e) });
    } finally {
      this.running = undefined;
    }
  }

  /** Every change written (or the last write failed). */
  async settled(): Promise<void> {
    while (this.running) await this.running;
  }
}

/** When a dictation was begun, as the shelf says it: "Today, 7:42", "Yesterday, 22:10", or its date. */
export function dictatedWhen(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  return at.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", ...(at.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
}

export type { DictationListed };
