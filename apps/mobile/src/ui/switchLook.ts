/** The look of the web switch: an iOS-like track with the thumb inside it. Pure so it can be tested. */
export const SWITCH_TRACK_WIDTH = 44;
export const SWITCH_TRACK_HEIGHT = 26;
export const SWITCH_THUMB = 22;

const DEFAULT_OFF = "#D1D5DB";
const DEFAULT_ON = "#34C759";
const DEFAULT_THUMB = "#FFFFFF";

export type SwitchLookInput = {
  value: boolean;
  disabled?: boolean;
  trackColor?: { false?: string | null; true?: string | null };
  thumbColor?: string | null;
};

export function switchLook({ value, disabled, trackColor, thumbColor }: SwitchLookInput) {
  const inset = (SWITCH_TRACK_HEIGHT - SWITCH_THUMB) / 2;
  return {
    track: (value ? trackColor?.true : trackColor?.false) ?? (value ? DEFAULT_ON : DEFAULT_OFF),
    thumb: thumbColor ?? DEFAULT_THUMB,
    thumbLeft: value ? SWITCH_TRACK_WIDTH - SWITCH_THUMB - inset : inset,
    opacity: disabled ? 0.5 : 1,
  };
}
