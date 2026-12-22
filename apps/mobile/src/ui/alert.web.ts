import { showDialog, type DialogButton, type DialogOptions } from "./dialogQueue";

// react-native-web's Alert.alert is a no-op, so the web shows its own dialog (see DialogHost).
export const Alert = {
  alert(title: string, message?: string, buttons?: DialogButton[], options?: DialogOptions): void {
    showDialog(title, message, buttons, options);
  },
};
