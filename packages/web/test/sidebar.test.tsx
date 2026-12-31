// @vitest-environment jsdom
import { barPages, BASE_SIDEBAR, kindByKey, type BookKind } from "@writer/core";
import { campaign, journal, KINDS, nonfiction, novel } from "@writer/kinds";
import { citationsWeb } from "@writer/module-citations/web";
import { dailyWeb } from "@writer/module-daily/web";
import { draftingBoardWeb } from "@writer/module-drafting-board/web";
import { moodBoardWeb } from "@writer/module-mood-board/web";
import { offPageEventsWeb } from "@writer/module-off-page-events/web";
import { plotlinesWeb } from "@writer/module-plotlines/web";
import { presenceWeb } from "@writer/module-presence/web";
import { storyTimeWeb } from "@writer/module-story-time/web";
import { Users } from "lucide-react";
import { describe, expect, it } from "vitest";
import { registerWebModule } from "../src/modules.tsx";
import { groups, homeOf } from "../src/novel/sidebar.tsx";

/** Each kind's sidebar (#61): its groups in its words, its pages in its order, with the app's modules. */

for (const module of [plotlinesWeb, presenceWeb, storyTimeWeb, offPageEventsWeb, draftingBoardWeb, dailyWeb, citationsWeb]) registerWebModule(module);

const sidebar = (kind: BookKind) => groups(kind).map((g) => [g.label, g.places.map((p) => p.label)]);

describe("the sidebar", () => {
  it("is the novel's as it was: Plan, then Revise", () => {
    expect(sidebar(kindByKey("novel"))).toEqual([
      ["Plan", ["Outline", "Story map", "Relationships", "Notes", "Pictures", "Progress", "Story bible"]],
      ["Revise", ["Compare", "Tasks"]],
    ]);
    expect(novel.sidebar).toBeUndefined();
  });

  it("is a journal's: looking back first, then its people and places, with no outline or comparing", () => {
    expect(sidebar(kindByKey("journal"))).toEqual([
      ["Look back", ["Journal", "Calendar", "Notes", "Pictures", "To do"]],
      ["People and places", ["Index", "Relationships", "Journal map", "Progress"]],
    ]);
  });

  it("is a campaign's and a non-fiction book's own", () => {
    expect(sidebar(kindByKey("campaign"))).toEqual([
      ["Prep", ["Codex", "Notes", "Outline", "Pictures", "To do"]],
      ["The world", ["Relationships", "Campaign map"]],
      ["Look back", ["Progress", "Compare"]],
    ]);
    expect(sidebar(kindByKey("nonfiction"))).toEqual([
      ["Plan", ["Outline", "Index", "Notes", "Pictures", "Relationships", "Book map", "Progress"]],
      ["Revise", ["Tasks", "Compare"]],
    ]);
  });

  it("is a recipe book's: what's for the kitchen first, then the book", () => {
    expect(sidebar(kindByKey("recipes"))).toEqual([
      ["Kitchen", ["Index", "Notes", "Pictures", "To do"]],
      ["The book", ["Outline", "Recipe map", "Relationships", "Progress", "Compare"]],
    ]);
  });

  it("puts a module's page the kind doesn't name in its module's group, or the first where the kind has none", () => {
    registerWebModule({ id: "company", views: [{ path: "company", label: "Company", icon: Users, group: "Revise", render: () => null }] });
    expect(sidebar({ ...kindByKey("nonfiction"), modules: [...nonfiction.modules!, "company"] })[1]).toEqual(["Revise", ["Tasks", "Compare", "Company"]]);
    expect(sidebar({ ...kindByKey("journal"), modules: [...journal.modules!, "company"] })[0]).toEqual(["Look back", ["Journal", "Calendar", "Notes", "Pictures", "To do", "Company"]]);
  });

  it("names the page a kind's books open on, if it's there", () => {
    expect(homeOf(kindByKey("novel"))).toBeUndefined();
    const journal = kindByKey("journal");
    expect(homeOf(journal)).toBe("read");
    expect(homeOf({ ...journal, home: "calendar" })).toBe("calendar");
    expect(homeOf({ ...journal, home: "index" })).toBe("bible");
    // A page no module adds: the first section, as without one.
    expect(homeOf({ ...journal, home: "nowhere" })).toBeUndefined();
  });

  it("has Tasks where a kind or an arrangement names issues, in the kind's words (D26)", () => {
    // An arranged sidebar that names issues keeps its place for Tasks.
    expect(groups(kindByKey("nonfiction"), { groups: { revise: ["issues"] } }).find((g) => g.key === "revise")!.places[0]!.label).toBe("Tasks");
    expect(homeOf({ ...kindByKey("journal"), home: "issues" })).toBe("tasks");
  });

  it("puts Boards on a recipe book's bottom bar, its outline in More; a bar the writer arranged stays, and so do the other kinds' (#521)", () => {
    const bar = (key: string, mine?: string[]) => barPages(kindByKey(key), mine && { bar: mine }, kindByKey(key).home).slice(0, 3);
    expect(bar("recipes")).toEqual(["index", "notes", "boards"]);
    expect(groups(kindByKey("recipes")).flatMap((g) => g.places.map((p) => p.key))).toContain("outline");
    expect(bar("recipes", ["outline", "index", "notes"])).toEqual(["outline", "index", "notes"]);
    expect(Object.fromEntries(["novel", "journal", "campaign", "nonfiction"].map((k) => [k, bar(k)]))).toEqual({
      novel: ["outline", "notes", "index"],
      journal: ["calendar", "notes", "index"],
      campaign: ["index", "notes", "outline"],
      nonfiction: ["outline", "index", "notes"],
    });
  });

  it("shows every page a shipped kind names", () => {
    // Boards, which the Recipe book names; here and not above, as the other kinds put it last in a group.
    registerWebModule(moodBoardWeb);
    for (const { key } of KINDS) {
      const kind = kindByKey(key);
      const named = (kind.sidebar ?? BASE_SIDEBAR).flatMap((g) => g.pages);
      const shown = groups(kind).flatMap((g) => g.places.map((p) => p.key));
      expect(named.map((p) => (p === "issues" ? "tasks" : p)).filter((p) => !shown.includes(p)), key).toEqual([]);
    }
  });
});
