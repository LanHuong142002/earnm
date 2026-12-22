import { describe, expect, it, vi } from "vitest";

import { copyText, inviteCopyText } from "./inviteCopy";

describe("inviteCopyText", () => {
  it("is the code alone when there is no link", () => {
    expect(inviteCopyText("K7QM-R4XP", "")).toBe("K7QM-R4XP");
  });
  it("puts the link on a second line", () => {
    expect(inviteCopyText("K7QM-R4XP", "https://x/i/K7QM-R4XP")).toBe("K7QM-R4XP\nhttps://x/i/K7QM-R4XP");
  });
});

describe("copyText", () => {
  it("copies through the clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    expect(await copyText("abc", { clipboard: { writeText } })).toBe("copied");
    expect(writeText).toHaveBeenCalledWith("abc");
  });
  it("reports unavailable when there is no clipboard", async () => {
    expect(await copyText("abc", {})).toBe("unavailable");
    expect(await copyText("abc", undefined)).toBe("unavailable");
  });
  it("reports unavailable when the clipboard refuses", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    expect(await copyText("abc", { clipboard: { writeText } })).toBe("unavailable");
  });
});
