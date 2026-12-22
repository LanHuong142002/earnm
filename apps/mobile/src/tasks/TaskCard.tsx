import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated from "react-native-reanimated";
import { useTranslation } from "react-i18next";

import { useTheme } from "../theme/useTheme";
import { Card } from "../ui/Card";
import { PressableScale, usePressScale } from "../ui/PressableScale";
import { formatDue, isOverdue, type DueLanguage } from "./dueDate";
import { LabelChips } from "./LabelChip";
import { resolveLabels } from "./labelDisplay";
import { ProgressCount } from "./ProgressCount";
import { taskProgress } from "./progress";
import type { Label, Task } from "./types";

// Assignee first names shown before "+n".
const NAMES_SHOWN = 3;

// From a StyleSheet, not inline: the web build only understands "box-none" this way.
const styles = StyleSheet.create({
  passThrough: { pointerEvents: "box-none" },
  inert: { pointerEvents: "none" },
});

function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] ?? displayName;
}

/** "An, Binh, Chi +2" */
export function assigneeLine(task: Task, moreLabel: (count: number) => string): string {
  const names = task.assignees.slice(0, NAMES_SHOWN).map((a) => firstName(a.displayName));
  const extra = task.assignees.length - NAMES_SHOWN;
  return extra > 0 ? `${names.join(", ")} ${moreLabel(extra)}` : names.join(", ");
}

export function TaskCard({
  task,
  now,
  labels = [],
  onOpen,
  onChangeStatus,
}: {
  task: Task;
  /** The project's labels; the task's labelIds are looked up here. */
  labels?: readonly Label[];
  now: Date;
  onOpen: () => void;
  onChangeStatus: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { colors, typography, radius, spacing, layout, iconSize } = useTheme();
  const press = usePressScale();
  const lang: DueLanguage = i18n.language === "vi" ? "vi" : "en";
  const done = task.status === "done";
  const overdue = isOverdue(task, now);
  const statusName = t(`tasks.status.${task.status}`);
  const assignees = assigneeLine(task, (count) => t("tasks.moreAssignees", { count }));
  const due = task.dueDate !== null ? formatDue(task.dueDate, task.dueTime, lang, t) : null;

  const taskLabels = resolveLabels(task.labelIds, labels);
  const progress = taskProgress(task);

  const label = [
    t("tasks.cardLabel", { title: task.title, status: statusName }),
    assignees !== "" ? t("tasks.assignedTo", { names: assignees }) : null,
    due !== null ? t(overdue ? "tasks.overdueOn" : "tasks.dueOn", { date: due }) : null,
    taskLabels.length > 0 ? t("tasks.labels.cardA11y", { names: taskLabels.map((l) => l.name).join(", ") }) : null,
    progress !== null ? t("tasks.progressA11y", progress) : null,
  ]
    .filter((part) => part !== null)
    .join(". ");

  // The row's pressable lies behind the content as a sibling of the status control, because on web a button
  // inside a button is invalid HTML. Everything but that control lets presses through to the row.
  return (
    <Animated.View style={press.animated}>
      <Card>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={onOpen}
          onPressIn={press.pressIn}
          onPressOut={press.pressOut}
          accessibilityActions={[{ name: "changeStatus", label: t("tasks.changeStatus") }]}
          onAccessibilityAction={(event) => {
            if (event.nativeEvent.actionName === "changeStatus") onChangeStatus();
          }}
          style={StyleSheet.absoluteFill}
        />
        <View style={[styles.passThrough, { gap: spacing[0] }]}>
          {/* The row's label already says all of this, so screen readers skip the visible text. */}
          <View aria-hidden style={styles.inert}>
            <Text
              style={[
                typography.bodyStrong,
                { color: done ? colors.textSecondary : colors.text, textDecorationLine: done ? "line-through" : "none" },
              ]}
              numberOfLines={2}
            >
              {task.title}
            </Text>
          </View>
          <View style={[styles.passThrough, { flexDirection: "row", alignItems: "center", gap: spacing[1] }]}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={t("tasks.statusPillLabel", { status: statusName })}
              onPress={onChangeStatus}
              style={{ minHeight: layout.controlHeight, justifyContent: "center" }}
            >
              <View
                style={{
                  backgroundColor: colors.tile,
                  borderRadius: radius.pill,
                  paddingVertical: spacing[0],
                  paddingHorizontal: spacing[1],
                }}
              >
                <Text style={[typography.caption, { fontFamily: typography.label.fontFamily, color: colors.accentStrong }]}>
                  {statusName}
                </Text>
              </View>
            </PressableScale>
            {assignees !== "" ? (
              <View aria-hidden style={[styles.inert, { flexShrink: 1 }]}>
                <Text style={[typography.caption, { color: colors.textSecondary }]} numberOfLines={1}>
                  {assignees}
                </Text>
              </View>
            ) : null}
          </View>
          {due !== null ? (
            <View aria-hidden style={[styles.inert, { flexDirection: "row", alignItems: "center", gap: spacing[0] }]}>
              <Ionicons
                name={overdue ? "alert-circle-outline" : "calendar-outline"}
                size={iconSize.sm}
                color={overdue ? colors.danger : colors.textSecondary}
              />
              <Text style={[typography.caption, { color: overdue ? colors.danger : colors.textSecondary, flexShrink: 1 }]}>
                {overdue ? `${t("tasks.overdue")} · ${due}` : due}
              </Text>
            </View>
          ) : null}
          {taskLabels.length > 0 || progress !== null ? (
            <View
              aria-hidden
              style={[styles.inert, { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[1] }]}
            >
              <View style={{ flex: 1 }}>{taskLabels.length > 0 ? <LabelChips labels={taskLabels} /> : null}</View>
              {progress !== null ? <ProgressCount progress={progress} /> : null}
            </View>
          ) : null}
        </View>
      </Card>
    </Animated.View>
  );
}
