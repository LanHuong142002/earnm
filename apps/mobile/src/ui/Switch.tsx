import { Platform, Switch as RNSwitch, type SwitchProps } from "react-native";

/**
 * The platform Switch. On web react-native-web draws the "on" thumb from `activeThumbColor` and ignores
 * `thumbColor` then (it stayed the default teal), so the themed thumb is passed there too. Native props are unchanged.
 */
export function Switch(props: SwitchProps) {
  const webProps = Platform.OS === "web" && props.thumbColor ? { activeThumbColor: props.thumbColor } : {};
  return <RNSwitch {...props} {...webProps} />;
}
