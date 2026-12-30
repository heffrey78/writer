import type { Piece } from "@writer/core";
import { CookingPot } from "lucide-react";
import { Link, useNavigate } from "react-router";
import type { WebModule } from "@writer/web/modules.tsx";
import { Button } from "@writer/web/ui/button.tsx";
import { useNotice } from "@writer/web/novel/notice.tsx";
import { underWay } from "../core/index.ts";
import { CookRoute } from "./cook-page.tsx";
import { CookedBefore } from "./history.tsx";
import { TimersStrip } from "./timers-strip.tsx";
import { keepSession, sessionOf, useSession } from "./sessions.ts";

/*
 * Cooking's web half (#494): the page a recipe is cooked on, and Cook this, on the recipe, its card
 * and in the palette. One under way is resumed, or started again. Under it, when it was cooked before
 * (#495). Its timers show over every page of the book (#496).
 */

const cookPath = (novelId: string, recipeId: string) => `/novels/${novelId}/cook/${recipeId}`;

const day = new Intl.DateTimeFormat(undefined, { weekday: "long", hour: "numeric", minute: "2-digit" });

/** Forget what was ticked, with Undo. */
function startAgain(novelId: string, piece: Piece): void {
  const was = sessionOf(novelId, piece.id);
  keepSession(novelId, piece.id, undefined);
  if (was) useNotice.getState().show({ message: `Started ${piece.title} again, with nothing ticked.`, action: { label: "Undo", run: () => keepSession(novelId, piece.id, was) } });
}

function CookThis({ novelId, piece }: { novelId: string; piece: Piece }) {
  const session = useSession(novelId, piece.id);
  const started = underWay(session);
  const navigate = useNavigate();
  return (
    <>
      <Link to={cookPath(novelId, piece.id)} className="inline-flex h-9 items-center gap-2 rounded-md border border-rule bg-raised px-3.5 text-sm font-medium hover:bg-panel max-md:h-11">
        <CookingPot className="size-4" aria-hidden />
        {started ? "Resume cooking" : "Cook this"}
      </Link>
      {started && (
        <>
          <Button
            variant="ghost"
            className="max-md:h-11"
            onClick={() => {
              startAgain(novelId, piece);
              void navigate(cookPath(novelId, piece.id));
            }}
          >
            Start again
          </Button>
          <span className="text-[13px] text-muted">Started {day.format(new Date(session.started))}</span>
        </>
      )}
    </>
  );
}

export const cookingWeb: WebModule = {
  id: "cooking",
  views: [{ path: "cook", label: "Cook", icon: CookingPot, render: (view) => <CookRoute {...view} /> }],
  strip: (view) => <TimersStrip {...view} />,
  pieceActions: [
    {
      key: "cook",
      render: ({ novelId, novel, piece }) => (
        <>
          <CookThis novelId={novelId} piece={piece} />
          <CookedBefore novelId={novelId} novel={novel} piece={piece} />
        </>
      ),
      commands: ({ novelId, piece, navigate }) => {
        const started = underWay(sessionOf(novelId, piece.id));
        const go = () => navigate(cookPath(novelId, piece.id));
        const again = () => {
          startAgain(novelId, piece);
          go();
        };
        return [
          { id: "cooking.cook", title: started ? "Resume cooking this recipe" : "Cook this recipe", group: "Cooking", keywords: ["make", "kitchen", piece.title], run: go },
          ...(started ? [{ id: "cooking.end", title: "Finish cooking this recipe", group: "Cooking", keywords: ["cooked", "how it went", piece.title], run: () => navigate(`${cookPath(novelId, piece.id)}/finish`) }] : []),
          ...(started ? [{ id: "cooking.restart", title: "Cook this recipe again from the start", group: "Cooking", keywords: ["clear", "ticks", piece.title], run: again }] : []),
        ];
      },
    },
  ],
};
