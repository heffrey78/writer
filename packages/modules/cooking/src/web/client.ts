import type { OperationResult } from "@writer/client";
import { api } from "@writer/web/api.ts";

export interface Cooked {
  recipe: string;
  /** The cook's day: "2026-12-30". */
  on: string;
  made?: string;
  words?: string;
  /** Only where the cook chose another. */
  status?: string;
}

/** Keep a finished cooking: its line in cooked.yaml, its note and the recipe's status, one commit (#495). */
export const cooked = (novelId: string, it: Cooked) => api.module<OperationResult & { note: string | null }>(novelId, "cooking", "POST", "cooked", it);
