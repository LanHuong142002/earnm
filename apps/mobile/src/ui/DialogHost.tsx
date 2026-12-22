import { useEffect, useSyncExternalStore } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import { useTranslation } from "react-i18next";

import { useTheme } from "../theme/useTheme";
import { Button } from "./Button";
import { cancelCurrent, currentDialog, pressButton, subscribeDialogs } from "./dialogQueue";

/** Web only: shows the dialog Alert.alert queued, in a themed Modal. */
export function DialogHost() {
  const { t } = useTranslation();
  const { colors, typography, radius, spacing } = useTheme();
  const dialog = useSyncExternalStore(subscribeDialogs, currentDialog, currentDialog);

  useEffect(() => {
    if (!dialog || typeof document === "undefined") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancelCurrent();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [dialog]);

  if (!dialog) return null;
  return (
    <Modal transparent visible animationType="fade" onRequestClose={cancelCurrent}>
      <Pressable
        accessibilityLabel={t("common.cancel")}
        onPress={cancelCurrent}
        style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center", padding: spacing[3] }}
      >
        <Pressable
          accessibilityRole="alert"
          style={{ width: "100%", maxWidth: 400, backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing[3], gap: spacing[2] }}
        >
          <Text style={[typography.sectionTitle, { color: colors.text }]}>{dialog.title}</Text>
          {dialog.message ? <Text style={[typography.body, { color: colors.textSecondary }]}>{dialog.message}</Text> : null}
          <View style={{ gap: spacing[1], marginTop: spacing[1] }}>
            {dialog.buttons.map((button, index) => (
              <Button
                key={index}
                label={button.text ?? t("common.ok", { defaultValue: "OK" })}
                variant={button.style === "destructive" ? "danger" : button.style === "cancel" ? "secondary" : "primary"}
                onPress={() => pressButton(index)}
              />
            ))}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
