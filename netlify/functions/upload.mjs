import { getStore } from "@netlify/blobs";

const MAX = 6 * 1024 * 1024;
const PART_MAX = 3 * 1024 * 1024; // Netlify caps binary requests near 4.5 MB
const TTL = 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const fail = (error, status = 400) => Response.json({ error }, { status });

// Trust the file's bytes, not the client's Content-Type
function sniff(b) {
  const s = b.toString("latin1", 0, 12);
  if (s.startsWith("\x89PNG\r\n\x1a\n")) return ["png", "image/png"];
  if (s.startsWith("\xff\xd8\xff")) return ["jpg", "image/jpeg"];
  if (s.startsWith("GIF87a") || s.startsWith("GIF89a")) return ["gif", "image/gif"];
  if (s.startsWith("RIFF") && s.slice(8) === "WEBP") return ["webp", "image/webp"];
  return null;
}

export default async (req) => {
  if (req.method !== "POST") return fail("Use POST", 405);
  const store = getStore({ name: "images", consistency: "strong" });
  const q = new URL(req.url).searchParams;
  const parts = Number(q.get("parts") || 1);
  let data, id;

  if (parts === 1) {
    // Single request: multipart field "file", or a raw body
    const isForm = req.headers.get("content-type")?.startsWith("multipart/form-data");
    const source = isForm ? (await req.formData()).get("file") : req;
    if (!source?.arrayBuffer) return fail("No file received");
    data = Buffer.from(await source.arrayBuffer());
    id = crypto.randomUUID();
  } else {
    // Chunked: parts are sent in order, the last one assembles the file
    id = q.get("id");
    const part = Number(q.get("part"));
    if (parts !== 2 || !UUID.test(id) || ![0, 1].includes(part)) return fail("Bad chunk");
    const chunk = await req.arrayBuffer();
    if (!chunk.byteLength || chunk.byteLength > PART_MAX) return fail("Bad chunk size", 413);
    if (await store.getMetadata(id)) return fail("ID already used", 409);
    if (part === 0) {
      await store.set(`part-${id}`, chunk, { metadata: { expiresAt: Date.now() + TTL } });
      return Response.json({ received: 0 });
    }
    const first = await store.get(`part-${id}`, { type: "arrayBuffer" });
    if (!first) return fail("First chunk missing", 409);
    data = Buffer.concat([Buffer.from(first), Buffer.from(chunk)]);
    await store.delete(`part-${id}`);
  }

  if (data.length > MAX) return fail("File is over 6 MB", 413);
  const type = sniff(data);
  if (!type) return fail("Only PNG, JPG, WEBP and GIF are accepted", 415);
  const [ext, contentType] = type;

  await store.set(id, new Blob([data]), {
    metadata: { expiresAt: Date.now() + TTL, contentType },
  });
  const origin = new URL(req.url).origin;
  return Response.json({ url: `${origin}/i/${id}.${ext}`, expiresIn: 60 });
};

export const config = { path: "/upload" };
