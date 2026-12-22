import { useEffect } from "react";

import { getToken } from "../../auth/token-store";
import { registerPushToken } from "./notifications.web";

/**
 * A browser has no local schedule to keep (the server pushes). Once per app start it refreshes this browser's push
 * subscription when notifications are on (spec R8).
 */
export function NotificationGlue(_props: { onActivityOpened?: (eventIds: string[]) => void } = {}): null {
  useEffect(() => {
    void getToken()
      .then((token) => (token ? registerPushToken(token) : undefined))
      .catch(() => undefined);
  }, []);
  return null;
}
