import { Ionicons } from "@expo/vector-icons";
import { View } from "react-native";

import { useTheme } from "../../theme/useTheme";
import { MAX_DAY, dayToInputValue, minDayAttr, minTimeAttr, parseDayInput, parseTimeInput, timeToInputValue } from "../webDateInput";

/**
 * Web day or time field for a reminder: the browser's date or time input. These values can't be
 * cleared (as on the phone), so an empty or invalid input value is ignored and the last one stays.
 * `limitToFuture` keeps a one-off from being set in the past.
 */
export function PickerField({
  kind,
  day,
  time,
  label,
  icon,
  limitToFuture,
  onChangeDay,
  onChangeTime,
  invalid = false,
}: {
  kind: "day" | "time";
  day: string;
  time: string;
  text: string;
  label: string;
  icon: "calendar-outline" | "time-outline";
  limitToFuture: boolean;
  onChangeDay?: (day: string) => void;
  onChangeTime?: (time: string) => void;
  invalid?: boolean;
}) {
  const { colors, layout, radius, spacing, iconSize, scheme } = useTheme();
  const now = new Date();
  const value = kind === "day" ? dayToInputValue(day) : timeToInputValue(time);
  return (
    <View
      style={{
        borderRadius: radius.field,
        borderWidth: 1.5,
        borderColor: invalid ? colors.danger : "transparent",
        backgroundColor: invalid ? colors.dangerBg : colors.field,
        overflow: "hidden",
        minHeight: layout.controlHeight,
        flexDirection: "row",
        alignItems: "center",
        gap: spacing[1],
        paddingHorizontal: spacing[2],
      }}
    >
      <Ionicons name={icon} size={iconSize.sm} color={colors.placeholder} />
      <input
        type={kind === "day" ? "date" : "time"}
        aria-label={label}
        aria-invalid={invalid}
        value={value}
        min={kind === "day" ? minDayAttr(now, limitToFuture) : limitToFuture ? minTimeAttr(day, now) : undefined}
        max={kind === "day" ? MAX_DAY : undefined}
        onChange={(e) => {
          if (kind === "day") {
            const next = parseDayInput(e.target.value);
            if (next !== null) onChangeDay?.(next);
          } else {
            const next = parseTimeInput(e.target.value);
            if (next !== null) onChangeTime?.(next);
          }
        }}
        style={{
          flex: 1,
          minWidth: 0,
          height: layout.controlHeight,
          border: "none",
          outline: "none",
          background: "transparent",
          color: colors.text,
          colorScheme: scheme,
          fontSize: 16,
          fontFamily: "inherit",
        }}
      />
    </View>
  );
}
