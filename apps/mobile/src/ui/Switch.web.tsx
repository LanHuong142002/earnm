import { useState } from "react";
import type { SwitchProps } from "react-native";
import { View } from "react-native";

import { SWITCH_THUMB, SWITCH_TRACK_HEIGHT, SWITCH_TRACK_WIDTH, switchLook } from "./switchLook";

/**
 * The web Switch. react-native-web's own Material switch lets its thumb stick out of the track, so this draws an
 * iOS-like one with Views around a real `<input type="checkbox" role="switch">`, which keeps keyboard and screen
 * reader behaviour. Same props as the phone's Switch.
 */
export function Switch({ value = false, onValueChange, disabled, trackColor, thumbColor, accessibilityLabel, style }: SwitchProps) {
  const [ring, setRing] = useState(false);
  const look = switchLook({ value, disabled, trackColor: trackColor as never, thumbColor: thumbColor as string | undefined });
  return (
    <View
      style={[
        {
          width: SWITCH_TRACK_WIDTH,
          height: SWITCH_TRACK_HEIGHT,
          borderRadius: SWITCH_TRACK_HEIGHT / 2,
          backgroundColor: look.track,
          opacity: look.opacity,
          justifyContent: "center",
          outlineStyle: "solid",
          outlineWidth: ring ? 2 : 0,
          outlineOffset: 2,
          outlineColor: look.track,
          transitionProperty: "background-color",
          transitionDuration: "150ms",
        },
        style,
      ]}
    >
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: (SWITCH_TRACK_HEIGHT - SWITCH_THUMB) / 2,
          left: look.thumbLeft,
          width: SWITCH_THUMB,
          height: SWITCH_THUMB,
          borderRadius: SWITCH_THUMB / 2,
          backgroundColor: look.thumb,
          boxShadow: "0 1px 3px rgba(0,0,0,0.3)",
          transitionProperty: "left",
          transitionDuration: "150ms",
        }}
      />
      <input
        type="checkbox"
        role="switch"
        aria-label={accessibilityLabel}
        checked={value}
        disabled={disabled}
        onChange={() => onValueChange?.(!value)}
        onFocus={(e) => setRing(e.currentTarget.matches(":focus-visible"))}
        onBlur={() => setRing(false)}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: "100%",
          height: "100%",
          margin: 0,
          opacity: 0,
          cursor: disabled ? "default" : "pointer",
        }}
      />
    </View>
  );
}
