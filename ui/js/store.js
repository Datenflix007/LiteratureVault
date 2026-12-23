// Gemeinsamer Zustand und Projektdokumente.
import { api } from "./net.js";
import { fromZotero } from "./cite.js";

export const state = { projects: [], archived: [], trash: [], providers: [], zotero: { available: false, checked: false }, status: null, update: null };
const listeners = new Set();
export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const changed = (what) => listeners.forEach((fn) => fn(what));

export const allProjects = () => [...state.projects, ...state.archived];
export const projectById = (id) => allProjects().find((p) => p.id === id) || null;

export async function loadProjects() {
  [state.projects, state.archived] = await Promise.all([api("/api/projects"), api("/api/projects?scope=archived")]);
  changed("projects");
}
export async function patchProject(id, body) {
  const updated = await api("/api/projects/" + id, { method: "PATCH", body });
  for (const list of [state.projects, state.archived]) { const i = list.findIndex((p) => p.id === id); if (i >= 0) list[i] = updated; }
  return updated;
}
export async function loadZotero() {
  try { state.zotero = { ...(await api("/api/zotero/status")), checked: true }; } catch (error) { state.zotero = { available: false, checked: true, message: error.message }; }
  changed("zotero");
}

/** Ein JSON-Dokument im synchronisierten Ordner mit automatischem Speichern. */
class VaultDocument {
  constructor(scope, name, empty, merge) { Object.assign(this, { path: "/api/dokumente/" + scope + "/" + name, empty, merge, revision: "", data: null, timer: 0, running: null, dirty: false, state: "geladen" }); this.watchers = new Set(); }
  async load() { if (!this.data) await (this.loading ??= this.reload().finally(() => { this.loading = null; })); return this; }
  async reload() { const r = await api(this.path); this.revision = r.revision; this.data = r.data || this.empty(); this.dirty = false; }
  watch(fn) { this.watchers.add(fn); return () => this.watchers.delete(fn); }
  tell(status, error) { this.state = status; this.watchers.forEach((fn) => fn(status, error)); }
  touch(delay = 700) { this.dirty = true; this.tell("ungespeichert"); clearTimeout(this.timer); this.timer = setTimeout(() => this.flush().catch(() => {}), delay); }
  async flush() {
    clearTimeout(this.timer);
    if (this.running) await this.running.catch(() => {});
    if (!this.dirty) return;
    this.running = this.save();
    try { await this.running; } finally { this.running = null; }
  }
  async save(force = false) {
    this.dirty = false;
    this.tell("speichert");
    try {
      const r = await api(this.path + "?basis=" + this.revision + (force ? "&sichern=1" : ""), { method: "PATCH", raw: JSON.stringify(this.data) });
      this.revision = r.revision;
      this.tell(this.dirty ? "ungespeichert" : "gespeichert");
    } catch (error) {
      this.dirty = true;
      if (error.code === "conflict") {
        this.revision = error.revision;
        if (this.merge) { this.data = this.merge(error.data || this.empty(), this.data); return this.save(); }
        this.theirs = error.data;
        this.tell("konflikt", error);
        throw error;
      }
      this.tell("fehler", error);
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.flush().catch(() => {}), 8000);
      throw error;
    }
  }
}

const documents = new Map();
export function vaultDocument(scope, name) {
  const key = scope + "/" + name;
  if (!documents.has(key)) documents.set(key, new VaultDocument(scope, name, { handapparat: () => ({ items: [], persons: [], removed: [] }), text: () => ({}), werke: () => ({ lists: [] }), personen: () => ({ people: [], removed: [] }), vorlagen: () => ({}), ki: () => ({}) }[name], { handapparat: mergeMaterial, personen: mergePeople }[name] || null));
  return documents.get(key);
}
export const openDocuments = () => [...documents.values()].filter((d) => d.dirty || d.running);
export const forgetDocuments = (scope) => { for (const key of documents.keys()) if (key.startsWith(scope + "/")) documents.delete(key); };

/** Zwei Stände des Handapparats zusammenführen; je Eintrag gilt die jüngere Änderung. */
export function mergeMaterial(theirs, mine) {
  const removed = [...new Set([...(theirs.removed || []), ...(mine.removed || [])])].slice(-400);
  const items = new Map((theirs.items || []).map((i) => [i.id, i]));
  for (const item of mine.items || []) { const other = items.get(item.id); if (!other || (item.changedAt || "") >= (other.changedAt || "")) items.set(item.id, item); }
  const persons = new Map([...(theirs.persons || []), ...(mine.persons || [])].map((p) => [p.firstName + "|" + p.lastName, p]));
  return { items: [...items.values()].filter((i) => !removed.includes(i.id)), persons: [...persons.values()].slice(-12), removed };
}

