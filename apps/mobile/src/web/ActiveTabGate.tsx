import type { ReactNode } from "react";

// Phones have no second tab, so there is nothing to gate.
export function ActiveTabGate({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
