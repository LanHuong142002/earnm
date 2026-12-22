export type CopyResult = "copied" | "unavailable";

type ClipboardHost = { clipboard?: { writeText: (text: string) => Promise<void> } } | undefined;

/** What the Copy button puts on the clipboard: the code, then the link on its own line when there is one. */
export function inviteCopyText(code: string, link: string): string {
  return link ? `${code}\n${link}` : code;
}

/** Copies on the web; "unavailable" when there is no clipboard or the browser refuses, so the screen can say so. */
export async function copyText(text: string, host: ClipboardHost): Promise<CopyResult> {
  if (!host?.clipboard) return "unavailable";
  try {
    await host.clipboard.writeText(text);
    return "copied";
  } catch {
    return "unavailable";
  }
}
