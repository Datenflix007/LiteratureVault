// Verbindung zum lokalen Server.
const local = typeof location !== "undefined" && /^https?:$/.test(location.protocol) && ["localhost", "127.0.0.1"].includes(location.hostname);
export const BASE = local ? "" : "http://localhost:8765";

export class VaultError extends Error {
  constructor(message, details = {}) { super(message); Object.assign(this, details); }
}

export async function api(path, { method = "GET", body, raw, signal } = {}) {
  let response;
  try {
    response = await fetch(BASE + path, { method, signal, headers: body === undefined && raw === undefined ? {} : { "Content-Type": "application/json; charset=utf-8" }, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new VaultError("Der lokale Server antwortet nicht. Läuft LiteratureVault noch?", { code: "offline" });
  }
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { throw new VaultError("Der lokale Server hat unerwartet geantwortet (HTTP " + response.status + ")."); }
  if (!response.ok) throw new VaultError(data?.error || "Die Anfrage ist fehlgeschlagen.", { status: response.status, ...data });
  return data;
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Text einer freigegebenen Archivadresse. `gap` schont den Server zwischen zwei Abrufen. */
export async function vaultFetch(url, { signal, refresh = false, gap = 0 } = {}) {
  let response;
  try {
    response = await fetch(BASE + "/api/fetch", { method: "POST", signal, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ url, refresh }) });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new VaultError("Der lokale Server antwortet nicht. Läuft LiteratureVault noch?", { code: "offline" });
  }
  const text = await response.text();
  if (!response.ok) {
    let data = {};
    try { data = JSON.parse(text); } catch { /* kein JSON */ }
    throw new VaultError(data.error || "Die Quelle ist nicht erreichbar.", { status: response.status, ...data });
  }
  if (gap && response.headers.get("X-Vault-Cache") !== "hit") await pause(gap);
  return text;
}

export async function vaultJson(url, options) {
  const text = await vaultFetch(url, options);
  try { return JSON.parse(text); } catch { throw new VaultError("Die Quelle hat keine lesbaren Daten geliefert."); }
}
