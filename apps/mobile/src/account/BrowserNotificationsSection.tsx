import { useCallback, useEffect, useState } from "react";
import { Platform, Text, View } from "react-native";
import { useTranslation } from "react-i18next";

import { getToken } from "../auth/token-store";
import { signalSchedule } from "../tasks/reminders/scheduleSignal";
import {
  askBrowserPermission,
  currentWebPushState,
  isSubscribed,
  serverKey,
  setOptedOut,
  subscribeAndRegister,
  unsubscribeAndForget,
} from "../tasks/reminders/webPush";
import type { WebPushState } from "../tasks/reminders/webPushState";
import { useTheme } from "../theme/useTheme";
import { Alert } from "../ui/alert";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";

/** Account section (web only): reminders as browser notifications through Web Push. */
export function BrowserNotificationsSection() {
  const { t } = useTranslation();
  const { colors, typography, spacing } = useTheme();
  const [state, setState] = useState<WebPushState | null>(null);
  // "off" when the server has Web Push switched off, null until known or when the server can't be reached.
  const [key, setKey] = useState<string | "off" | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setState(currentWebPushState());
    setOn(await isSubscribed());
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [k] = await Promise.all([serverKey(), refresh()]);
      if (alive) setKey(k);
    })().catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [refresh]);

  async function turnOn() {
    setBusy(true);
    try {
      const token = await getToken();
      const publicKey = key ?? (await serverKey());
      if (!token || publicKey === null || publicKey === "off") {
        Alert.alert(t("browserNotifications.failed"));
        return;
      }
      if (currentWebPushState() === "default") await askBrowserPermission();
      if (currentWebPushState() === "granted") {
        setOptedOut(false);
        await subscribeAndRegister(token, publicKey);
        signalSchedule();
      }
    } catch {
      Alert.alert(t("browserNotifications.failed"));
    } finally {
      await refresh().catch(() => undefined);
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    try {
      setOptedOut(true);
      await unsubscribeAndForget(await getToken());
      signalSchedule();
    } catch {
      Alert.alert(t("browserNotifications.failed"));
    } finally {
      await refresh().catch(() => undefined);
      setBusy(false);
    }
  }

  if (Platform.OS !== "web" || state === null) return null;

  const body = (key: "needsHomeScreen" | "unsupported" | "serverOff" | "blocked") => (
    <Text style={[typography.label, { color: colors.textSecondary }]}>{t(`browserNotifications.${key}`)}</Text>
  );

  return (
    <View style={{ gap: spacing[1] }}>
      <Text accessibilityRole="header" style={[typography.sectionTitle, { color: colors.text }]}>
        {t("browserNotifications.title")}
      </Text>
      <Card>
        <View style={{ gap: spacing[2] }}>
          <Text style={[typography.label, { color: colors.textSecondary }]}>{t("browserNotifications.explain")}</Text>
          {state === "needs-home-screen" ? (
            body("needsHomeScreen")
          ) : state === "unsupported" ? (
            body("unsupported")
          ) : key === "off" ? (
            body("serverOff")
          ) : state === "denied" ? (
            body("blocked")
          ) : on && state === "granted" ? (
            <>
              <Text style={[typography.bodyStrong, { color: colors.text }]}>{t("browserNotifications.on")}</Text>
              <Button label={t("browserNotifications.turnOff")} variant="danger" onPress={() => void turnOff()} loading={busy} />
            </>
          ) : (
            <Button label={t("browserNotifications.turnOn")} onPress={() => void turnOn()} loading={busy} />
          )}
        </View>
      </Card>
    </View>
  );
}
