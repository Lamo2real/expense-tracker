import { api, ApiFail } from "./api";
import type { Me } from "./types";

type CredentialJSON = { id: string; type: "public-key"; transports?: AuthenticatorTransport[] };
type CreateOptions = Omit<PublicKeyCredentialCreationOptions, "challenge" | "user" | "excludeCredentials"> & {
  challenge: string;
  user: { id: string; name: string; displayName: string };
  excludeCredentials?: CredentialJSON[];
};
type GetOptions = Omit<PublicKeyCredentialRequestOptions, "challenge" | "allowCredentials"> & {
  challenge: string;
  allowCredentials?: CredentialJSON[];
};

function decode(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
}

function encode(buffer: ArrayBuffer): string {
  const binary = Array.from(new Uint8Array(buffer), (byte) => String.fromCharCode(byte)).join("");
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const decodeIds = (list: CredentialJSON[] = []) => list.map((item) => ({ ...item, id: decode(item.id) }));

/** Opens the browser's own dialog. Closing it throws ApiFail "cancelled". */
async function ask(dialog: Promise<Credential | null>): Promise<PublicKeyCredential> {
  try {
    const credential = await dialog;
    if (credential) return credential as PublicKeyCredential;
  } catch (error) {
    const name = error instanceof DOMException ? error.name : "";
    if (name === "InvalidStateError") throw new ApiFail("passkey_exists", 0);
    if (name !== "NotAllowedError" && name !== "AbortError") throw new ApiFail("passkey_failed", 0);
  }
  throw new ApiFail("cancelled", 0);
}

/** Adds a passkey for the signed-in user. Wrap in `mutate` to refresh `me.has_passkey`. */
export async function createPasskey(): Promise<void> {
  const options = await api.post<CreateOptions>("/api/passkey/options", {});
  const credential = await ask(
    navigator.credentials.create({
      publicKey: {
        ...options,
        challenge: decode(options.challenge),
        user: { ...options.user, id: decode(options.user.id) },
        excludeCredentials: decodeIds(options.excludeCredentials),
      },
    }),
  );
  const response = credential.response as AuthenticatorAttestationResponse;
  await api.post("/api/passkey/verify", {
    id: credential.id,
    rawId: credential.id,
    type: credential.type,
    response: {
      clientDataJSON: encode(response.clientDataJSON),
      attestationObject: encode(response.attestationObject),
      transports: response.getTransports(),
    },
  });
}

/** Asks the device to stop offering a passkey that the server no longer has. Not every browser can. */
function forgetPasskey(rpId: string, credentialId: string) {
  PublicKeyCredential.signalUnknownCredential?.({ rpId, credentialId }).catch(() => {});
}

/** Signs in and sets the cookie. Call `loadState()` afterwards to open the app. */
export async function signInWithPasskey(): Promise<Me> {
  const options = await api.post<GetOptions>("/api/auth/passkey/options", {});
  const credential = await ask(
    navigator.credentials.get({
      publicKey: {
        ...options,
        challenge: decode(options.challenge),
        allowCredentials: decodeIds(options.allowCredentials),
      },
    }),
  );
  const response = credential.response as AuthenticatorAssertionResponse;
  try {
    return await api.signIn<Me>("/api/auth/passkey/verify", {
      id: credential.id,
      rawId: credential.id,
      type: credential.type,
      response: {
        clientDataJSON: encode(response.clientDataJSON),
        authenticatorData: encode(response.authenticatorData),
        signature: encode(response.signature),
        userHandle: response.userHandle && encode(response.userHandle),
      },
    });
  } catch (error) {
    if (error instanceof ApiFail && error.code === "passkey_unknown") forgetPasskey(options.rpId!, credential.id);
    throw error;
  }
}
