import type { TFunction } from "i18next";
import { ActionSheetIOS, Platform } from "react-native";
import { Alert } from "../ui/alert";

import { androidStatusChoices } from "./statusChoices";
import { TASK_STATUSES, type TaskStatus } from "./types";

/** One tap on a status pill opens this: an action sheet on iOS, Alert buttons elsewhere (spec R23). */
export function showStatusPicker(t: TFunction, current: TaskStatus, onPick: (status: TaskStatus) => void): void {
  const label = (status: TaskStatus) => `${status === current ? "✓ " : ""}${t(`tasks.status.${status}`)}`;
  if (Platform.OS === "ios") {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: t("tasks.changeStatus"),
        options: [...TASK_STATUSES.map(label), t("common.cancel")],
        cancelButtonIndex: TASK_STATUSES.length,
      },
      (index) => {
        const picked = TASK_STATUSES[index];
        if (picked !== undefined && picked !== current) onPick(picked);
      },
    );
    return;
  }
  // Android shows at most three buttons: the other two statuses and Cancel. Tapping outside or
  // Back dismisses it too.
  Alert.alert(
    t("tasks.changeStatus"),
    t("tasks.statusCurrent", { status: t(`tasks.status.${current}`) }),
    [
      ...androidStatusChoices(current).map((status) => ({
        text: t(`tasks.status.${status}`),
        onPress: () => onPick(status),
      })),
      { text: t("common.cancel"), style: "cancel" as const },
    ],
    { cancelable: true },
  );
}
