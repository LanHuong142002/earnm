import { useCallback, useEffect, useState } from "react";
import { Linking, Text, View } from "react-native";
import { useTranslation } from "react-i18next";

import { getToken } from "../auth/token-store";
import {
  disableCalendarFeed,
  enableCalendarFeed,
  getCalendarFeed,
} from "../lib/api";
import { copyText, type CopyResult } from "../members/inviteCopy";
import { memberErrorKey } from "../members/errors";
import { useTheme } from "../theme/useTheme";
import { Alert } from "../ui/alert";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import {
  calendarFeedLinks,
  parseCalendarFeedState,
  parseCreatedCalendarFeed,
  type CalendarFeedState,
} from "./calendarLinks";

/** Account section: put reminders in the phone calendar through a private subscription link. */
export function CalendarFeedSection() {
  const { t, i18n } = useTranslation();
  const { colors, typography, spacing } = useTheme();
  const [state, setState] = useState<CalendarFeedState | null>(null);
  // The full link is only known right after it is created; the server keeps no copy of the token.
  const [url, setUrl] = useState<string | null>(null);
  const [links, setLinks] = useState<ReturnType<typeof calendarFeedLinks> | null>(null);
  const [busy, setBusy] = useState(false);
  const [copyState, setCopyState] = useState<CopyResult | null>(null);

  const fail = useCallback((error: unknown) => Alert.alert(t(memberErrorKey(error))), [t]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const token = await getToken();
      if (!token) return;
      const next = parseCalendarFeedState(await getCalendarFeed(token));
      if (alive && next) setState(next);
    })().catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  async function turnOn() {
    setBusy(true);
    try {
      const token = await getToken();
      if (!token) return;
      const created = parseCreatedCalendarFeed(await enableCalendarFeed(token));
      if (!created) throw new Error("bad response");
      const next = calendarFeedLinks(process.env.EXPO_PUBLIC_API_URL ?? "", created.path);
      setLinks(next);
      setUrl(next.https);
      setCopyState(null);
      setState({ on: true, createdAt: created.createdAt });
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    try {
      const token = await getToken();
      if (!token) return;
      await disableCalendarFeed(token);
      setLinks(null);
      setUrl(null);
      setCopyState(null);
      setState({ on: false, createdAt: null });
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  }

  function confirmNewLink() {
    Alert.alert(t("calendarFeed.newLinkTitle"), t("calendarFeed.newLinkMessage"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("calendarFeed.newLink"), style: "destructive", onPress: () => void turnOn() },
    ]);
  }

  function confirmOff() {
    Alert.alert(t("calendarFeed.offTitle"), t("calendarFeed.offMessage"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("calendarFeed.turnOff"), style: "destructive", onPress: () => void turnOff() },
    ]);
  }

  async function copy() {
    if (url) setCopyState(await copyText(url, globalThis.navigator));
  }

  const open = (target: string) => void Linking.openURL(target).catch(() => undefined);
  const since =
    state?.createdAt ? new Date(state.createdAt).toLocaleDateString(i18n.language === "vi" ? "vi-VN" : "en-US") : "";

  return (
    <View style={{ gap: spacing[1] }}>
      <Text accessibilityRole="header" style={[typography.sectionTitle, { color: colors.text }]}>
        {t("calendarFeed.title")}
      </Text>
      <Card>
        <View style={{ gap: spacing[2] }}>
          <Text style={[typography.label, { color: colors.textSecondary }]}>{t("calendarFeed.explain")}</Text>
          {state === null ? null : !state.on ? (
            <Button label={t("calendarFeed.turnOn")} onPress={() => void turnOn()} loading={busy} />
          ) : (
            <>
              {url && links ? (
                <>
                  <Text selectable style={[typography.caption, { color: colors.text }]}>{url}</Text>
                  <Text style={[typography.label, { color: colors.textSecondary }]}>
                    {t("calendarFeed.privateNote")}
                  </Text>
                  <Button label={t("calendarFeed.addApple")} onPress={() => open(links.webcal)} />
                  <Button label={t("calendarFeed.addGoogle")} variant="secondary" onPress={() => open(links.google)} />
                  <Button label={t("invites.copy")} variant="secondary" onPress={() => void copy()} />
                  {copyState === "copied" ? (
                    <Text style={[typography.label, { color: colors.textSecondary }]}>{t("invites.copied")}</Text>
                  ) : null}
                  {copyState === "unavailable" ? (
                    <Text style={[typography.label, { color: colors.danger }]}>{t("invites.copyUnavailable")}</Text>
                  ) : null}
                </>
              ) : (
                <Text style={[typography.bodyStrong, { color: colors.text }]}>
                  {t("calendarFeed.onSince", { date: since })}
                </Text>
              )}
              <Button label={t("calendarFeed.newLink")} variant="secondary" onPress={confirmNewLink} loading={busy} />
              <Button label={t("calendarFeed.turnOff")} variant="danger" onPress={confirmOff} loading={busy} />
            </>
          )}
        </View>
      </Card>
    </View>
  );
}
