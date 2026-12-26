import { getStore } from "@netlify/blobs";

// Deletes expired files that nobody requested again
export default async () => {
  const store = getStore({ name: "images", consistency: "strong" });
  const { blobs } = await store.list();
  await Promise.all(
    blobs.map(async ({ key }) => {
      const info = await store.getMetadata(key);
      if (info && Date.now() > info.metadata.expiresAt) await store.delete(key);
    })
  );
};

export const config = { schedule: "* * * * *" };
