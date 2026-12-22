import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_800ExtraBold,
  useFonts,
} from "@expo-google-fonts/plus-jakarta-sans";
import { Stack, usePathname, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useState } from "react";
import { Appearance, Platform } from "react-native";
import { I18nextProvider } from "react-i18next";

import { ActivityProvider, useActivity } from "../activity/ActivityProvider";
import { AuthProvider, useAuth } from "../auth/AuthProvider";
import i18n from "../i18n";
import { IdeasProvider } from "../ideas/IdeasProvider";
import { IngredientsProvider } from "../ingredients/IngredientsProvider";
import { DraftsProvider } from "../drafts/DraftsProvider";
import { ProductsProvider } from "../products/ProductsProvider";
import { ProjectsProvider } from "../projects/ProjectsProvider";
import { asyncStorageStore } from "../sync/asyncStorageStore";
import { NotificationGlue } from "../tasks/reminders/NotificationGlue";
import { TasksProvider } from "../tasks/TasksProvider";
import { readAppearance, schemeOverride } from "../theme/appearance";
import { createReturnTracker, postSignInTarget } from "../navigation/returnTo";
import { DialogHost } from "../ui/DialogHost";
import { ActiveTabGate } from "../web/ActiveTabGate";

void SplashScreen.preventAutoHideAsync();

// The URL the web app was opened at, read before any auth redirect rewrites it.
const launchPath =
  Platform.OS === "web" && typeof window !== "undefined" ? window.location.pathname + window.location.search : null;
// Module-level, not refs: the navigator remounts around sign-in, which would forget a ref.
const returnTracker = createReturnTracker(launchPath);
const webReturn: { wasSignedOut: boolean; pendingTarget: string | null } = { wasSignedOut: false, pendingTarget: null };

function RootNavigator() {
  const { status, profileStatus } = useAuth();
  const { markEventsRead } = useActivity();
  const router = useRouter();

  useEffect(() => {
    if (status !== "loading") SplashScreen.hide();
  }, [status]);

  // Web only: after signing in, open the page the link pointed at (or a clean "/").
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const returnPath = returnTracker(status, profileStatus);
    if (status === "signedOut") webReturn.wasSignedOut = true;
    if (status !== "signedIn" || !webReturn.wasSignedOut) return;
    webReturn.wasSignedOut = false;
    webReturn.pendingTarget = postSignInTarget(returnPath);
  }, [status, profileStatus]);

  // The guard's own redirect lands on "/" (sometimes carrying the old route's params) after sign-in.
  // Wait until it has, then go to the saved page, or to a clean "/".
  const pathname = usePathname();
  useEffect(() => {
    const target = webReturn.pendingTarget;
    if (Platform.OS !== "web" || !target || status !== "signedIn" || pathname !== "/") return;
    webReturn.pendingTarget = null;
    router.replace(target as never);
  }, [pathname, status, router]);

  if (status === "loading") return null;
  return (
    <>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={status === "signedOut"}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        {/* Signed out, "/" (app)/index is guarded off; without redirectTo the router falls back to
            the "(auth)" group, which has no index and shows Unmatched Route. */}
        <Stack.Protected guard={status === "signedIn"} redirectTo="/sign-in">
          <Stack.Screen name="(app)" />
        </Stack.Protected>
      </Stack>
      {/* After the navigator, so a tapped notification has a stack to push onto. */}
      {status === "signedIn" ? <NotificationGlue onActivityOpened={markEventsRead} /> : null}
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_800ExtraBold,
  });

  // It only picks light/dark, so it runs before the active-tab gate: the waiting screen needs the theme. On the web
  // it may move an old localStorage value into IndexedDB (a one-time upgrade step); no data provider mounts until
  // the gate lets this tab through.
  // Apply the saved appearance before the first screen renders (the splash stays up until then).
  const [appearanceReady, setAppearanceReady] = useState(false);
  useEffect(() => {
    let alive = true;
    void readAppearance(asyncStorageStore)
      .then((choice) => Appearance.setColorScheme(schemeOverride(choice)))
      .catch(() => undefined)
      .finally(() => {
        if (alive) setAppearanceReady(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Keep the splash screen up until the fonts and appearance are ready (or failed, so the app still opens).
  if ((!fontsLoaded && !fontError) || !appearanceReady) return null;

  return (
    <I18nextProvider i18n={i18n}>
      <ActiveTabGate>
        <AuthProvider>
          <ActivityProvider>
            <ProjectsProvider>
              <TasksProvider>
                <IdeasProvider>
                  <IngredientsProvider>
                    <ProductsProvider>
                      <DraftsProvider>
                        <RootNavigator />
                        <DialogHost />
                      </DraftsProvider>
                    </ProductsProvider>
                  </IngredientsProvider>
                </IdeasProvider>
              </TasksProvider>
            </ProjectsProvider>
          </ActivityProvider>
        </AuthProvider>
      </ActiveTabGate>
    </I18nextProvider>
  );
}
