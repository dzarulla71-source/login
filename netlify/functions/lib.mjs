// Read-only: the shared library for the chat page.
import { getStore } from "@netlify/blobs";

export default async () => {
  const lib = await getStore("secret").get("lib", { type: "stream" });
  return new Response(lib ?? "{}", {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=300" },
  });
};

export const config = { path: "/lib" };