/** Dasselbe für Personen: je Person gilt die jüngere Änderung. */
export function mergePeople(theirs, mine) {
  const removed = [...new Set([...(theirs.removed || []), ...(mine.removed || [])])].filter((id) => !(mine.people || []).some((p) => p.id === id)).slice(-200);
  const people = new Map((theirs.people || []).map((p) => [p.id, p]));
  for (const p of mine.people || []) { const other = people.get(p.id); if (!other || (p.changedAt || "") >= (other.changedAt || "")) people.set(p.id, p); }
  return { people: [...people.values()].filter((p) => !removed.includes(p.id)), removed, places: { ...(theirs.places || {}), ...(mine.places || {}) } };
}

const zoteroCache = new Map();
/** Titel aus den Zotero-Sammlungen des Projekts. Ohne Zotero: zuletzt bekannter Stand. */
export async function loadZoteroItems(projectId, force = false) {
  const cached = zoteroCache.get(projectId);
  if (cached && !force && Date.now() - cached.at < 30000) return cached.items;
  try {
    const items = (await api("/api/zotero/zitierbar?projekt=" + projectId)).map(fromZotero);
    zoteroCache.set(projectId, { at: Date.now(), items, live: true });
    return items;
  } catch {
    const items = cached?.items || (projectById(projectId)?.references || []).map((r) => ({
      id: "z:" + r.zoteroKey, zoteroKey: r.zoteroKey, kind: r.kind, type: "book", title: r.title, shortTitle: "", authors: String(r.creators || "").split(/;\s*/).filter(Boolean).map((n) => (n.includes(",") ? n : n.replace(/^(\S+)\s+(.+)$/, "$1, $2"))), year: r.year, doi: r.doi, url: r.url, note: r.note, status: "geprueft", partial: true
    }));
    zoteroCache.set(projectId, { at: Date.now(), items, live: false });
    return items;
  }
}

/** Handapparat = Zotero-Titel plus übernommene Funde. Die Kennung bleibt stabil, auch nach dem Ablegen in Zotero. */
export function combineMaterial(entries, zoteroItems) {
  const byKey = new Map(zoteroItems.map((z) => [z.zoteroKey, z]));
  const own = entries.map((entry) => {
    const z = entry.zoteroKey && byKey.get(entry.zoteroKey);
    if (!z) return entry;
    byKey.delete(entry.zoteroKey);
    return { ...entry, ...(z.partial ? {} : z), id: entry.id, kind: entry.kind, note: entry.note, status: entry.status, provenance: entry.provenance, person: entry.person, archive: z.archive?.reference ? { ...entry.archive, ...z.archive, collection: "" } : entry.archive, inZotero: true };
  });
  return [...own, ...[...byKey.values()].map((z) => ({ ...z, inZotero: true }))];
}

export async function loadMaterial(projectId, force = false) {
  const scope = projectId || "allgemein";
  const doc = await vaultDocument(scope, "handapparat").load();
  return combineMaterial(doc.data.items, projectId ? await loadZoteroItems(projectId, force) : []);
}

export async function addMaterial(projectId, items) {
  const doc = await vaultDocument(projectId || "allgemein", "handapparat").load();
  const known = new Set(doc.data.items.map((i) => i.id)), now = new Date().toISOString();
  const fresh = items.filter((i) => !known.has(i.id)).map((i) => {
    const entry = { status: "offen", note: "", ...i, addedAt: now, changedAt: now };
    // NARA untersagt das Speichern von Inhalten der Katalog-API: nur Kennung und Link behalten.
    if (i.linkOnly) Object.assign(entry, { title: "Datensatz im NARA Catalog (" + i.archive.reference + ")", details: [], archive: { ...i.archive, collection: "" }, date: "", year: "" });
    return entry;
  });
  doc.data.items.push(...fresh);
  doc.data.removed = (doc.data.removed || []).filter((id) => !fresh.some((f) => f.id === id));
  doc.touch(50);
  await doc.flush();
  changed("material");
  return fresh;
}
export async function updateMaterial(projectId, item, fields) {
  const doc = await vaultDocument(projectId || "allgemein", "handapparat").load();
  let entry = doc.data.items.find((i) => i.id === item.id);
  if (!entry) { const { inZotero, partial, ...rest } = item; entry = { ...rest }; doc.data.items.push(entry); }
  Object.assign(entry, fields, { changedAt: new Date().toISOString() });
  doc.touch(300);
  changed("material");
  return entry;
}
export async function removeMaterial(projectId, id) {
  const doc = await vaultDocument(projectId || "allgemein", "handapparat").load();
  doc.data.items = doc.data.items.filter((i) => i.id !== id);
  doc.data.removed = [...(doc.data.removed || []), id].slice(-400);
  doc.touch(50);
  changed("material");
}
