import { describe, expect, it } from "vitest";

import { switchLook, SWITCH_THUMB, SWITCH_TRACK_HEIGHT, SWITCH_TRACK_WIDTH } from "./switchLook";

describe("switchLook", () => {
  it("keeps the thumb inside the track", () => {
    expect(SWITCH_THUMB).toBeLessThan(SWITCH_TRACK_HEIGHT);
    const off = switchLook({ value: false });
    const on = switchLook({ value: true });
    expect(off.thumbLeft).toBe((SWITCH_TRACK_HEIGHT - SWITCH_THUMB) / 2);
    expect(on.thumbLeft + SWITCH_THUMB).toBe(SWITCH_TRACK_WIDTH - (SWITCH_TRACK_HEIGHT - SWITCH_THUMB) / 2);
  });
  it("picks the track colour by value, with defaults", () => {
    expect(switchLook({ value: true, trackColor: { true: "#111", false: "#222" } }).track).toBe("#111");
    expect(switchLook({ value: false, trackColor: { true: "#111", false: "#222" } }).track).toBe("#222");
    expect(switchLook({ value: true }).track).toBeTruthy();
    expect(switchLook({ value: false, trackColor: { true: "#111" } }).track).not.toBe("#111");
  });
  it("uses the thumb colour and dims when disabled", () => {
    expect(switchLook({ value: true, thumbColor: "#abc" }).thumb).toBe("#abc");
    expect(switchLook({ value: true }).opacity).toBe(1);
    expect(switchLook({ value: true, disabled: true }).opacity).toBeLessThan(1);
  });
});
