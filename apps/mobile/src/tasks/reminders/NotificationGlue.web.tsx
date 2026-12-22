/** Nothing in a browser schedules or reacts to device notifications (spec R5). */
export function NotificationGlue(_props: { onActivityOpened?: (eventIds: string[]) => void } = {}): null {
  return null;
}
