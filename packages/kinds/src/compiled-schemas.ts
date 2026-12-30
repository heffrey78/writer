import { useCompiledSchemas } from "@writer/core";
import type { ValidateFunction } from "ajv";
import meta from "../generated/schemas.json" with { type: "json" };
import * as campaign from "../generated/schemas-campaign.js";
import * as campaignSessions from "../generated/schemas-campaign-sessions.js";
import * as novelEventFiles from "../generated/schemas-novel-event-files.js";
import * as journal from "../generated/schemas-journal.js";
import * as nonfiction from "../generated/schemas-nonfiction.js";
import * as novel from "../generated/schemas-novel.js";
import * as recipes from "../generated/schemas-recipes.js";

/**
 * The shipped kinds' schema validators, compiled ahead of time (scripts/compile-schemas.ts), for where
 * code can't be compiled at run time: the engine in a page (#51). Core uses a kind's only while its
 * schemas are those they were compiled from.
 */
const MODULES: Record<string, Record<string, ValidateFunction>> = { novel, "novel@event-files": novelEventFiles, journal, campaign, "campaign@sessions": campaignSessions, nonfiction, recipes };

export function useCompiledKindSchemas(): void {
  for (const [key, { fingerprint, exports }] of Object.entries(meta)) {
    const module = MODULES[key];
    // A kind left out here would compile its schemas at run time, which a page's CSP refuses.
    if (!module) throw new Error(`The ${key} kind's compiled schemas aren't imported in compiled-schemas.ts`);
    useCompiledSchemas(key, fingerprint, Object.fromEntries(Object.entries(exports).map(([name, exported]) => [name, module[exported]!])));
  }
}
