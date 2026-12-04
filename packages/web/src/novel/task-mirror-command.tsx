import { MANIFEST, type Book } from "@writer/core";
import { useQueryClient } from "@tanstack/react-query";
import { api, keys } from "../api.ts";
import type { Command } from "../commands.ts";
import { useNotice } from "./notice.tsx";

/**
 * Turning the tasks' GitHub mirror on or off (D26, #309): a palette command for a book in the new
 * format that's on GitHub. The setting is book.yaml's (`tasks: { github: true }`), the same on every
 * device; the Tasks page shows what the mirror did.
 */
export function useTaskMirrorCommands(novelId: string, book: Book | undefined, onGitHub: boolean): Command[] {
  const queryClient = useQueryClient();
  const show = useNotice((n) => n.show);
  if (!book || book.manifest !== MANIFEST || !onGitHub) return [];
  const on = book.config?.tasks?.github === true;
  const turn = async () => {
    try {
      const status = await api.tasks.github.setOn(novelId, !on);
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      const said = status.error ? ` It hasn't synced yet: ${status.error.message}` : "";
      show({ message: on ? "Tasks are no longer mirrored to GitHub. Their issues stay as they are." : `Tasks are mirrored to GitHub: each is an issue there, kept in step with each sync.${said}` });
    } catch (e) {
      show({ message: `The setting couldn't be changed: ${e instanceof Error ? e.message : String(e)}` });
    }
  };
  return [
    {
      id: "novel.tasksGitHub",
      title: on ? "Stop mirroring tasks to GitHub" : "Mirror tasks to GitHub",
      group: "GitHub",
      keywords: ["issues", "tasks", "sync", "to do"],
      run: () => void turn(),
    },
  ];
}
