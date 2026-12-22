import { Ionicons } from "@expo/vector-icons";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";

import { useTheme } from "../theme/useTheme";
import { ErrorText } from "../ui/ErrorText";
import { PressableScale } from "../ui/PressableScale";
import { canAddTime } from "./dueRules";
import { MAX_DAY, dayToInputValue, minDayAttr, minTimeAttr, parseDayInput, parseTimeInput, timeToInputValue } from "./webDateInput";

/**
 * Web due date: the browser's date and time inputs. Clearing the day clears the time; a cleared or
 * invalid input value counts as cleared, as on the phone.
 */
export function DueField({
  dueDate,
  dueTime,
  onChangeDay,
  onChangeTime,
  dateError,
  timeError,
  disabled = false,
}: {
  dueDate: string | null;
  dueTime: string | null;
  onChangeDay: (day: string | null) => void;
  onChangeTime: (time: string | null) => void;
  dateError?: string | null;
  timeError?: string | null;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const { colors, typography, layout, radius, spacing, iconSize, scheme } = useTheme();
  const now = new Date();

  function field(opts: {
    kind: "day" | "time";
    icon: "calendar-outline" | "time-outline";
    label: string;
    invalid: boolean;
    value: string;
    onChange: (value: string) => void;
    onClear: (() => void) | null;
    clearLabel: string;
    min?: string;
    max?: string;
  }) {
    return (
      <View
        style={{
          borderRadius: radius.field,
          borderWidth: 1.5,
          borderColor: opts.invalid ? colors.danger : "transparent",
          backgroundColor: opts.invalid ? colors.dangerBg : colors.field,
          overflow: "hidden",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", minHeight: layout.controlHeight, paddingLeft: spacing[2], gap: spacing[1] }}>
          <Ionicons name={opts.icon} size={iconSize.sm} color={colors.placeholder} />
          <input
            type={opts.kind === "day" ? "date" : "time"}
            aria-label={opts.label}
            aria-invalid={opts.invalid}
            value={opts.value}
            min={opts.min}
            max={opts.max}
            disabled={disabled}
            onChange={(e) => opts.onChange(e.target.value)}
            style={{
              flex: 1,
              minWidth: 0,
              height: layout.controlHeight,
              border: "none",
              outline: "none",
              background: "transparent",
              color: opts.value !== "" ? colors.text : colors.placeholder,
              colorScheme: scheme,
              fontSize: 16,
              fontFamily: "inherit",
            }}
          />
          {opts.onClear ? (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={opts.clearLabel}
              disabled={disabled}
              onPress={opts.onClear}
              style={{ width: layout.controlHeight, height: layout.controlHeight, alignItems: "center", justifyContent: "center" }}
            >
              <Ionicons name="close" size={iconSize.md} color={colors.textSecondary} />
            </PressableScale>
          ) : null}
        </View>
      </View>
    );
  }

  return (
    <View style={{ gap: spacing[0] }}>
      <Text style={[typography.label, { color: colors.text }]}>{t("tasks.dueLabel")}</Text>
      {field({
        kind: "day",
        icon: "calendar-outline",
        label: t("tasks.dueDayPick"),
        invalid: !!dateError,
        value: dayToInputValue(dueDate),
        // The browser reports "" for a cleared or half-typed date: that clears the day (and its time).
        onChange: (v) => onChangeDay(parseDayInput(v)),
        onClear: dueDate !== null ? () => onChangeDay(null) : null,
        clearLabel: t("tasks.dueClearDay"),
        min: minDayAttr(now, true),
        max: MAX_DAY,
      })}
      {dateError ? <ErrorText message={dateError} /> : null}
      {dueDate !== null && (dueTime !== null || canAddTime(dueDate, now))
        ? field({
            kind: "time",
            icon: "time-outline",
            label: t("tasks.dueTimeAdd"),
            invalid: !!timeError,
            value: timeToInputValue(dueTime),
            onChange: (v) => onChangeTime(parseTimeInput(v)),
            onClear: dueTime !== null ? () => onChangeTime(null) : null,
            clearLabel: t("tasks.dueClearTime"),
            min: minTimeAttr(dueDate, now),
          })
        : null}
      {timeError ? <ErrorText message={timeError} /> : null}
    </View>
  );
}

