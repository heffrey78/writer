import { describe, expect, it } from "vitest";
import { passageIssueBody, readAnchor, readTaskFooter, withoutFooters, writeAnchor, writeTaskFooter } from "../src/index.ts";

describe("a mirrored task's footer (D26)", () => {
  it("carries the task's ID and schedule, and the anchor's reader still finds the passage in it", () => {
    const footer = writeTaskFooter({ task: "task_4k8h2c", scene: "sc_5tat1n", quote: "the seventh -- pier <here>", due: "2026-12-05", at: "15:00 America/New_York", repeat: "on mon, thu", until: "" });
    expect(footer.slice(4, -3)).not.toMatch(/--|<|>/);
    const body = `Check the tides.\n\n${footer}`;
    expect(readTaskFooter(body)).toEqual({ task: "task_4k8h2c", scene: "sc_5tat1n", quote: "the seventh -- pier <here>", due: "2026-12-05", at: "15:00 America/New_York", repeat: "on mon, thu" });
    expect(readAnchor(body)).toEqual({ scene: "sc_5tat1n", quote: "the seventh -- pier <here>" });
    expect(withoutFooters(body).trim()).toBe("Check the tides.");
    // An issue's anchor without a task isn't a task's.
    expect(readTaskFooter(writeAnchor({ scene: "sc_5tat1n", quote: "A line." }))).toBeUndefined();
  });
});

describe("issue anchors", () => {
  it("round-trips through a footer that no quote can break out of", () => {
    for (const quote of [
      "She stood with her bag at her feet.",
      'He said "--> it\'s done <!-- or not -->" and left.',
      "Line one\nLine two\n\nAfter a blank line.",
      "<script>alert(1)</script> & </textarea>",
      "Dashes -- and --- and ----",
      "Ünïcødé “quotes” — and an emoji 🌉",
    ]) {
      const footer = writeAnchor({ scene: "sc_0d9wm4", quote, commit: "abc123" });
      expect(footer).toMatch(/^<!-- writer \{.*\} -->$/s);
      // The comment ends only where it should, and holds no markup.
      expect(footer.slice(4, -3)).not.toMatch(/-->|<|>|--/);
      expect(readAnchor(`Some note.\n\n${footer}`)).toEqual({ scene: "sc_0d9wm4", quote, commit: "abc123" });
    }
  });

  it("finds the footer wherever it ends up, the last one if there are two, and nothing in a plain issue", () => {
    const a = writeAnchor({ scene: "sc_aaaaaa", quote: "first" });
    const b = writeAnchor({ scene: "sc_bbbbbb", quote: "second" });
    expect(readAnchor(`${a}\n\nEdited on github.com: more text after.\n<!-- writer-create: x -->`)).toEqual({ scene: "sc_aaaaaa", quote: "first" });
    expect(readAnchor(`${a}\n${b}`)?.scene).toBe("sc_bbbbbb");
    expect(readAnchor("Just an issue.")).toBeUndefined();
    expect(readAnchor('<!-- gh-writer {"scene":"sc_aaaaaa"} -->')).toBeUndefined();
    expect(readAnchor("<!-- gh-writer {not json} -->")).toBeUndefined();
  });

  it("still reads the footer an issue was given before Writer had its own name (#336)", () => {
    const old = '<!-- gh-writer {"scene":"sc_5tat1n","quote":"the tide","commit":"abc123"} -->';
    expect(readAnchor(`A note.\n\n${old}`)).toEqual({ scene: "sc_5tat1n", quote: "the tide", commit: "abc123" });
    const task = '<!-- gh-writer {"task":"task_4k8h2c","scene":"ent_30sep0","quote":"the tide","due":"2026-12-04"} -->';
    expect(readTaskFooter(`Check it.\n\n${task}`)).toEqual({ task: "task_4k8h2c", scene: "ent_30sep0", quote: "the tide", due: "2026-12-04" });
    expect(withoutFooters(`Check it.\n\n${task}`).trim()).toBe("Check it.");
    // Rewritten to the new name, it reads the same.
    expect(readAnchor(`A note.\n\n${old.replace("<!-- gh-writer ", "<!-- writer ")}`)).toEqual(readAnchor(`A note.\n\n${old}`));
    // Neither name is any other comment's.
    expect(readAnchor('<!-- not-writer {"scene":"sc_5tat1n","quote":"the tide"} -->')).toBeUndefined();
  });

  it("writes a body that reads well on GitHub: the note, the passage quoted, where it's from", () => {
    const body = passageIssueBody({
      details: "The clock says otherwise in chapter two.\n",
      quote: "Twelve years had not moved the station clock.\n\nIt still ran four minutes fast.",
      sceneTitle: "The Station",
      link: "https://github.com/ada/varn/blob/abc123/manuscript/01-return/01-arrival/01-the-station.md?plain=1#L9",
      anchor: { scene: "sc_5tat1n", quote: "Twelve years had not moved the station clock.\n\nIt still ran four minutes fast.", commit: "abc123" },
    });
    expect(body.split("\n<!--")[0]).toBe(
      [
        "The clock says otherwise in chapter two.",
        "",
        "> Twelve years had not moved the station clock.",
        ">",
        "> It still ran four minutes fast.",
        "",
        "From [*The Station*](https://github.com/ada/varn/blob/abc123/manuscript/01-return/01-arrival/01-the-station.md?plain=1#L9).",
        "",
      ].join("\n"),
    );
    expect(readAnchor(body)).toMatchObject({ scene: "sc_5tat1n", commit: "abc123" });
    expect(passageIssueBody({ details: "", quote: "A line.", sceneTitle: "The Station", anchor: { scene: "sc_5tat1n", quote: "A line." } })).toMatch(/^> A line\.\n\nFrom \*The Station\*\.\n\n<!-- writer /);
  });
});
