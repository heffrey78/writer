import { beforeEach, describe, expect, it, vi } from "vitest";

/** The shelf's dictations (#258): the saver that keeps one as its words come, and when it was begun. */

const disk = vi.hoisted(() => ({ text: undefined as string | undefined, writes: 0, hold: undefined as Promise<void> | undefined }));
const hash = (t: string) => `h:${t}`;

vi.mock("../src/api.ts", () => ({
  api: {
    dictations: {
      write: async (_id: string, text: string, base: string | null) => {
        await disk.hold;
        disk.writes++;
        if ((disk.text === undefined ? null : hash(disk.text)) !== base) return { ok: false, current: disk.text === undefined ? null : { id: "d", created: "", text: disk.text, hash: hash(disk.text) } };
        disk.text = text;
        return { ok: true, hash: hash(text) };
      },
    },
  },
}));

const { DictationSaver, dictatedWhen, useKept } = await import("../src/dictation/dictations.ts");

beforeEach(() => {
  disk.text = undefined;
  disk.writes = 0;
  disk.hold = undefined;
});

describe("DictationSaver", () => {
  it("writes the latest text, one write at a time, the ones between skipped", async () => {
    const saver = new DictationSaver("d", null);
    let release!: () => void;
    disk.hold = new Promise((r) => (release = r));
    void saver.save("One.");
    void saver.save("One. Two.");
    void saver.save("One. Two. Three.");
    expect(useKept.getState().state).toBe("keeping");
    release();
    await saver.settled();
    expect(disk.text).toBe("One. Two. Three.");
    expect(disk.writes).toBe(2);
    expect(useKept.getState().state).toBe("kept");
    expect(saver.kept).toBe("One. Two. Three.");
  });

  it("writes over a file changed underneath, with what `merge` keeps", async () => {
    disk.text = "Kept by the phone.";
    const saver = new DictationSaver("d", { id: "d", created: "", text: "Before.", hash: hash("Before.") }, (ours, theirs) => `${theirs} ${ours}`);
    await saver.save("Ours.");
    expect(disk.text).toBe("Kept by the phone. Ours.");
  });
});

describe("dictatedWhen", () => {
  const now = new Date(2026, 10, 29, 9, 0);
  it("says today and yesterday by the time, and earlier by the date", () => {
    expect(dictatedWhen(new Date(2026, 10, 29, 7, 42).toISOString(), now)).toMatch(/^Today, 7:42/);
    expect(dictatedWhen(new Date(2026, 10, 28, 22, 10).toISOString(), now)).toMatch(/^Yesterday, /);
    expect(dictatedWhen(new Date(2026, 10, 23, 8, 0).toISOString(), now)).not.toMatch(/Today|Yesterday|2026/);
    expect(dictatedWhen(new Date(2025, 10, 23, 8, 0).toISOString(), now)).toMatch(/2025/);
  });
});
