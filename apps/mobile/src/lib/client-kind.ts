// Which client is calling the API. The server caps a web session at 30 days. This native file
// stays free of react-native so tests can import api.ts; Metro picks client-kind.web.ts on web.
export type ClientKind = "web" | "app";
export const CLIENT_KIND: ClientKind = "app";
