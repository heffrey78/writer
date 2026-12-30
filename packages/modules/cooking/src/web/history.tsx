import { firstWords, type Book, type Piece } from "@writer/core";
import { Link } from "react-router";
import { localToday } from "@writer/web/novel/progress-page.tsx";
import { cookingsOf } from "../core/index.ts";
import { dayIn } from "./days.ts";

type Time = ReturnType<typeof cookingsOf>[number];

/** When a recipe was cooked before (#495): how often, the last time and how it went, and the times before that. */
export function CookedBefore({ novelId, novel, piece }: { novelId: string; novel: Book; piece: Piece }) {
  const [last, ...earlier] = cookingsOf(novel, piece.id);
  if (!last) return null;
  const today = localToday();
  const words = (time: Time) =>
    time.about && (
      <Link to={`/novels/${novelId}/note/${time.about.id}`} className="text-accent underline underline-offset-[3px]">
        “{firstWords(time.about.body) || time.about.title}”
      </Link>
    );
  return (
    <div className="grid w-full gap-1 text-[13px] text-muted">
      <p>
        {earlier.length ? `Cooked ${earlier.length + 1} times, last on ` : "Cooked once, on "}
        {dayIn(last.on, today)}. {words(last)}
      </p>
      {earlier.length > 0 && (
        <details>
          <summary className="w-fit cursor-pointer rounded max-md:py-3">Earlier times</summary>
          <ul className="grid gap-1 py-1 pl-4 max-md:gap-3">
            {earlier.map((time, i) => (
              <li key={i}>
                {dayIn(time.on, today)}
                {time.made && ` · ${time.made}`} {words(time)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
