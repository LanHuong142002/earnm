import { beforeEach, describe, expect, it, vi } from "vitest";

import { cancelCurrent, currentDialog, pressButton, resetDialogs, showDialog, subscribeDialogs } from "./dialogQueue";

beforeEach(() => resetDialogs());

describe("dialogQueue", () => {
  it("shows a dialog and notifies subscribers", () => {
    const listener = vi.fn();
    subscribeDialogs(listener);
    showDialog("Title", "Message", [{ text: "Cancel", style: "cancel" }]);
    expect(currentDialog()?.title).toBe("Title");
    expect(currentDialog()?.message).toBe("Message");
    expect(listener).toHaveBeenCalled();
  });

  it("closes and calls onPress when a button is pressed", () => {
    const onPress = vi.fn();
    showDialog("Delete?", undefined, [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress }]);
    pressButton(1);
    expect(onPress).toHaveBeenCalledOnce();
    expect(currentDialog()).toBeNull();
  });

  it("cancel calls the cancel button's onPress, not the destructive one", () => {
    const onCancel = vi.fn();
    const onDelete = vi.fn();
    showDialog("Delete?", undefined, [{ text: "Cancel", style: "cancel", onPress: onCancel }, { text: "Delete", style: "destructive", onPress: onDelete }]);
    cancelCurrent();
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onDelete).not.toHaveBeenCalled();
    expect(currentDialog()).toBeNull();
  });

  it("cancel honours options.onDismiss", () => {
    const onDismiss = vi.fn();
    showDialog("Pick", undefined, [{ text: "A" }], { cancelable: true, onDismiss });
    cancelCurrent();
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("cancel does nothing when the dialog is not cancelable", () => {
    const onDismiss = vi.fn();
    const onCancel = vi.fn();
    showDialog("Choose", undefined, [{ text: "No", style: "cancel", onPress: onCancel }, { text: "Yes" }], {
      cancelable: false,
      onDismiss,
    });
    cancelCurrent();
    expect(currentDialog()?.title).toBe("Choose");
    expect(onCancel).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("buttons still work when the dialog is not cancelable", () => {
    const onYes = vi.fn();
    showDialog("Choose", undefined, [{ text: "No", style: "cancel" }, { text: "Yes", onPress: onYes }], {
      cancelable: false,
    });
    pressButton(1);
    expect(currentDialog()).toBeNull();
    expect(onYes).toHaveBeenCalledOnce();
  });

  it("no buttons gives a single OK", () => {
    showDialog("Oops");
    expect(currentDialog()?.buttons).toHaveLength(1);
    pressButton(0);
    expect(currentDialog()).toBeNull();
  });

  it("a second dialog waits for the first", () => {
    showDialog("First");
    showDialog("Second");
    expect(currentDialog()?.title).toBe("First");
    pressButton(0);
    expect(currentDialog()?.title).toBe("Second");
    pressButton(0);
    expect(currentDialog()).toBeNull();
  });
});
