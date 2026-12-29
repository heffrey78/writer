import { describe, expect, it } from "vitest";
import { taskOf, titleOffered } from "../src/dictation/to-do.ts";

/** A dictation made a to-do (#478): the title offered, and every word kept. */

describe("a to-do made of dictated words", () => {
  it("is its title alone when they're short", () => {
    expect(titleOffered("Ask the ferryman about the toll. ")).toBe("Ask the ferryman about the toll");
    expect(taskOf("Ask the ferryman about the toll. ", "Ask the ferryman about the toll")).toEqual({ title: "Ask the ferryman about the toll" });
  });

  it("keeps every word in its details when they're long, or the writer changed the title", () => {
    const long = "Pack the telescope and the flask for the count on the mudflats this weekend, and ring about the tide tables.";
    const paragraphs = "Pack for the count.\n\nThe flask too.";
    expect(titleOffered(long)).toBe("Pack the telescope and the flask");
    expect(taskOf(long, titleOffered(long))).toEqual({ title: "Pack the telescope and the flask", body: `${long}\n` });
    expect(taskOf(paragraphs, titleOffered(paragraphs))).toEqual({ title: "Pack for the count.", body: `${paragraphs}\n` });
    expect(taskOf("Ask about the toll.", "Ferry")).toEqual({ title: "Ferry", body: "Ask about the toll.\n" });
    expect(taskOf("Ask about the toll.", " ")).toEqual({ body: "Ask about the toll.\n" });
  });
});
