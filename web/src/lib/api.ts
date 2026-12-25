/** `code` is the backend's stable error code, or "offline" when the server could not be reached. */
export class ApiFail extends Error {
  constructor(readonly code: string, readonly status: number) {
    super(code);
    this.name = "ApiFail";
  }
}

let signedOut = () => {};
/** The store registers here, so that a 401 on any call clears the saved data. */
export function onSignedOut(handler: () => void) {
  signedOut = handler;
}

let signIns = 0;
/** The store calls this at every sign-in, so that a late 401 meant for the sign-in before does not end the new one. */
export function newSignIn() {
  signIns++;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Made once per form and sent with it, so that a second try after a lost answer is not a second cost. */
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, "0")).join("");

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const signIn = signIns;
  const init: RequestInit = { method, signal: AbortSignal.timeout(20_000) };
  if (method !== "GET") {
    const payload = body === undefined ? "" : JSON.stringify(body);
    // CloudFront signs requests to the Lambda URL and needs the hash of the exact body.
    init.headers = { "content-type": "application/json", "x-amz-content-sha256": await sha256Hex(payload) };
    if (payload) init.body = payload;
  }

  let response: Response;
  let text: string;
  try {
    response = await fetch(path, init);
    text = await response.text();
  } catch {
    throw new ApiFail("offline", 0);
  }

  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    throw new ApiFail("server_error", response.status);
  }
  if (!response.ok) {
    if (response.status === 401 && signIn === signIns) signedOut();
    throw new ApiFail((data as { error?: string } | undefined)?.error ?? "server_error", response.status);
  }
  return data as T;
}

const underWay = new Set<Promise<unknown>>();

function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const work = request<T>(method, path, body);
  const done = () => underWay.delete(work);
  underWay.add(work);
  work.then(done, done);
  return work;
}

export const api = {
  get: <T>(path: string) => call<T>("GET", path),
  post: <T>(path: string, body?: unknown) => call<T>("POST", path, body),
  put: <T>(path: string, body?: unknown) => call<T>("PUT", path, body),
  del: <T>(path: string, body?: unknown) => call<T>("DELETE", path, body),
  /**
   * A post that signs someone in. It waits for the calls already under way: a late answer can carry renewed cookies
   * for whoever was here before, and they would replace the new ones.
   */
  signIn: async <T>(path: string, body: unknown) => {
    while (underWay.size > 0) await Promise.allSettled(underWay);
    return call<T>("POST", path, body);
  },
};
