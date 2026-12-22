import { Ionicons } from "@expo/vector-icons";
import { type Href, router } from "expo-router";
import { Platform, Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";

import { goBack } from "../navigation/goBack";
import { useTheme } from "../theme/useTheme";

/**
 * Header back control aligned with the screen's content padding. The native one sits
 * about 8pt from the edge, closer than the 20pt gutter the content uses. The swipe-back
 * gesture is unaffected: it belongs to the stack, not to this button.
 *
 * With no history (a reload, or a URL opened directly) it leads to `fallbackHref`, the screen above.
 */
export function HeaderBack({ canGoBack, fallbackHref }: { canGoBack?: boolean; fallbackHref: Href | null }) {
  const { t } = useTranslation();
  const { colors, layout, header, iconSize } = useTheme();
  if (!canGoBack && fallbackHref === null) {
    // On web the title would sit flush against the edge; a spacer gives it the same gutter as the content.
    return Platform.OS === "web" ? <View style={{ width: layout.screenPadding - header.backInset }} /> : null;
  }
  return (
    <Pressable
      onPress={() => goBack(router, fallbackHref ?? "/")}
      accessibilityRole="button"
      accessibilityLabel={t("common.back")}
      style={({ pressed }) => ({
        // The native header already adds some inset; this brings the chevron to the gutter.
        marginLeft: header.backInset,
        minWidth: layout.controlHeight,
        height: layout.controlHeight,
        justifyContent: "center",
        alignItems: "flex-start",
        opacity: pressed ? 0.5 : 1,
      })}
    >
      <Ionicons name="chevron-back" size={iconSize.md} color={colors.accentStrong} />
    </Pressable>
  );
}
