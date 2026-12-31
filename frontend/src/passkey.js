// Fingerprint, face or security key. The browser does the work, and backend/passkeys.py explains how it works.
// The browser wants bytes and the backend sends text, so this turns one into the other

export const canUsePasskeys = "PublicKeyCredential" in window && !/^[\d.]+$/.test(window.location.hostname);

const toBytes = (text) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (letter) => letter.charCodeAt(0));

const toText = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

const readList = (list = []) => list.map((item) => ({ ...item, id: toBytes(item.id) }));

function writeCredential(credential, fields) {
  const response = Object.fromEntries(
    fields.filter((name) => credential.response[name]).map((name) => [name, toText(credential.response[name])])
  );
  return { credential: { id: credential.id, rawId: toText(credential.rawId), type: credential.type, clientExtensionResults: {}, response } };
}

function explain(problem) {
  if (problem.name === "InvalidStateError") return { error: "This device is in your list already." };
  return { error: "That was stopped, or this device can't do it. Nothing changed." };
}

// A new one for this device. options come from /passkeys/start
export async function makePasskey(options) {
  try {
    const credential = await navigator.credentials.create({
      publicKey: {
        ...options,
        challenge: toBytes(options.challenge),
        user: { ...options.user, id: toBytes(options.user.id) },
        excludeCredentials: readList(options.excludeCredentials),
      },
    });
    return writeCredential(credential, ["clientDataJSON", "attestationObject"]);
  } catch (problem) {
    return explain(problem);
  }
}

// Signs a question of the backend. options come from /passkey/ask
export async function signWithPasskey(options) {
  try {
    const credential = await navigator.credentials.get({
      publicKey: { ...options, challenge: toBytes(options.challenge), allowCredentials: readList(options.allowCredentials) },
    });
    return writeCredential(credential, ["clientDataJSON", "authenticatorData", "signature", "userHandle"]);
  } catch (problem) {
    return explain(problem);
  }
}
