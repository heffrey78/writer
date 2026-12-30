// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { Book, BookKind, Piece } from "@writer/core";
import { novel } from "@writer/kinds";
import { Users } from "lucide-react";
import { MemoryRouter, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { allCommands, useCommandRegistry } from "../src/commands.ts";
import { ModuleCommands, ModulePieceActions, ModulePieceCommands, moduleRoutes, registerWebModule } from "../src/modules.tsx";
import { groups } from "../src/novel/sidebar.tsx";
import type { Workspace } from "../src/novel/workspace.ts";

/** Modules' web halves (D14, #26): a fixture module's view and commands, for the kinds that list it. */

const alone = vi.fn();
registerWebModule({
  id: "company",
  views: [{ path: "company", label: "Company", icon: Users, group: "Plan", render: ({ novel }) => <p>Who was there, in {novel.config?.title}</p> }],
  commands: () => [{ id: "company.alone", title: "Show the days spent alone", group: "Company", run: alone }],
});

const sociable: BookKind = { ...novel, modules: ["company"] };
const bookOf = (kind: BookKind) => ({ kind, config: { title: "The Year" } }) as unknown as Book;
const view = (kind: BookKind) => ({ novelId: "lib_1", novel: bookOf(kind), workspace: {} as Workspace });
const titles = () => allCommands(useCommandRegistry.getState().owners).map((c) => `${c.group}: ${c.title}`);

afterEach(cleanup);

describe("a module's web half", () => {
  it("lists its view in its group of the sidebar, after the base's, for a kind that uses it", () => {
    const plan = (kind: BookKind) => groups(kind).find((g) => g.label === "Plan")!.places.map((p) => p.label);
    // No module of its adds a tab of the story map, so it has none.
    expect(plan(sociable)).toEqual(["Outline", "Relationships", "Notes", "Pictures", "Progress", "Story bible", "Company"]);
    expect(plan(novel)).not.toContain("Company");
    registerWebModule({ id: "map", storyMapTabs: [{ key: "map", label: "Map", render: () => null }] });
    expect(plan({ ...sociable, modules: ["company", "map"] })).toEqual(["Outline", "Story map", "Relationships", "Notes", "Pictures", "Progress", "Story bible", "Company"]);
  });

  it("shows its view at its route under the book", () => {
    render(
      <MemoryRouter initialEntries={["/company"]}>
        <Routes>{moduleRoutes(view(sociable))}</Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("Who was there, in The Year")).toBeTruthy();
  });

  it("offers its commands and a way to its view in the palette while the book is open", () => {
    const page = render(
      <MemoryRouter>
        <ModuleCommands {...view(sociable)} />
      </MemoryRouter>,
    );
    expect(titles()).toEqual(["Go to: Company", "Company: Show the days spent alone"]);
    page.unmount();
    expect(titles()).toEqual([]);
    render(
      <MemoryRouter>
        <ModuleCommands {...view(novel)} />
      </MemoryRouter>,
    );
    expect(titles()).toEqual([]);
  });

  it("offers its actions on a piece, on its page and its card, with their commands, for a kind that uses it", () => {
    registerWebModule({
      id: "aloud",
      pieceActions: [{ key: "aloud", render: ({ piece, on }) => <button type="button">{`Read ${piece.title} aloud, from its ${on}`}</button>, commands: ({ piece }) => [{ id: "aloud.read", title: `Read ${piece.title} aloud`, group: "Aloud", run: alone }] }],
    });
    const piece = { id: "sc_1", title: "The Station" } as Piece;
    const both = (kind: BookKind) =>
      render(
        <MemoryRouter>
          <ModulePieceActions {...view(kind)} piece={piece} on="page" />
          <ModulePieceActions {...view(kind)} piece={piece} on="card" />
          <ModulePieceCommands {...view(kind)} piece={piece} />
        </MemoryRouter>,
      );
    const page = both({ ...novel, modules: ["aloud"] });
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Read The Station aloud, from its page", "Read The Station aloud, from its card"]);
    expect(titles()).toEqual(["Aloud: Read The Station aloud"]);
    page.unmount();
    expect(titles()).toEqual([]);
    expect(both(novel).container.innerHTML).toBe("");
  });
});
