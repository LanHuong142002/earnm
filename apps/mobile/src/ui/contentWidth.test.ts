import { describe, expect, it } from "vitest";

import { contentWidthStyle, MAX_CONTENT_WIDTH } from "./contentWidth";

describe("contentWidthStyle", () => {
  it("caps and centers on web", () => {
    expect(contentWidthStyle("web")).toEqual({ width: "100%", maxWidth: MAX_CONTENT_WIDTH, alignSelf: "center" });
  });
  it("leaves native layout untouched", () => {
    expect(contentWidthStyle("ios")).toEqual({});
    expect(contentWidthStyle("android")).toEqual({});
  });
});
