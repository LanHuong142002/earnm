export type ActiveTabState = "checking" | "active" | "waiting";

export const LOCK_NAME = "earnm-app";

// The slice of navigator.locks this module uses, so tests can inject a fake.
export type LockManagerLike = {
  request(name: string, callback: (lock: unknown) => unknown): Promise<unknown>;
  request(
    name: string,
    options: { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal },
    callback: (lock: unknown) => unknown,
  ): Promise<unknown>;
};

const isAbort = (e: unknown) => typeof e === "object" && e !== null && (e as { name?: string }).name === "AbortError";

/**
 * One active tab per browser profile. The tab holding the Web Lock runs the app; others wait.
 * With no Web Locks the tab is simply active.
 */
export function createActiveTab({ locks, reload }: { locks: LockManagerLike | undefined; reload: () => void }) {
  let onChange: (state: ActiveTabState) => void = () => {};
  let stopped = false;
  let queued: AbortController | null = null;
  let release: (() => void) | null = null;

  const set = (state: ActiveTabState) => {
    if (!stopped) onChange(state);
  };

  // Hold the lock until stop(), or until another tab steals it (the request then rejects with AbortError).
  const hold = (steal: boolean, lockedIn?: AbortSignal) => {
    if (!locks) return;
    const holding = new Promise<void>((resolve) => {
      release = resolve;
    });
    const options = steal ? { steal: true } : lockedIn ? { signal: lockedIn } : {};
    locks
      .request(LOCK_NAME, options, () => {
        set("active");
        return holding;
      })
      .catch((e) => {
        if (stopped) return;
        if (isAbort(e) && !lockedIn?.aborted) reload();
      });
  };

  return {
    start(listener: (state: ActiveTabState) => void) {
      onChange = listener;
      if (!locks) {
        set("active");
        return;
      }
      void locks
        .request(LOCK_NAME, { ifAvailable: true }, (lock) => {
          if (lock) {
            set("active");
            return new Promise<void>((resolve) => {
              release = resolve;
            });
          }
          set("waiting");
          queued = new AbortController();
          hold(false, queued.signal);
          return undefined;
        })
        .catch((e) => {
          if (stopped) return;
          if (isAbort(e)) reload();
        });
    },
    takeOver() {
      if (!locks || stopped) return;
      queued?.abort();
      queued = null;
      hold(true);
    },
    stop() {
      stopped = true;
      queued?.abort();
      queued = null;
      release?.();
    },
  };
}
