import { afterEach, expect, test, vi } from "vitest";
import { signInWithPasskey } from "./passkey";

afterEach(() => vi.unstubAllGlobals());

/** The person approves with their finger, and the server answers with this error. */
function refusedWith(error: string, PublicKeyCredential: object) {
  const response = { clientDataJSON: new ArrayBuffer(1), authenticatorData: new ArrayBuffer(1), signature: new ArrayBuffer(1), userHandle: null };
  vi.stubGlobal("PublicKeyCredential", PublicKeyCredential);
  vi.stubGlobal("navigator", { credentials: { get: async () => ({ id: "old-key", type: "public-key", response }) } });
  vi.stubGlobal("fetch", async (path: string) =>
    path.endsWith("/options")
      ? new Response(JSON.stringify({ challenge: "AAAA", rpId: "kolla.test" }))
      : new Response(JSON.stringify({ error }), { status: 400 }),
  );
}

test("the device is asked to forget a passkey that the server does not have, and only that one", async () => {
  const signalUnknownCredential = vi.fn(() => Promise.reject(new Error()));
  refusedWith("passkey_failed", { signalUnknownCredential });
  await expect(signInWithPasskey()).rejects.toMatchObject({ code: "passkey_failed" });
  expect(signalUnknownCredential).not.toHaveBeenCalled();
  refusedWith("passkey_unknown", { signalUnknownCredential });
  await expect(signInWithPasskey()).rejects.toMatchObject({ code: "passkey_unknown" });
  expect(signalUnknownCredential).toHaveBeenCalledExactlyOnceWith({ rpId: "kolla.test", credentialId: "old-key" });
});

test("a browser that cannot forget passkeys still says what is wrong", async () => {
  refusedWith("passkey_unknown", {});
  await expect(signInWithPasskey()).rejects.toMatchObject({ code: "passkey_unknown" });
});
