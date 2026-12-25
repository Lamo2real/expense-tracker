/** Text shared to Kolla from another Android app. The service worker keeps it here until someone signed in opens Kolla. */
const SHARED = "kolla-share-v1"; // the same name as in public/sw.js
const TOO_OLD_MS = 10 * 60_000;

/** The text. It stays until `forgetShared`, so that it is not lost when the form cannot open or the sign-in has ended. */
export async function readShared(): Promise<{ title: string; text: string } | null> {
  try {
    const saved = await (await caches.open(SHARED)).match("/share");
    if (!saved) return null;
    const { title, text, at } = (await saved.json()) as { title: string; text: string; at: number };
    if (Date.now() - at < TOO_OLD_MS) return { title, text };
    await forgetShared();
    return null;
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
