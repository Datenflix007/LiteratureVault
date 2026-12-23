// Auswahl der Quellen: ein Suchraum mit einem Klick, Feinheiten darunter ausklappbar.
import { $, esc, href } from "./ui.js";

const read = (key) => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ohne Speicher gilt die Wahl bis zum Neuladen */ } };
const memory = new Map();

/** Aktive Quellen. Ohne eigene Wahl gilt der erste Suchraum; verschwundene Quellen fallen heraus. */
export function pickSources(items, presets, wish = {}) {
  const usable = items.filter((i) => i.enabled !== false);
  if (wish.preset === "eigene" && wish.own?.length) { const own = new Set(wish.own), list = usable.filter((i) => own.has(i.id)); if (list.length) return { preset: "eigene", list }; }
  const preset = presets.find((p) => p.id === wish.preset) || presets[0];
  return { preset: preset.id, list: usable.filter(preset.has) };
}

/** `items()`: Quellen mit id, name, about, group. `presets`: [{ id, name, hint, has(item) }]. */
export function chooser(root, { key, items, presets, groups, unit = ["Katalog", "Kataloge"], onChange = () => {}, locked = () => [] }) {
  const stored = "vault.suchraum." + key;
  const state = () => { if (!memory.has(stored)) memory.set(stored, { wish: read(stored), open: false, filter: "" }); return memory.get(stored); };
  const s = state(), save = (wish) => { s.wish = wish; write(stored, wish); };
  const now = () => pickSources(items(), presets, s.wish);
  const count = (n) => n + " " + (n === 1 ? unit[0] : unit[1]);

  const paint = () => {
    const all = items().filter((i) => i.enabled !== false), { preset, list } = now(), on = new Set(list.map((i) => i.id)), focus = document.activeElement, at = root.contains(focus) && (focus.dataset.preset ? '[data-preset="' + focus.dataset.preset + '"]' : focus.dataset.pickId ? '[data-pick-id="' + focus.dataset.pickId + '"]' : focus.matches?.("[data-tune]") ? "[data-tune]" : focus.dataset.whole ? '[data-whole="' + focus.dataset.whole + '"]' : ""), cursor = focus?.name === "find" && root.contains(focus) ? focus.selectionStart : null;
    if (!all.length) { root.innerHTML = '<p class="soft">Quellen werden geladen</p>'; return; }
    const q = s.filter.trim().toLowerCase(), hit = (i) => !q || (i.name + " " + (i.about || "")).toLowerCase().includes(q);
    root.innerHTML = '<div class="spaces" role="group" aria-label="Suchraum">' + presets.map((p) => '<button type="button" data-preset="' + p.id + '" aria-pressed="' + (preset === p.id) + '" title="' + esc(p.hint || "") + '">' + esc(p.name) + " <small>" + all.filter(p.has).length + "</small></button>").join("") + (preset === "eigene" ? '<button type="button" data-preset="eigene" aria-pressed="true">Eigene Auswahl <small>' + list.length + "</small></button>" : "") + '<button type="button" class="tune" data-tune aria-expanded="' + s.open + '">' + (s.open ? "Fertig" : "Anpassen") + "</button></div>" +
      (s.open ? '<div class="tuner"><div class="tuner-head"><input name="find" type="search" value="' + esc(s.filter) + '" placeholder="Quelle suchen, etwa Weimar oder Kunst" aria-label="Quelle suchen"><span>' + count(list.length) + " ausgewählt</span></div>" +
        groups.map((g) => { const mine = all.filter((i) => i.group === g && hit(i)); if (!mine.length) return ""; const full = mine.every((i) => on.has(i.id)); return '<section><header><h3>' + esc(g) + '</h3><button type="button" class="link" data-whole="' + esc(g) + '">' + (full ? "Alle abwählen" : "Alle wählen") + '</button></header><div class="toggles">' + mine.map((i) => '<button type="button" data-pick-id="' + esc(i.id) + '" aria-pressed="' + on.has(i.id) + '"><strong>' + esc(i.name) + "</strong>" + (i.about ? "<small>" + esc(i.about) + "</small>" : "") + "</button>").join("") + "</div></section>"; }).join("") +
        (all.some(hit) ? "" : '<p class="soft">Keine Quelle heißt so.</p>') + (locked().length && !q ? '<p class="soft locked">Mit eigenem Zugang: ' + locked().map((i) => '<a target="_blank" rel="noreferrer" href="' + href(i.searchUrl) + '" title="' + esc(i.message || "") + '">' + esc(i.name) + "</a>").join(", ") + ". Schlüssel tragen Sie in den Einstellungen ein.</p>" : "") + "</div>" : "");
    if (cursor !== null) { const input = $("[name=find]", root); input.focus(); input.setSelectionRange(cursor, cursor); } else if (at) $(at, root)?.focus();
  };
  root.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.preset) { if (b.dataset.preset === "eigene") { s.open = true; return paint(); } save({ ...s.wish, preset: b.dataset.preset }); paint(); return onChange(now().list, true); }
    if (b.matches("[data-tune]")) { s.open = !s.open; s.filter = ""; paint(); return s.open ? undefined : onChange(now().list, false); }
    const own = new Set(now().list.map((i) => i.id));
    if (b.dataset.whole) { const q = s.filter.trim().toLowerCase(), mine = items().filter((i) => i.enabled !== false && i.group === b.dataset.whole && (!q || (i.name + " " + (i.about || "")).toLowerCase().includes(q))), full = mine.every((i) => own.has(i.id)); mine.forEach((i) => (full ? own.delete(i.id) : own.add(i.id))); }
    else if (b.dataset.pickId) own.has(b.dataset.pickId) ? own.delete(b.dataset.pickId) : own.add(b.dataset.pickId);
    else return;
    // Mindestens eine Quelle bleibt an, sonst liefe jede Suche ins Leere.
    if (own.size) save({ preset: "eigene", own: [...own] });
    paint();
  };
  root.oninput = (e) => { if (e.target.name === "find") { s.filter = e.target.value; paint(); } };
  root.onkeydown = (e) => { if (e.target.name === "find" && e.key === "Enter") e.preventDefault(); if (e.key === "Escape" && s.open) { e.stopPropagation(); s.open = false; paint(); $("[data-tune]", root)?.focus(); } };
  paint();
  return { active: () => now().list, paint };
}
