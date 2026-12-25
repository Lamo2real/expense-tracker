/** Text shared to Kolla from another Android app. The service worker keeps it here until someone signed in opens Kolla. */
const SHARED = "kolla-share-v1"; // the same name as in public/sw.js
const TOO_OLD_MS = 10 * 60_000;

/** The text, once. */
export async function takeShared(): Promise<{ title: string; text: string } | null> {
  try {
    const saved = await (await caches.open(SHARED)).match("/share");
    if (!saved) return null;
    await forgetShared();
    const { title, text, at } = (await saved.json()) as { title: string; text: string; at: number };
    return Date.now() - at < TOO_OLD_MS ? { title, text } : null;
  } catch {
    return null; // no storage in this browser
  }
}

export async function forgetShared(): Promise<void> {
  try {
    await caches.delete(SHARED);
  } catch {
    // Nothing was kept.
  }
}
