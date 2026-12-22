// The web stand-in for React Native's Alert: dialogs queue here and DialogHost shows the first one.
export type DialogButton = { text?: string; onPress?: () => void; style?: "default" | "cancel" | "destructive" };
export type DialogOptions = { cancelable?: boolean; onDismiss?: () => void };
export type Dialog = { id: number; title: string; message?: string; buttons: DialogButton[]; options?: DialogOptions };

const DEFAULT_BUTTONS: DialogButton[] = [{ text: "OK" }];

let queue: Dialog[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function showDialog(title: string, message?: string, buttons?: DialogButton[], options?: DialogOptions): void {
  queue.push({ id: nextId++, title, message, buttons: buttons && buttons.length > 0 ? buttons : DEFAULT_BUTTONS, options });
  emit();
}

export function currentDialog(): Dialog | null {
  return queue[0] ?? null;
}

export function subscribeDialogs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Closes the current dialog, then runs the pressed button. */
export function pressButton(index: number): void {
  const dialog = queue[0];
  if (dialog?.options?.cancelable === false) return;
  if (!dialog) return;
  queue = queue.slice(1);
  emit();
  dialog.buttons[index]?.onPress?.();
}

/** Backdrop or Escape: the cancel button if there is one, plus options.onDismiss. */
export function cancelCurrent(): void {
  const dialog = queue[0];
  if (dialog?.options?.cancelable === false) return;
  if (!dialog) return;
  queue = queue.slice(1);
  emit();
  dialog.buttons.find((button) => button.style === "cancel")?.onPress?.();
  dialog.options?.onDismiss?.();
}

export function resetDialogs(): void {
  queue = [];
  emit();
}
