import { getStore } from "@netlify/blobs";

const gone = (status) =>
  new Response("File permanently deleted or not found", {
    status,
    headers: { "Cache-Control": "no-store" },
  });

export default async (req) => {
  const url = new URL(req.url);
  const name = url.pathname.split("/").pop();
  const match = name.match(/^([0-9a-f-]{36})\.(png|jpg|jpeg|webp|gif)$/);
  if (!match) return gone(404);
  const id = match[1];

  const store = getStore({ name: "images", consistency: "strong" });
  const entry = await store.getWithMetadata(id, { type: "arrayBuffer" });
  if (!entry) return gone(404);

  if (!(Date.now() <= entry.metadata.expiresAt)) {
    await store.delete(id);
    return gone(410);
  }

  // Streamed so files over the 6 MB buffered-response limit still work
  return new Response(new Blob([entry.data]).stream(), {
    headers: {
      "Content-Type": entry.metadata.contentType,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
};
