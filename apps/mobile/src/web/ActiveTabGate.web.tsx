import { useEffect, useRef, useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";

import { getLanguageChoice } from "../auth/token-store";
import { applyLanguage, resolveLanguage } from "../i18n";
import { useTheme } from "../theme/useTheme";
import { Button } from "../ui/Button";
import { Screen } from "../ui/Screen";
import { contentWidthStyle } from "../ui/contentWidth";
import { freezeWebStore } from "../sync/asyncStorageStore.web";
import { createActiveTab, type ActiveTabState, type LockManagerLike } from "./activeTab";

// Only one browser tab runs the app, so two tabs can't overwrite each other's saved data.
export function ActiveTabGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ActiveTabState>("checking");
  const tab = useRef<ReturnType<typeof createActiveTab> | null>(null);

  useEffect(() => {
    const locks = typeof navigator !== "undefined" ? (navigator.locks as unknown as LockManagerLike | undefined) : undefined;
    const created = createActiveTab({ locks, reload: () => {
        // Another tab took over: stop this tab's saving at once, so nothing it still has queued overwrites
        // what the new tab loaded, then reload into the waiting screen.
        freezeWebStore();
        window.location.reload();
      } });
    tab.current = created;
    created.start(setState);
    return () => created.stop();
  }, []);

  // A waiting tab never mounts AuthProvider, which applies the saved language: apply it here (a read only).
  useEffect(() => {
    if (state !== "waiting") return;
    void getLanguageChoice()
      .then((choice) => applyLanguage(resolveLanguage(choice)))
      .catch(() => undefined);
  }, [state]);

  if (state === "checking") return null;
  if (state === "active") return <>{children}</>;
  return <WaitingScreen onUseHere={() => tab.current?.takeOver()} />;
}

function WaitingScreen({ onUseHere }: { onUseHere: () => void }) {
  const { t } = useTranslation();
  const { typography, colors, spacing } = useTheme();
  return (
    <Screen>
      <View style={[contentWidthStyle("web"), { flexGrow: 1, justifyContent: "center", gap: spacing[3] }]}>
        <Text accessibilityRole="header" style={[typography.screenTitle, { color: colors.text }]}>
          {t("activeTab.title")}
        </Text>
        <Text style={[typography.body, { color: colors.textSecondary }]}>{t("activeTab.body")}</Text>
        <Button label={t("activeTab.useHere")} onPress={onUseHere} />
      </View>
    </Screen>
  );
}
