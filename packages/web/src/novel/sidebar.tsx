import { useTidyRose } from "../bible/tidy-state.ts";
import { useNarrow } from "../narrow.ts";
import { arrangeSidebar, MANIFEST, vocabulary, withTasks, type Book, type BookKind, type SidebarFile } from "@writer/core";
import { BookOpen, ChevronDown, ChevronRight, CircleDot, ListChecks, Columns2, Goal, ListTree, Map as MapIcon, Network, PanelLeftClose, PanelLeftOpen, PenLine, StickyNote, type LucideIcon } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useId, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { useRecentEntries } from "../bible/recent.ts";
import { create } from "zustand";
import { typePlural } from "@writer/core";
import { useCommands } from "../commands.ts";
import { moduleStoryMapTabs, moduleViews } from "../modules.tsx";
import { keepsTasks } from "../tasks/use-tasks.ts";
import { cn } from "../ui/cn.ts";
import { ManuscriptSidebar } from "./manuscript-tree.tsx";
import type { Workspace } from "./workspace.ts";

/*
 * The book's sidebar (heffrey78/gh-writer#136): Write (the manuscript), then the views grouped by what the author is
 * doing, as the book's kind groups them (#61): a novel's Plan (every view of the book and its world,
 * heffrey78/gh-writer#232) and Revise, a journal's Look back. It collapses to a strip of icons (Ctrl+\), remembered in this browser.
 */

const KEY = "ghw.sidebar";

function load(): boolean {
  try {
    return localStorage.getItem(KEY) === "collapsed";
  } catch {
    return false;
  }
}

/** Whether Arrange the sidebar (#63, arrange-sidebar.tsx) is open: the app's, so it closes when its book does. */
export const useArrangeSidebar = create<{ open: boolean; set: (open: boolean) => void }>((set) => ({ open: false, set: (open) => set({ open }) }));

export const useSidebar = create<{ collapsed: boolean; toggle: () => void }>((set, get) => ({
  collapsed: load(),
  toggle: () => {
    const collapsed = !get().collapsed;
    try {
      localStorage.setItem(KEY, collapsed ? "collapsed" : "expanded");
    } catch {
      // Not remembered where storage is blocked.
    }
    set({ collapsed });
  },
}));

/** The sidebar's sections folded shut (Write, and each group of views), by key: remembered in this browser. */
const FOLDED = "ghw.sidebar.folded";

function loadFolded(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(FOLDED) ?? "[]");
    return Array.isArray(kept) ? kept.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

export const useFoldedSections = create<{ folded: string[]; toggle: (key: string) => void }>((set, get) => ({
  folded: loadFolded(),
  toggle: (key) => {
    const folded = get().folded.includes(key) ? get().folded.filter((k) => k !== key) : [...get().folded, key];
    try {
      localStorage.setItem(FOLDED, JSON.stringify(folded));
    } catch {
      // Not remembered where storage is blocked.
    }
    set({ folded });
  },
}));

export interface Place {
  /** Its key in a kind's sidebar and the writer's arrangement (#61). */
  key: string;
  path: string;
  label: string;
  icon: LucideIcon;
}

/** A group of the sidebar's pages: its key, its heading, its pages in order. */
export interface PlaceGroup {
  key: string;
  label: string;
  places: Place[];
}

/**
 * The pages a kind's sidebar can name, by key: none where the page isn't there (Issues off GitHub).
 * A book that keeps tasks (format 3, D26) has Tasks in Issues' place.
 */
function pagesOf(onGitHub: boolean, kind: BookKind, tasks = false): Map<string, Omit<Place, "key"> | null> {
  return new Map<string, Omit<Place, "key"> | null>([
    ["outline", { path: "outline", label: "Outline", icon: ListTree }],
    ["story-map", moduleStoryMapTabs(kind).length ? { path: "story-map", label: vocabulary(kind).map.One, icon: MapIcon } : null],
    ["relationships", { path: "relationships", label: "Relationships", icon: Network }],
    ["notes", { path: "notes", label: "Notes", icon: StickyNote }],
    ["progress", { path: "progress", label: "Progress", icon: Goal }],
    ["index", { path: "bible", label: vocabulary(kind).codex.One, icon: BookOpen }],
    ["compare", { path: "compare", label: "Compare", icon: Columns2 }],
    ["issues", onGitHub && !tasks ? { path: "issues", label: "Issues", icon: CircleDot } : null],
    ["tasks", tasks ? { path: "tasks", label: vocabulary(kind).task.Many, icon: ListChecks } : null],
    ...moduleViews(kind).filter((v) => v.group).map(({ path, label, icon }): [string, Omit<Place, "key">] => [path, { path, label, icon }]),
  ]);
}

