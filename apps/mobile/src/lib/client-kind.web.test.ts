import { expect, it } from "vitest";

import { CLIENT_KIND } from "./client-kind.web";

it("the web build reports client: web", () => {
  expect(CLIENT_KIND).toBe("web");
});
