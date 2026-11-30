import type { Editor } from "@tiptap/core";
import type { DictationFile } from "@writer/client";
import { getMarkdown, loadMarkdown } from "@writer/editor";
import { SceneEditor } from "@writer/editor/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Mic, Pause, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { api } from "../api.ts";
import { useCommands } from "../commands.ts";
import { Shell } from "../layout.tsx";
import { dictationNotifications, handOverDictation, takeBackDictation } from "../desktop.ts";
import { NoticeBar, useNotice } from "../novel/notice.tsx";
import { onAndroid } from "../platform.ts";
import { ErrorAlert } from "../ui/alert.tsx";
import { Button } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { Confirm } from "../ui/confirm.tsx";
import { DEVICE, handedOver, initDictation, keepListeningBehind, start, stop, useDictation } from "./dictation.ts";
import { DictationSaver, dictationKeys, newDictationId, useKept } from "./dictations.ts";

/**
 * Dictate, then choose where it goes (#254, #258). The shelf's Dictate opens this page, listening at
 * once, with no book chosen: the words go into an editor of their own, as dictation goes into a
 * scene, so a word misheard is put right by typing. Each change is written to the dictation's file on
 * this device (D25) a moment after it's made, so a crash loses at most the words still being heard.
 * Done chooses where it goes; leaving the page leaves it waiting on the shelf.
 */
export function DictatePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  // /dictate alone begins a new one: its ID in the address, so a reload goes on with it.
  useEffect(() => {
    if (!id) void navigate(`/dictate/${newDictationId()}?listen=1`, { replace: true });
  }, [id, navigate]);
  const file = useQuery({
    queryKey: dictationKeys.one(id ?? ""),
    enabled: !!id,
    // A new one has no file until its first words.
    queryFn: () => api.dictations.read(id!).catch((e: unknown) => ((e as { status?: number }).status === 404 ? null : Promise.reject(e))),
    staleTime: Infinity,
    gcTime: 0,
  });
  return (
    <Shell title="Dictation">
      {file.isError ? (
        <ErrorAlert title="Couldn't open the dictation">{file.error.message}</ErrorAlert>
      ) : id && file.data !== undefined ? (
        <Dictating key={id} id={id} file={file.data} />
      ) : (
        <p className="text-muted" role="status">
          Opening the dictation…
        </p>
      )}
      <NoticeBar />
    </Shell>
  );
}