/** The path of the page a book of the kind opens on (#64), if it names one that's there. */
export const homeOf = (onGitHub: boolean, kind: BookKind, tasks = false): string | undefined => {
  const home = tasks ? withTasks(kind).kind.home : kind.home;
  return home ? pagesOf(onGitHub, kind, tasks).get(home)?.path : undefined;
};

/**
 * The sidebar's pages by group (#61, #63): the kind's, with the writer's arrangement over it, and the
 * pages it doesn't show. The story map only with a tab from a module, Issues only for a book on
 * GitHub. A module's page neither names goes last in its module's group, or the first group where
 * the kind has none of that key.
 */
export function arrangement(onGitHub: boolean, kind: BookKind, mine?: SidebarFile, tasks = false): { groups: PlaceGroup[]; hidden: Place[] } {
  if (tasks) ({ kind, mine } = withTasks(kind, mine));
  const views = moduleViews(kind).filter((v) => v.group);
  const pages = pagesOf(onGitHub, kind, tasks);
  const place = (key: string): Place[] => {
    const p = pages.get(key);
    return p ? [{ key, ...p }] : [];
  };
  const { groups: layout, hidden } = arrangeSidebar(kind, mine);
  const named = new Set([...layout.flatMap((g) => g.pages), ...hidden]);
  const groupOf = (moduleGroup: string) => layout.find((g) => g.key === moduleGroup.toLowerCase()) ?? layout[0];
  return {
    groups: layout.map((g) => ({
      key: g.key,
      label: g.label,
      places: [...g.pages, ...views.filter((v) => !named.has(v.path) && groupOf(v.group!) === g).map((v) => v.path)].flatMap(place),
    })),
    hidden: hidden.flatMap(place),
  };
}

/** The sidebar's groups as it shows them: a group left empty isn't shown. */
export const groups = (onGitHub: boolean, kind: BookKind, mine?: SidebarFile, tasks = false): PlaceGroup[] => arrangement(onGitHub, kind, mine, tasks).groups.filter((g) => g.places.length);

/** The writer's arrangement of a book's sidebar: book.yaml's, which a format 2 novel.yaml doesn't have (#63). */
export const arrangedBy = (novel: Book): SidebarFile | undefined => (novel.manifest === MANIFEST ? novel.config?.sidebar : undefined);

const SHORTCUT = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘\\" : "Ctrl+\\";

export { useNarrow } from "../narrow.ts";

/** Collapse or expand with Ctrl+\ (⌘\ on a Mac), anywhere in the novel, and from the palette. */
function useToggleKey(toggle: () => void, collapsed: boolean) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = /Mac/.test(navigator.platform) ? e.metaKey : e.ctrlKey;
      if (!mod || e.altKey || e.shiftKey || e.key !== "\\") return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [toggle]);
  useCommands(() => [{ id: "app.sidebar", title: collapsed ? "Expand the sidebar" : "Collapse the sidebar", group: "App", keys: "Mod-\\", run: toggle }], [collapsed, toggle]);
}

export function Sidebar({ novelId, novel, workspace, current, onGitHub }: { novelId: string; novel: Book; workspace: Workspace; current: string | undefined; onGitHub: boolean }) {
  const { collapsed, toggle } = useSidebar();
  // Too narrow for it beside the text: the strip, and the sidebar over the text (a dialog) when it's
  // opened, closed again by going somewhere, Escape or a click beside it.
  const narrow = useNarrow();
  const [drawer, setDrawer] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setDrawer(false), [pathname, narrow]);
  useToggleKey(narrow ? () => setDrawer((d) => !d) : toggle, narrow ? !drawer : collapsed);
  if (narrow)
    return (
      <>
        <Strip novelId={novelId} novel={novel} onGitHub={onGitHub} toggle={() => setDrawer(true)} />
        <Dialog.Root open={drawer} onOpenChange={setDrawer}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-30 bg-black/40" />
            <Dialog.Content aria-describedby={undefined} className="fixed inset-y-0 left-0 z-30 flex w-72 max-w-[85vw] flex-col text-ink shadow-xl [&>aside]:flex-1">
              <Dialog.Title className="sr-only">The sidebar</Dialog.Title>
              <Expanded novelId={novelId} novel={novel} workspace={workspace} current={current} onGitHub={onGitHub} toggle={() => setDrawer(false)} />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </>
    );
  return collapsed ? (
    <Strip novelId={novelId} novel={novel} onGitHub={onGitHub} toggle={toggle} />
  ) : (
    <Expanded novelId={novelId} novel={novel} workspace={workspace} current={current} onGitHub={onGitHub} toggle={toggle} />
  );
}

