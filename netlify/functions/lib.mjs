// Read-only: the shared library for the chat page.
import { getStore } from "@netlify/blobs";

export default async () => {
  const lib = (await getStore("secret").get("lib", { type: "json" })) ?? {};
  return Response.json(lib, { headers: { "Cache-Control": "public, max-age=300" } });
};

export const config = { path: "/lib" };