function Dictating({ id, file }: { id: string; file: DictationFile | null }) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const saver = useMemo(() => new DictationSaver(id, file), [id, file]);
  const { available, state, editor: into } = useDictation();
  const kept = useKept();
  const [editor, setEditor] = useState<Editor>();
  const [discarding, setDiscarding] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const listening = state !== "off" && !!editor && into === editor;
  // What a screen reader is told: listening, and paused once it was.
  const [said, setSaid] = useState("");
  const began = useRef(false);
  useEffect(() => void initDictation(), []);

  // Listening at once when the shelf asked (?listen), once the editor's there and the host can hear.
  const listen = new URLSearchParams(location.search).has("listen");
  useEffect(() => {
    if (!editor || !available || began.current) return;
    began.current = true;
    editor.commands.focus("end");
    if (!listen) return;
    void navigate(`/dictate/${id}`, { replace: true });
    void start(editor);
  }, [editor, available, listen, id, navigate]);

  // On Android, listening goes on with the screen locked or the app behind (#262): the page hands
  // the dictation to the app, which keeps each phrase in its file, and takes it back on return.
  const handed = useRef<{ text: string } | undefined>(undefined);
  const doneBehind = useRef(false);
  useEffect(() => {
    if (!onAndroid || !editor) return;
    keepListeningBehind((e) => e === editor);
    const behind = async () => {
      if (handed.current || useDictation.getState().state === "off" || useDictation.getState().editor !== editor) return;
      const text = getMarkdown(editor);
      handed.current = { text };
      handedOver(true);
      await saver.hold();
      if (!(await handOverDictation(id, text, file?.created ?? new Date().toISOString()))) {
        // Not handed over: as before, what's heard is written and listening stops.
        handed.current = undefined;
        handedOver(false);
        saver.resume({ id, created: "", text: saver.kept, hash: "" });
        await stop();
      }
    };
    const front = async () => {
      const was = handed.current;
      if (!was) return;
      handed.current = undefined;
      await takeBackDictation();
      const kept = await api.dictations.read(id).catch(() => null);
      // Phrases the page heard after it handed over came before those the app kept: theirs go after.
      const now = getMarkdown(editor);
      const late = now.startsWith(was.text) ? now.slice(was.text.length).trim() : "";
      const text = !kept ? now : late && kept.text.startsWith(was.text) ? `${was.text}${was.text && !/\s$/.test(was.text) ? " " : ""}${late}${kept.text.slice(was.text.length)}` : kept.text;
      saver.resume(kept);
      if (text !== now) loadMarkdown(editor, text);
      void saver.save(text);
      editor.commands.focus("end");
      handedOver(false);
      if (doneBehind.current) {
        doneBehind.current = false;
        void done();
      }
    };
    const pauseBehind = () => void stop();
    const doneFromNote = () => {
      doneBehind.current = !!handed.current;
      void (handed.current ? stop() : done());
    };
    // Android says so, and may hide the page as well: either is going behind, or coming back.
    const seen = () => void (document.visibilityState === "hidden" ? behind() : front());
    window.addEventListener("writer-background", behind);
    window.addEventListener("writer-foreground", front);
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("writer-dictation-pause", pauseBehind);
    window.addEventListener("writer-dictation-done", doneFromNote);
    return () => {
      keepListeningBehind(undefined);
      window.removeEventListener("writer-background", behind);
      window.removeEventListener("writer-foreground", front);
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("writer-dictation-pause", pauseBehind);
      window.removeEventListener("writer-dictation-done", doneFromNote);
    };
  });

  // Once, the first time it listens on a phone: Android 13 and later ask before Writer may show the
  // notification that lets dictation be seen and stopped with the screen locked.
  const askedNotifications = useRef(false);
  useEffect(() => {
    if (!onAndroid || state !== "listening" || askedNotifications.current) return;
    askedNotifications.current = true;
    void dictationNotifications(false).then((allowed) => {
      if (allowed !== "prompt") return;
      useNotice.getState().show({
        message: "Dictation goes on with the screen locked. Allow Writer's notification to see it there, and to pause or finish it.",
        action: { label: "Allow notifications", run: () => void dictationNotifications(true) },
        secondary: { label: "Not now", run: () => {} },
      });
    });
  }, [state]);

  // "Listening" as it starts, "Paused" when it stops: never on arrival.
  const was = useRef(false);
  useEffect(() => {
    if (listening && state === "listening") setSaid("Listening");
    if (was.current && !listening) setSaid("Paused");
    was.current = listening && state === "listening" ? true : was.current && listening;
  }, [listening, state]);

  const seconds = useElapsed(listening && state === "listening");

  // Leaving: what's being heard is written (dictation.ts does it as the editor goes), the last
  // change is saved, and a dictation left with no words isn't kept.
  useEffect(
    () => () => {
      void (async () => {
        await saver.settled();
        if (!saver.kept.trim()) await api.dictations.remove(id).catch(() => {});
        await queryClient.invalidateQueries({ queryKey: dictationKeys.all });
      })();
    },
    [saver, id, queryClient],
  );

  const pause = () => (listening ? void stop() : editor && void start(editor));

  /** Stop listening, wait for the last phrase and its write, then on to where it goes. */
  const done = async () => {
    if (finishing) return;
    setFinishing(true);
    if (useDictation.getState().state !== "off") {
      await stop();
      await stopped();
    }
    // The editor's last change, written now, not after its pause.
    if (editor && !editor.isDestroyed) void saver.save(getMarkdown(editor));
    await saver.settled();
    await queryClient.invalidateQueries({ queryKey: dictationKeys.all });
    if (!saver.kept.trim()) return void navigate("/");
    void navigate(`/dictate/${id}/place`);
  };

  const discard = async () => {
    if (useDictation.getState().state !== "off") {
      await stop();
      await stopped();
    }
    await saver.settled();
    await api.dictations.remove(id).catch(() => {});
    await queryClient.invalidateQueries({ queryKey: dictationKeys.all });
    void navigate("/", { state: { said: "The dictation is discarded." } });
  };

  // Escape pauses or goes on; Ctrl+Enter is Done: from the words, where the focus is.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!editor || editor.isDestroyed || !editor.view.dom.contains(document.activeElement)) return;
      if (e.key === "Escape" && listening) {
        e.preventDefault();
        e.stopPropagation();
        pause();
      } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void done();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  useCommands(
    () => [
      { id: "dictation.done", title: "Done dictating: choose where it goes", group: "Writing", keys: "Mod-Enter", run: () => void done() },
      ...(available && editor ? [{ id: "dictation.pause", title: listening ? "Pause dictating" : "Go on dictating", group: "Writing", run: pause }] : []),
      { id: "dictation.discard", title: "Discard the dictation…", group: "Writing", run: () => setDiscarding(true) },
    ],
    [available, editor, listening],
  );

  return (
    <div className="grid gap-4">
      <div role="status" aria-live="polite" className="sr-only">
        {said}
      </div>
      <h1 className="sr-only">Dictation</h1>
      <section aria-label="Dictation" className="overflow-hidden rounded-xl border border-rule bg-raised">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-rule px-4 py-3">
          {/* Still, not pulsing: an animation is repainted every frame, at a cost to the whole desktop on Linux. */}
          <span className={cn("size-2.5 rounded-full", listening ? "bg-danger" : "bg-rule")} aria-hidden />
          <span className="font-medium">{finishing ? "Finishing…" : state === "starting" && listening ? "Starting…" : state === "stopping" && listening ? "Stopping…" : listening ? "Listening…" : available ? "Paused" : "Dictation"}</span>
          {listening && <span className="text-sm text-muted tabular-nums">{clock(seconds)}</span>}
          <span className={cn("ml-auto text-sm", kept.state === "failed" ? "text-danger" : kept.state === "kept" ? "text-ok" : "text-muted")}>
            {kept.state === "failed" ? `Not kept: ${kept.error}` : kept.state === "kept" ? (
              <span className="inline-flex items-center gap-1.5">
                <Check className="size-4" aria-hidden /> Kept on this {DEVICE}
              </span>
            ) : (
              "Keeping…"
            )}
          </span>
        </div>
        <SceneEditor
          sceneId={`dictation:${id}`}
          label="Dictation"
          placeholder={available ? "Speak, or type…" : "Type, or dictate where this device can hear."}
          markdown={file?.text ?? ""}
          changeDelay={100}
          onChange={(md) => void saver.save(md)}
          onReady={setEditor}
          className="ghw-dictation min-h-48 px-5 py-4"
        />
        <div className="flex flex-wrap items-center gap-2 border-t border-rule bg-panel px-4 py-3">
          <Button variant="primary" className={cn(onAndroid && "h-12 px-5 text-base")} onMouseDown={keepFocus} onClick={() => void done()} disabled={finishing}>
            <Check className="size-4" aria-hidden /> Done: choose where it goes
          </Button>
          {available && editor && (
            <Button className={cn(onAndroid && "h-12 px-5 text-base")} onMouseDown={keepFocus} onClick={pause} disabled={finishing || state === "starting" || state === "stopping"} aria-pressed={!listening}>
              {listening ? <Pause className="size-4" aria-hidden /> : <Mic className="size-4" aria-hidden />}
              {listening ? "Pause" : "Go on"}
            </Button>
          )}
          <Button variant="ghost" onClick={() => setDiscarding(true)} disabled={finishing}>
            <Trash2 className="size-4" aria-hidden /> Discard…
          </Button>
          <span className="ml-auto text-xs text-muted max-sm:hidden">
            Say “new paragraph” to start one · Esc pauses · Ctrl+Enter is Done
          </span>
        </div>
      </section>
      <Confirm
        open={discarding}
        onOpenChange={setDiscarding}
        title="Discard this dictation?"
        description="Its words are deleted from this device. This can't be undone."
        action="Discard"
        danger
        onConfirm={() => void discard()}
      />
    </div>
  );
}

const keepFocus = (e: { preventDefault(): void }) => e.preventDefault();

/** Dictation stopped: the host has settled its last phrase and said so (dictation.ts goes off). */
function stopped(): Promise<void> {
  if (useDictation.getState().state === "off") return Promise.resolve();
  return new Promise((done) => {
    const off = useDictation.subscribe((s) => {
      if (s.state !== "off") return;
      off();
      done();
    });
  });
}

/** Seconds listened, counting while `on`. */
function useElapsed(on: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [on]);
  return seconds;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