function ToggleButton({ collapsed, toggle }: { collapsed: boolean; toggle: () => void }) {
  const label = collapsed ? "Expand the sidebar" : "Collapse the sidebar";
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <button type="button" onClick={toggle} aria-label={label} title={`${label} (${SHORTCUT})`} aria-keyshortcuts="Control+\" className="rounded-md p-1.5 text-muted hover:bg-paper hover:text-ink">
      <Icon className="size-4" aria-hidden />
    </button>
  );
}

function Expanded({ novelId, novel, workspace, current, onGitHub, toggle }: { novelId: string; novel: Book; workspace: Workspace; current: string | undefined; onGitHub: boolean; toggle: () => void }) {
  const writeId = useId();
  const writeShut = useFoldedSections((f) => f.folded.includes("write"));
  return (
    <aside aria-label="Sidebar" className="flex min-h-0 flex-col border-rule bg-panel md:border-r">
      <section aria-labelledby={writeId} className={cn("flex min-h-0 flex-col", writeShut ? "shrink-0" : "flex-1")}>
        <div className="flex items-center justify-between gap-2 px-3 pt-3">
          <Heading id={writeId} fold="write">
            Write
          </Heading>
          <ToggleButton collapsed={false} toggle={toggle} />
        </div>
        {!writeShut && (
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-2">
            <ManuscriptSidebar novelId={novelId} novel={novel} workspace={workspace} current={current} />
          </div>
        )}
      </section>
      {/* The views take at most half the height while Write is open, and scroll: a long list of recent entries no longer squeezes the book's tree. */}
      <nav aria-label="Views" className={cn("grid shrink-0 content-start gap-3 overflow-y-auto border-t border-rule px-3 py-3 text-sm", writeShut ? "min-h-0 flex-1" : "max-h-[50%]")}>
        {groups(onGitHub, novel.kind, arrangedBy(novel), keepsTasks(novel)).map((g) => (
          <Group key={g.key} fold={`group:${g.key}`} label={g.label}>
            {g.places.map((p) => (
              <li key={p.path}>
                <NavLink to={`/novels/${novelId}/${p.path}`} className={({ isActive }) => cn("flex items-center gap-2 rounded-md px-2 py-1 hover:bg-paper", isActive && "bg-accent-soft font-medium")}>
                  <p.icon className="size-4 shrink-0 text-muted" aria-hidden />
                  {p.label}
                  {p.path === "bible" && <TidyDot novelId={novelId} novel={novel} />}
                </NavLink>
                {p.path === "bible" && <RecentEntries novelId={novelId} novel={novel} />}
                {p.path === "bible" && (
                  <ul aria-label={`${vocabulary(novel.kind).codex.One} types`} className="mt-0.5 grid gap-0.5 pl-8 text-xs text-muted">
                    {novel.entityTypes.map((t) => (
                      <li key={t.key}>
                        {/* The index filtered to the type (#134). */}
                        <Link to={`/novels/${novelId}/bible?type=${encodeURIComponent(t.key)}`} className="flex justify-between rounded px-1 pr-2 hover:bg-paper hover:text-ink">
                          <span>{typePlural(t)}</span>
                          <span className="tabular-nums">{novel.entities.filter((e) => e.type === t.key).length}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                <ModuleItems novelId={novelId} novel={novel} path={p.path} />
              </li>
            ))}
          </Group>
        ))}
        <button type="button" onClick={() => useArrangeSidebar.getState().set(true)} className="justify-self-start rounded-md px-2 py-1 text-xs text-muted hover:bg-paper hover:text-ink">
          Arrange the sidebar…
        </button>
      </nav>
    </aside>
  );
}

/** The pages a module's page lists under it in the sidebar (a book's boards), each a link. */
function ModuleItems({ novelId, novel, path }: { novelId: string; novel: Book; path: string }) {
  const view = moduleViews(novel.kind).find((v) => v.path === path);
  const items = view?.items?.(novel) ?? [];
  if (!view || !items.length) return null;
  return (
    <ul aria-label={view.label} className="mt-0.5 grid gap-0.5 pl-8 text-xs text-muted">
      {items.map((item) => (
        <li key={item.path}>
          <NavLink to={`/novels/${novelId}/${view.path}/${item.path}`} className={({ isActive }) => cn("block truncate rounded px-1 pr-2 hover:bg-paper hover:text-ink", isActive && "bg-accent-soft font-medium text-ink")}>
            {item.label}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

/** A section's heading, and the button that folds it shut or open. */
function Heading({ id, fold, children }: { id: string; fold: string; children: ReactNode }) {
  const shut = useFoldedSections((f) => f.folded.includes(fold));
  const toggle = useFoldedSections((f) => f.toggle);
  const Icon = shut ? ChevronRight : ChevronDown;
  return (
    <h2 id={id} className="text-xs font-semibold tracking-wide text-muted uppercase">
      <button type="button" aria-expanded={!shut} onClick={() => toggle(fold)} className="flex items-center gap-1 rounded px-1 py-0.5 tracking-wide uppercase hover:bg-paper hover:text-ink max-md:py-2">
        <Icon className="size-3.5" aria-hidden />
        {children}
      </button>
    </h2>
  );
}

function Group({ label, fold, children }: { label: string; fold: string; children: ReactNode }) {
  const id = useId();
  const shut = useFoldedSections((f) => f.folded.includes(fold));
  return (
    <div role="group" aria-labelledby={id} className="grid gap-1">
      <Heading id={id} fold={fold}>
        {label}
      </Heading>
      {!shut && <ul className="grid gap-0.5">{children}</ul>}
    </div>
  );
}

/** Collapsed: one icon per place, each named (for screen readers, and as a tooltip). */
function Strip({ novelId, novel, onGitHub, toggle }: { novelId: string; novel: Book; onGitHub: boolean; toggle: () => void }) {
  const { kind } = novel;
  const icon = (to: string, label: string, Icon: LucideIcon, end = false) => (
    <NavLink
      key={to}
      to={to}
      end={end}
      aria-label={label}
      title={label}
      className={({ isActive }) => cn("rounded-md p-2 text-muted hover:bg-paper hover:text-ink", isActive && "bg-accent-soft text-ink")}
    >
      <Icon className="size-4" aria-hidden />
    </NavLink>
  );
  const pages = groups(onGitHub, kind, arrangedBy(novel), keepsTasks(novel));
  // The book's own address opens its home page, so where that's in the strip it needs no second icon.
  const homeShown = pages.some((g) => g.places.some((p) => p.key === kind.home));
  return (
    <aside aria-label="Sidebar" className="flex flex-col items-center gap-1 border-rule bg-panel py-2 md:border-r">
      <ToggleButton collapsed toggle={toggle} />
      <nav aria-label="Views" className="flex flex-col items-center gap-1">
        {!homeShown && icon(`/novels/${novelId}`, vocabulary(kind).content.One, PenLine, true)}
        {pages.map((g) => (
          <div key={g.key} role="group" aria-label={g.label} className="flex flex-col items-center gap-1 border-t border-rule pt-1">
            {g.places.map((p) => icon(`/novels/${novelId}/${p.path}`, p.label, p.icon))}
          </div>
        ))}
      </nav>
    </aside>
  );
}

/** The entries last opened in the index (#134), newest first, under its types: the few being worked with, a click away. */
function RecentEntries({ novelId, novel }: { novelId: string; novel: Book }) {
  const recent = useRecentEntries(novelId).flatMap((id) => {
    const entity = novel.entities.find((e) => e.id === id);
    if (entity) return [{ id, name: entity.name, to: `/novels/${novelId}/bible/${id}` }];
    const record = novel.moduleRecords.find((r) => r.id === id);
    return record ? [{ id, name: record.title, to: `/novels/${novelId}/${record.type}/${id}` }] : [];
  });
  if (!recent.length) return null;
  return (
    <ul aria-label={`Recent in the ${vocabulary(novel.kind).codex.short ?? vocabulary(novel.kind).codex.one}`} className="mt-0.5 grid gap-0.5 pl-8 text-xs text-muted">
      {recent.map((r) => (
        <li key={r.id}>
          <Link to={r.to} className="block truncate rounded px-1 italic hover:bg-paper hover:text-ink">
            {r.name}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** A quiet dot by the index when something to tidy has risen since Tidy up was last opened (#172): never a number. */
function TidyDot({ novelId, novel }: { novelId: string; novel: Book }) {
  if (!useTidyRose(novelId, novel)) return null;
  return (
    <>
      <span aria-hidden title="Something to tidy up" className="ml-auto size-1.5 rounded-full bg-accent" />
      <span className="sr-only">, something to tidy up</span>
    </>
  );
}
