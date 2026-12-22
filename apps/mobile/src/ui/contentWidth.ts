/** Forms and content stay at most this wide on a wide screen (web only). */
export const MAX_CONTENT_WIDTH = 600;

type WidthStyle = { width?: "100%"; maxWidth?: number; alignSelf?: "center" };

/** Caps and centers a block on web; on phones (and any narrow screen) the block keeps its full width. */
export function contentWidthStyle(os: string): WidthStyle {
  return os === "web" ? { width: "100%", maxWidth: MAX_CONTENT_WIDTH, alignSelf: "center" } : {};
}
