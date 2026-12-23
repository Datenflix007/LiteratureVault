// Schreiben: Text, Fußnoten und Zitate direkt aus Handapparat und Zotero.
import { $, $$, choice, confirmDialog, copy, dialog, download, esc, fail, field, fileName, icon, menu, showDate, toast } from "./ui.js";
import { api } from "./net.js";
import { loadMaterial, projectById, state, vaultDocument } from "./store.js";
import { bibliography, citationStyles, citeDefaults, formatFull, formatNotes, formatShort, fromZotero, missingFields, parseBibtex, shortModes, toBibtex } from "./cite.js";
import { FONTS, counts, fromLatex, headings, mark, marks, paperDefaults, printHtml, sanitize, toBlocks, toLatex } from "./paper.js";
import { buildDocx, zip } from "./docx.js";
import { daysUntil, dueText } from "./smart.js";
import { materialRail, openItem, originLine } from "./material.js";
import { fold } from "./names.js";

const newId = () => "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const META = { title: "Titel", subtitle: "Untertitel", university: "Universität", institute: "Institut", course: "Lehrveranstaltung", semester: "Semester", lecturer: "Dozent:in", author: "Name", matriculation: "Matrikelnummer", study: "Studiengang", studySemester: "Fachsemester", submission: "Abgabedatum", email: "E-Mail", address: "Anschrift" };
const SHARED = ["university", "institute", "author", "matriculation", "study", "email", "address"];

/** Welche Titel zitiert der gespeicherte Text, und wie lang ist er? */
export async function paperInfo(projectId) {
  const doc = await vaultDocument(projectId, "text").load();
  const html = doc.data.content || "", used = new Set([...html.matchAll(/data-fn="([\w:-]+)"/g)].map((m) => m[1]));
  return { cited: new Set((doc.data.footnotes || []).filter((f) => used.has(f.id) && f.refId).map((f) => f.refId)), chars: html.replace(/<sup[\s\S]*?<\/sup>|<[^>]+>/g, "").trim().length };
}

export async function writeView(root, railRoot, projectId) {
  const project = projectById(projectId), doc = await vaultDocument(projectId, "text").load();
  const shared = (await vaultDocument("allgemein", "vorlagen").load());
  const paper = doc.data;
  if (!paper.version) Object.assign(paper, { version: 1, meta: { title: project.name, submission: showDate(project.deadline), ...(shared.data.meta || {}) }, settings: { ...citeDefaults, ...paperDefaults(), ...(shared.data.settings || {}) }, content: "", footnotes: [], refs: [] });
  const s = paper.settings = { ...citeDefaults, ...paperDefaults(), ...paper.settings };
  let live = [], range = null, noteTexts = [], alive = true;

  root.innerHTML = '<div class="write-bar" role="toolbar" aria-label="Text gestalten"><select data-block aria-label="Absatzart"><option value="p">Absatz</option><option value="h1">Kapitel</option><option value="h2">Abschnitt</option><option value="h3">Unterabschnitt</option><option value="blockquote">Blockzitat</option></select><span class="bar-group">' + [["bold", "Fett (Strg+B)"], ["italic", "Kursiv (Strg+I)"], ["underline", "Unterstrichen (Strg+U)"]].map(([c, t]) => '<button type="button" class="icon-btn" data-cmd="' + c + '" title="' + t + '" aria-label="' + t + '">' + icon(c) + "</button>").join("") + '<button type="button" class="icon-btn" data-cmd="insertUnorderedList" title="Aufzählung" aria-label="Aufzählung">' + icon("list") + '</button><button type="button" class="icon-btn" data-cmd="insertOrderedList" title="Nummerierte Liste" aria-label="Nummerierte Liste">' + icon("olist") + '</button></span><button type="button" class="btn" data-cite title="Titel zitieren (@ oder Strg+Umschalt+E)">' + icon("quote") + 'Zitieren</button><button type="button" class="btn plain" data-note title="Eigene Fußnote">Fußnote</button><span class="spacer"></span><span class="save-state" role="status"></span><button type="button" class="btn plain" data-setup>Seite und Titelblatt</button><button type="button" class="btn plain" data-export>Ausgeben' + icon("down") + '</button></div><div class="desk"><article class="sheet" contenteditable="true" spellcheck="true" lang="de" role="textbox" aria-multiline="true" aria-label="Text"></article></div><div class="write-foot"><span data-count></span><span data-limit></span></div>';
  railRoot.innerHTML = '<div class="rail-tabs" role="tablist"><button type="button" role="tab" data-tab="material" aria-selected="true">Handapparat</button><button type="button" role="tab" data-tab="outline" aria-selected="false">Gliederung</button><button type="button" role="tab" data-tab="notes" aria-selected="false">Fußnoten</button></div><div data-panel="material"></div><div data-panel="outline" hidden></div><div data-panel="notes" hidden></div>';
  const editor = $(".sheet", root), saveState = $(".save-state", root);
  editor.innerHTML = sanitize(paper.content) || "<p><br></p>";
  editor.dataset.placeholder = "Schreiben Sie los. Mit @ zitieren Sie einen Titel aus dem Handapparat.";
  try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch { /* ältere Browser */ }

  const refs = () => {
    const map = new Map((paper.refs || []).map((r) => [r.id, r]));
    // Der Zettel im Text bleibt gültig, auch wenn Zotero gerade nicht läuft.
    live.forEach((r) => { if (!(r.partial && map.has(r.id))) map.set(r.id, r); });
    return map;
  };
  const byId = () => new Map(paper.footnotes.map((f) => [f.id, f]));
  const ordered = () => { const f = byId(); return marks(editor).map((m) => f.get(m.dataset.fn) || { id: m.dataset.fn, custom: "[Inhalt der Fußnote fehlt]" }); };
  const citedIds = () => new Set(ordered().map((f) => f.refId).filter(Boolean));
  const citedRefs = () => { const all = refs(); return [...citedIds()].map((id) => all.get(id)).filter(Boolean); };

  const refresh = () => {
    marks(editor).forEach((m, i) => { if (m.textContent !== String(i + 1)) m.textContent = i + 1; });
    noteTexts = formatNotes(ordered(), refs(), s);
    marks(editor).forEach((m, i) => { m.title = noteTexts[i]; });
    editor.classList.toggle("blank", !editor.textContent.trim() && !editor.querySelector("sup,li"));
    const c = counts(editor, noteTexts);
    $("[data-count]", root).textContent = c.body.toLocaleString("de-DE") + " Zeichen, " + c.words.toLocaleString("de-DE") + " Wörter; mit Fußnoten " + c.all.toLocaleString("de-DE") + " Zeichen";
    const limit = $("[data-limit]", root);
    limit.textContent = s.charLimit ? (c.body > s.charLimit ? (c.body - s.charLimit).toLocaleString("de-DE") + " Zeichen über dem Limit" : "noch " + (s.charLimit - c.body).toLocaleString("de-DE") + " bis zum Limit") : "";
    limit.classList.toggle("over", Boolean(s.charLimit) && c.body > s.charLimit);
    drawOutline(c); drawNotes();
  };
  const store = () => { paper.content = sanitize(editor.innerHTML); const all = refs(); paper.refs = [...citedIds()].map((id) => all.get(id)).filter(Boolean).map(({ abstract, details, pro, contra, inZotero, ...r }) => r); doc.touch(900); };
  let soon = 0;
  const edited = () => { clearTimeout(soon); doc.dirty = true; soon = setTimeout(() => { refresh(); store(); rail.redraw(); }, 250); };

  const panels = { outline: $("[data-panel=outline]", railRoot), notes: $("[data-panel=notes]", railRoot) };
  const drawOutline = (c) => {
    const list = headings(editor, s), days = daysUntil(project.deadline), used = citedRefs();
    const gaps = used.filter((r) => missingFields(r).length), open = used.filter((r) => r.status === "offen" && r.kind === "source"), gone = noteTexts.filter((n) => n.startsWith("[Titel")).length;
    const bare = list.filter((h, i) => { let n = h.element.nextElementSibling; return (!n || /^H[1-3]$/.test(n.tagName)) && !(list[i + 1]?.level > h.level); });
    const checks = [
      [!gaps.length, gaps.length ? "Titelangaben unvollständig: " + gaps.map((r) => formatShort(r, s)).slice(0, 3).join("; ") : "Alle zitierten Titel sind vollständig"], [!open.length, open.length ? open.length + " zitierte Funde noch nicht am Original geprüft" : "Zitierte Quellen sind geprüft"],
      ...(gone ? [[false, gone + " Fußnoten verweisen auf entfernte Titel"]] : []), ...(bare.length ? [[false, "Noch ohne Text: " + bare.map((h) => h.title).slice(0, 3).join(", ")]] : []),
      [s.marginRight >= 4, "Korrekturrand rechts " + String(s.marginRight).replace(".", ",") + " cm" + (s.marginRight >= 4 ? "" : ", üblich sind 4 cm")], ...(s.charLimit ? [[c.body <= s.charLimit, c.body.toLocaleString("de-DE") + " von " + s.charLimit.toLocaleString("de-DE") + " Zeichen"]] : [])
    ];
    panels.outline.innerHTML = (days !== null ? '<p class="due' + (days < 7 ? " soon" : "") + '">Abgabe ' + dueText(days) + "</p>" : "") + (list.length ? '<ol class="outline">' + list.map((h, i) => '<li class="l' + h.level + '"><button type="button" data-h="' + i + '">' + esc((h.number + " " + h.title).trim()) + "</button></li>").join("") + "</ol>" : '<p class="empty-rail">Noch keine Überschriften.</p>' + '<button type="button" class="btn plain" data-scaffold>' + (project.outline ? "Gliederung aus dem Projekt einsetzen" : "Einleitung, Quellen, Analyse, Fazit einsetzen") + "</button>") + "<h3>Vor der Abgabe</h3><ul class=\"checks\">" + checks.map(([ok, t]) => '<li class="' + (ok ? "ok" : "todo") + '">' + icon(ok ? "check" : "warn") + "<span>" + esc(t) + "</span></li>").join("") + "</ul>";
    $$("[data-h]", panels.outline).forEach((b) => { b.onclick = () => list[b.dataset.h].element.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); });
    const scaffold = $("[data-scaffold]", panels.outline);
    if (scaffold) scaffold.onclick = () => {
      const lines = (project.outline || "1. Einleitung\n2. Quellen und Forschungsstand\n3. Analyse\n4. Fazit").split("\n").map((l) => l.trim()).filter(Boolean);
      const html = lines.map((l) => { const m = /^((?:\d+|[IVX]+|[A-Z])(?:\.\d+)*)[.)]?\s+(.*)$/.exec(l), depth = m ? Math.min(3, m[1].split(".").filter(Boolean).length) : 1; return "<h" + depth + ">" + esc(m ? m[2] : l) + "</h" + depth + "><p><br></p>"; }).join("");
      if (editor.classList.contains("blank")) editor.innerHTML = html; else editor.insertAdjacentHTML("beforeend", html);
      refresh(); store();
    };
  };
  const drawNotes = () => {
    panels.notes.innerHTML = noteTexts.length ? '<ol class="note-list">' + noteTexts.map((t, i) => '<li><button type="button" data-n="' + i + '">' + esc(t) + "</button></li>").join("") + "</ol>" : '<p class="empty-rail">Noch keine Fußnoten.</p>';
    $$("[data-n]", panels.notes).forEach((b) => { b.onclick = () => { const m = marks(editor)[b.dataset.n]; m.scrollIntoView({ block: "center" }); editNote(m); }; });
  };
  $$("[data-tab]", railRoot).forEach((b) => { b.onclick = () => { $$("[data-tab]", railRoot).forEach((x) => x.setAttribute("aria-selected", x === b)); $$("[data-panel]", railRoot).forEach((p) => { p.hidden = p.dataset.panel !== b.dataset.tab; }); }; });

  /* Einfügemarke merken: Klicks in Leiste und Dialog nehmen dem Text den Fokus. */
  const remember = () => { const sel = getSelection(); if (sel.rangeCount && editor.contains(sel.anchorNode)) range = sel.getRangeAt(0).cloneRange(); };
  const restore = () => {
    editor.focus();
    if (!range || !editor.contains(range.startContainer)) { range = document.createRange(); const last = editor.lastElementChild || editor; range.selectNodeContents(last); range.collapse(false); if (last.lastChild?.nodeName === "BR") range.setStartBefore(last.lastChild); range.collapse(true); }
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
  };
  document.addEventListener("selectionchange", remember);
  const insertNote = (note) => {
    paper.footnotes.push(note);
    restore();
    const at = getSelection().getRangeAt(0); at.collapse(false);
    // Fußnotenzeichen gehört hinter das Satzzeichen, nicht davor.
    if (at.startContainer.nodeType === 3 && /^[.,;:!?“”]/.test(at.startContainer.data.slice(at.startOffset))) { const n = /^[.,;:!?“”]+/.exec(at.startContainer.data.slice(at.startOffset))[0].length; at.setStart(at.startContainer, at.startOffset + n); at.collapse(true); }
    // Leerzeichen vor dem Zeichen entfernen, es gehört direkt ans Wort.
    const before = at.startContainer.nodeType === 3 ? at.startContainer.data.slice(0, at.startOffset) : "", gap = /[ \u00a0]+$/.exec(before);
    if (gap && gap[0].length < before.length) { at.startContainer.deleteData(at.startOffset - gap[0].length, gap[0].length); }
    const sup = mark(note.id);
    at.insertNode(sup);
    if (!sup.nextSibling || sup.nextSibling.nodeType !== 3) sup.after(document.createTextNode("\u200b"));
    at.setStartAfter(sup); at.collapse(true);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(at); range = at.cloneRange();
    refresh(); store(); rail.redraw();
    return sup;
  };
  const cite = (ref) => { if (!refs().has(ref.id)) live.push(ref); const sup = insertNote({ id: newId(), refId: ref.id, locator: "", prefix: "", suffix: "", label: formatShort(ref, s) }); editNote(sup, true); };

  /** Kleines Fenster an der Fußnote: Seite, Zusatz, Titel. */
  function editNote(sup, fresh = false) {
    $(".note-pop")?.remove();
    const note = byId().get(sup.dataset.fn); if (!note) return;
    const ref = note.refId && refs().get(note.refId), box = document.createElement("form");
    box.className = "note-pop"; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Fußnote " + sup.textContent);
    box.innerHTML = (note.refId ? '<p class="work">' + esc(ref ? ref.title : note.label) + '</p><div class="grid-3">' + field("Stelle", "locator", note.locator, 'placeholder="S. 47"') + field("Davor", "prefix", note.prefix, 'list="prefixes" placeholder="Vgl."') + field("Danach", "suffix", note.suffix, 'placeholder="anders: …"') + '</div><datalist id="prefixes"><option>Vgl.</option><option>Siehe</option><option>Zit. nach</option><option>Dagegen</option></datalist><p class="preview"></p>' : '<label class="field"><span>Text der Fußnote</span><textarea name="custom" rows="3">' + esc(note.custom) + "</textarea></label>") + '<div class="btn-row"><button type="submit" class="btn small">Fertig</button>' + (ref ? '<button type="button" class="link" data-title>Titel ansehen</button>' : "") + '<span class="spacer"></span><button type="button" class="link danger" data-drop>Fußnote löschen</button></div>';
    document.body.append(box);
    const place = () => { const r = sup.getBoundingClientRect(); box.style.top = (r.bottom + 8 + box.offsetHeight > innerHeight ? Math.max(8, r.top - box.offsetHeight - 8) : r.bottom + 8) + "px"; box.style.left = Math.max(8, Math.min(r.left - 40, innerWidth - box.offsetWidth - 8)) + "px"; };
    const preview = () => { const p = $(".preview", box); if (p) p.textContent = noteTexts[marks(editor).indexOf(sup)] || ""; };
    place(); preview();
    const close = (back = true) => { box.remove(); document.removeEventListener("pointerdown", outside, true); if (back && alive) { range = document.createRange(); range.setStartAfter(sup); range.collapse(true); restore(); } };
    const outside = (e) => { if (!box.contains(e.target)) close(false); };
    setTimeout(() => document.addEventListener("pointerdown", outside, true));
    box.oninput = (e) => { let v = e.target.value; note[e.target.name] = v; refresh(); preview(); store(); };
    box.onchange = (e) => { if (e.target.name === "locator" && /^\d+(\s*[-–]\s*\d+)?(\s*ff?\.?)?$/.test(e.target.value.trim())) { note.locator = e.target.value = (ref?.type === "archive" ? "Bl. " : "S. ") + e.target.value.trim().replace(/\s*[-–]\s*/, "–"); refresh(); preview(); store(); } };
    box.onsubmit = (e) => { e.preventDefault(); $("[name=locator]", box)?.dispatchEvent(new Event("change", { bubbles: true })); close(); };
    box.onkeydown = (e) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
    $("[data-drop]", box).onclick = () => { const next = sup.nextSibling; range = document.createRange(); range.setStartBefore(sup); range.collapse(true); sup.remove(); if (next?.data === "\u200b") next.remove(); box.remove(); document.removeEventListener("pointerdown", outside, true); restore(); refresh(); store(); rail.redraw(); };
    const t = $("[data-title]", box); if (t) t.onclick = () => { close(false); openItem(projectId, ref); };
    const first = $("input,textarea", box); first.focus(); if (!fresh) first.select();
  }

  /** Zitierfenster: tippen, wählen, Eingabetaste. Sucht im Handapparat, dann in ganz Zotero. */
  function picker(fromAt = false) {
    remember();
    const at = range?.getBoundingClientRect(), box = document.createElement("div");
    let list = [], active = 0, timer = 0;
    box.className = "cite-pop"; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Titel zitieren");
    box.innerHTML = '<input type="text" placeholder="Name, Titel oder Signatur" aria-label="Titel suchen" role="combobox" aria-expanded="true" aria-controls="cite-list" autocomplete="off"><ul id="cite-list" role="listbox"></ul>';
    document.body.append(box);
    const place = () => { const r = at?.height || at?.top ? at : editor.getBoundingClientRect(); box.style.left = Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8)) + "px"; const below = (r.bottom || r.top) + 8; box.style.top = (below + 340 > innerHeight ? Math.max(8, innerHeight - 348) : below) + "px"; };
    const input = $("input", box), ul = $("ul", box);
    const draw = () => { ul.innerHTML = list.length ? list.map((r, i) => '<li role="option" id="cite-' + i + '" aria-selected="' + (i === active) + '" data-i="' + i + '" class="' + r.kind + '"><span class="work">' + esc(r.title) + "</span><small>" + esc(originLine(r)) + (r.fromLibrary ? " (nur in Zotero)" : "") + "</small></li>").join("") : '<li class="none">' + (input.value ? "Nichts gefunden." : "Der Handapparat ist leer.") + "</li>"; input.setAttribute("aria-activedescendant", list.length ? "cite-" + active : ""); $('[aria-selected="true"]', ul)?.scrollIntoView({ block: "nearest" }); };
    const search = () => {
      const terms = fold(input.value).split(" ").filter(Boolean), used = citedIds();
      list = live.filter((r) => r.status !== "verworfen" && terms.every((t) => fold([r.title, ...(r.authors || []), originLine(r)].join(" ")).includes(t))).sort((a, b) => used.has(b.id) - used.has(a.id) || a.title.localeCompare(b.title, "de")).slice(0, 30);
      active = 0; draw();
      clearTimeout(timer);
      if (terms.length && state.zotero.available) timer = setTimeout(async () => { try { const keys = new Set(live.map((r) => r.zoteroKey)); const more = (await api("/api/zotero/zitierbar?q=" + encodeURIComponent(input.value))).map(fromZotero).filter((r) => !keys.has(r.zoteroKey)).map((r) => ({ ...r, fromLibrary: true })); if (box.isConnected && more.length) { list = [...list.filter((r) => !r.fromLibrary), ...more.slice(0, 12)]; draw(); } } catch { /* Zotero nicht erreichbar */ } }, 280);
    };
    const close = (back) => { box.remove(); document.removeEventListener("pointerdown", outside, true); if (back) restore(); };
    const outside = (e) => { if (!box.contains(e.target)) close(false); };
    document.addEventListener("pointerdown", outside, true);
    const choose = async (i) => {
      const ref = list[i]; if (!ref) return;
      close(false);
      if (fromAt && range?.startContainer.nodeType === 3 && range.startContainer.data[range.startOffset - 1] === "@") { range.startContainer.deleteData(range.startOffset - 1, 1); remember(); }
      if (ref.fromLibrary) { delete ref.fromLibrary; api("/api/projects/" + projectId + "/references", { method: "POST", body: { zoteroKey: ref.zoteroKey, kind: ref.kind } }).then(() => rail.reload()).catch(fail); }
      cite(ref);
    };
    input.oninput = search;
    input.onkeydown = (e) => { const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (step && list.length) { e.preventDefault(); active = (active + step + list.length) % list.length; draw(); } if (e.key === "Enter") { e.preventDefault(); choose(active); } if (e.key === "Escape") { e.preventDefault(); close(true); } };
    ul.onclick = (e) => { const li = e.target.closest("[data-i]"); if (li) choose(+li.dataset.i); };
    search(); place(); input.focus();
  }

  const rail = materialRail($("[data-panel=material]", railRoot), projectId, { onCite: cite, cited: citedIds });
  const reload = async (force) => { live = await loadMaterial(projectId, force); refresh(); };

  editor.addEventListener("input", (e) => { if (e.inputType === "insertText" && e.data === "@") { const sel = getSelection(), n = sel.anchorNode; if (n?.nodeType === 3 && (sel.anchorOffset < 2 || /[\s.,;:!?“”)\u200b]/.test(n.data[sel.anchorOffset - 2]))) picker(true); } edited(); });
  editor.addEventListener("paste", (e) => { e.preventDefault(); const html = e.clipboardData.getData("text/html"), plain = e.clipboardData.getData("text/plain"); const known = byId(); let clean = html ? sanitize(html) : plain.split(/\n{2,}/).map((p) => esc(p).replace(/\n/g, "<br>")).join("</p><p>"); if (html) clean = clean.replace(/<sup class="fn" data-fn="([\w:-]+)"[^>]*>[^<]*<\/sup>/g, (m, id) => { const n = known.get(id); if (!n) return ""; const copyId = newId(); paper.footnotes.push({ ...n, id: copyId }); return m.replace(id, copyId); }); if (/^\s*<p>/.test(clean) && clean.indexOf("<p>", 3) < 0 && !/<(h\d|ul|ol|blockquote)/.test(clean)) clean = clean.trim().replace(/^<p>|<\/p>$/g, ""); document.execCommand("insertHTML", false, clean); editor.querySelectorAll("p:empty,span:empty").forEach((n) => n.remove()); edited(); });
  editor.addEventListener("click", (e) => { const m = e.target.closest("sup.fn"); if (m) editNote(m); });
  editor.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "e") { e.preventDefault(); picker(); } if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); store(); doc.flush().catch(() => {}); } });
  const blockSelect = $("[data-block]", root);
  const showBlock = () => { remember(); const n = getSelection().anchorNode; if (!n || !editor.contains(n)) return; const b = (n.nodeType === 1 ? n : n.parentElement)?.closest("h1,h2,h3,blockquote"); blockSelect.value = b && editor.contains(b) ? b.tagName.toLowerCase() : "p"; };
  editor.addEventListener("keyup", showBlock); editor.addEventListener("pointerup", showBlock);
  blockSelect.onchange = () => { restore(); if (getSelection().anchorNode?.parentElement?.closest("blockquote") && blockSelect.value !== "blockquote") document.execCommand("outdent"); document.execCommand("formatBlock", false, blockSelect.value); edited(); };
  $$("[data-cmd]", root).forEach((b) => { b.onpointerdown = (e) => e.preventDefault(); b.onclick = () => { restore(); document.execCommand(b.dataset.cmd); edited(); }; });
  $("[data-cite]", root).onclick = () => picker();
  $("[data-note]", root).onclick = () => editNote(insertNote({ id: newId(), refId: "", custom: "" }), true);

  const style = () => { const e = editor.style; e.setProperty("--font", s.fontFamily); e.setProperty("--size", s.fontSize + "pt"); e.setProperty("--line", s.lineHeight); e.textAlign = s.align; e.hyphens = s.hyphenation ? "auto" : "manual"; e.padding = s.marginTop + "cm " + s.marginRight + "cm " + s.marginBottom + "cm " + s.marginLeft + "cm"; };
  const unwatch = doc.watch((status, error) => {
    saveState.className = "save-state " + status;
    saveState.textContent = { ungespeichert: "Ungespeichert", speichert: "Speichert", gespeichert: "Gespeichert", fehler: "Nicht gespeichert, neuer Versuch läuft", konflikt: "Zwei Fassungen" }[status] || "";
    if (status === "fehler") saveState.title = error?.message || "";
    if (status === "konflikt") conflict();
  });
  let asking = false;
  function conflict() {
    if (asking) return; asking = true;
    dialog({ title: "Der Text wurde auch an anderer Stelle geändert", body: "<p>In einem anderen Fenster oder auf einem anderen Gerät liegt eine neuere Fassung. Welche soll gelten? Die andere bleibt unter „Frühere Fassungen“ erhalten.</p>", actions: [["Die andere Fassung laden", "deren", "plain"], ["Diese hier behalten", "meine"]], submit: async (_, action) => {
      const mine = structuredClone(doc.data);
      if (action === "deren") { const theirs = doc.theirs; await doc.save(true); Object.keys(paper).forEach((k) => delete paper[k]); Object.assign(paper, theirs); await doc.save(true); document.dispatchEvent(new Event("vault:reload")); } else { doc.data = Object.assign(paper, mine); await doc.save(true); }
    } }).addEventListener("close", () => { asking = false; });
  }

  $("[data-setup]", root).onclick = () => dialog({
    title: "Seite und Titelblatt", wide: true, actions: [["Übernehmen", "ok"]], intro: "Name, Universität und Seitenmaße merkt sich LiteratureVault für das nächste Projekt.",
    body: '<h3>Titelblatt</h3><div class="grid-2">' + Object.entries(META).map(([k, v]) => field(v, "m_" + k, paper.meta[k])).join("") + '</div><h3>Zitierweise</h3><div class="grid-2">' + choice("Stil", "citationStyle", citationStyles, s.citationStyle) + choice("Spätere Nennung", "shortTitleMode", shortModes, s.shortTitleMode) + "</div>" + field("Eigenes Muster", "manualPattern", s.manualPattern, "", "Platzhalter: {author} {title} {place} {year} {publisher} {container} {volume} {pages} {locator} {institution} {reference}") + '<div class="check-row">' + [["firstCitationFull", "Erste Nennung vollständig"], ["useIbid", "„Ebenda“ bei direkter Wiederholung"], ["authorCaps", "Nachnamen in Großbuchstaben"], ["archiveUrls", "Link bei Archivalien angeben"], ["hyphenation", "Silbentrennung"]].map(([k, v]) => '<label><input type="checkbox" name="' + k + '"' + (s[k] ? " checked" : "") + "><span>" + v + "</span></label>").join("") + '</div><h3>Seite</h3><div class="grid-4">' + choice("Schrift", "fontFamily", FONTS, s.fontFamily) + field("Größe in pt", "fontSize", s.fontSize, 'type="number" min="9" max="14" step="0.5"') + field("Zeilenabstand", "lineHeight", s.lineHeight, 'type="number" min="1" max="2.5" step="0.05"') + choice("Ausrichtung", "align", { justify: "Blocksatz", left: "linksbündig" }, s.align) + [["marginTop", "Rand oben, cm"], ["marginBottom", "Rand unten, cm"], ["marginLeft", "Rand links, cm"], ["marginRight", "Rand rechts, cm"]].map(([k, v]) => field(v, k, s[k], 'type="number" min="1" max="7" step="0.1"')).join("") + field("Fußnoten in pt", "footnoteSize", s.footnoteSize, 'type="number" min="8" max="12"') + choice("Kapitelzählung", "numberingStyle", { decimal: "1, 1.1", roman: "I, I.1", alpha: "A, A.1", none: "keine" }, s.numberingStyle) + choice("Inhaltsverzeichnis bis", "tocDepth", { 1: "Kapitel", 2: "Abschnitte", 3: "Unterabschnitte" }, s.tocDepth) + field("Zeichenlimit", "charLimit", s.charLimit || "", 'type="number" min="0" step="500" placeholder="keines"') + '</div><button type="button" class="link" data-ngg>NGG-Vorgaben einsetzen (Times 12, 1,5-zeilig, 4 cm Rand)</button>',
    ready: (form) => { $("[data-ngg]", form).onclick = () => { const p = paperDefaults(); for (const k of Object.keys(p)) { const i = form.elements[k]; if (!i) continue; i.type === "checkbox" ? (i.checked = p[k]) : (i.value = k === "charLimit" ? 30000 : p[k]); } }; },
    submit: async (d) => {
      Object.keys(META).forEach((k) => { paper.meta[k] = d["m_" + k].trim(); });
      ["citationStyle", "shortTitleMode", "manualPattern", "fontFamily", "align", "numberingStyle"].forEach((k) => { s[k] = d[k]; });
      ["fontSize", "lineHeight", "marginTop", "marginBottom", "marginLeft", "marginRight", "footnoteSize", "tocDepth", "charLimit"].forEach((k) => { s[k] = Number(String(d[k]).replace(",", ".")) || (k === "charLimit" ? 0 : s[k]); });
      ["firstCitationFull", "useIbid", "authorCaps", "archiveUrls", "hyphenation"].forEach((k) => { s[k] = Boolean(d[k]); });
      shared.data.meta = Object.fromEntries(SHARED.map((k) => [k, paper.meta[k]]).filter(([, v]) => v)); shared.data.settings = { ...s, charLimit: 0 }; shared.touch();
      style(); refresh(); store();
    }
  });

  const bundle = () => { refresh(); return { meta: paper.meta, settings: s, notes: noteTexts, refs: citedRefs() }; };
  const name = () => fileName(paper.meta.title || project.name);
  $("[data-export]", root).onclick = (e) => menu(e.currentTarget, [
    ["Word (.docx) mit Fußnoten", () => { const b = bundle(), l = bibliography(b.refs, s); download(name() + ".docx", buildDocx({ ...b, blocks: toBlocks(editor), bibliography: [{ title: "Ungedruckte Quellen", lines: l.unprinted }, { title: "Gedruckte Quellen", lines: l.printed }, { title: "Literatur", lines: l.literature }] }), "application/vnd.openxmlformats-officedocument.wordprocessingml.document"); toast("Beim Öffnen fragt Word, ob es Felder aktualisieren soll. Mit „Ja“ füllt sich das Inhaltsverzeichnis."); }],
    ["LaTeX-Projekt (.zip)", () => { const b = bundle(); download(name() + "-LaTeX.zip", zip({ "main.tex": toLatex(editor, b), "literatur.bib": toBibtex(b.refs), "projekt.json": JSON.stringify(paper, null, 2) }), "application/zip"); }],
    ["PDF oder Papier (Druckdialog)", () => { const box = document.createElement("div"); box.id = "print"; const b = bundle(); box.innerHTML = printHtml(editor, b); box.style.cssText = "--font:" + s.fontFamily + ";--size:" + s.fontSize + "pt;--line:" + s.lineHeight + ";--note:" + s.footnoteSize + "pt;text-align:" + s.align; const page = document.createElement("style"); page.textContent = "@page{size:A4;margin:" + s.marginTop + "cm " + s.marginRight + "cm " + s.marginBottom + "cm " + s.marginLeft + "cm}"; document.head.append(page); document.body.append(box); const done = () => { box.remove(); page.remove(); removeEventListener("afterprint", done); }; addEventListener("afterprint", done); print(); }],
    ["Literaturverzeichnis kopieren", () => { const l = bibliography(citedRefs(), s); return copy([...l.unprinted, ...l.printed, ...l.literature].join("\n"), "Verzeichnis kopiert."); }],
    ["BibTeX", () => download("literatur.bib", toBibtex(citedRefs()), "application/x-bibtex")], ["-"],
    ["Text einlesen (LaTeX, PaperMaker)", () => importText()], ["Frühere Fassungen", () => versions()]
  ]);

  function importText() {
    const input = document.createElement("input"); input.type = "file"; input.multiple = true; input.accept = ".tex,.bib,.json";
    input.onchange = async () => {
      try {
        const files = await Promise.all([...input.files].map(async (f) => ({ name: f.name, text: await f.text() })));
        const json = files.find((f) => /\.json$/i.test(f.name)), texFile = files.find((f) => /\.tex$/i.test(f.name)), bib = files.filter((f) => /\.bib$/i.test(f.name)).flatMap((f) => parseBibtex(f.text));
        if (!json && !texFile) throw new Error("Bitte eine .tex-Datei oder die Projektdatei aus PaperMaker wählen.");
        if (!editor.classList.contains("blank") && !(await confirmDialog("Aktuellen Text ersetzen?", "Der bisherige Text bleibt unter „Frühere Fassungen“ erhalten.", "Ersetzen", ""))) return;
        store(); await doc.save(true);
        if (json) {
          const d = JSON.parse(json.text);
          const old = (r) => ({ id: "pm:" + r.id, kind: r.kind === "source" ? "source" : "literature", type: r.type, title: [r.title, r.subtitle].filter(Boolean).join(". "), shortTitle: r.shortTitle || "", authors: String(r.author || "").split(/\s*[/;]\s*/).filter(Boolean), year: r.year || "", place: r.place || "", publisher: r.publisher || "", container: r.container || "", volume: r.volume || "", pages: r.pages || "", url: r.url || "", accessed: r.accessed || "", status: "geprueft", note: "" });
          if (d.version && d.meta) Object.assign(paper, { meta: d.meta, content: d.content, footnotes: d.footnotes, refs: d.refs });
          else if (d.metadata) Object.assign(paper, { meta: { ...paper.meta, ...d.metadata }, content: d.content, footnotes: (d.footnotes || []).map((f) => ({ ...f, refId: f.refId ? "pm:" + f.refId : "" })), refs: (d.references || []).map(old) });
          else throw new Error("Diese JSON-Datei enthält keinen Text aus PaperMaker.");
        } else { const t = fromLatex(texFile.text); Object.assign(paper, { content: t.html, footnotes: t.footnotes, refs: [] }); if (t.title) paper.meta.title = t.title; if (t.author) paper.meta.author = t.author; }
        const { addMaterial } = await import("./store.js");
        const fresh = [...(paper.refs || []).filter((r) => r.id.startsWith("pm:")), ...bib]; if (fresh.length) await addMaterial(projectId, fresh);
        editor.innerHTML = sanitize(paper.content) || "<p><br></p>"; await reload(); store(); rail.reload(); toast("Text eingelesen.");
      } catch (error) { fail(error); }
    };
    input.click();
  }
  async function versions() {
    store(); await doc.flush();
    const list = await api("/api/dokumente/" + projectId + "/text/liste");
    dialog({ title: "Frühere Fassungen", wide: true, actions: [], intro: "Beim Schreiben wird höchstens alle zehn Minuten eine Fassung zurückgelegt, die letzten zwanzig bleiben.", body: list.length ? '<div class="versions"><ul>' + list.map((v) => '<li><button type="button" data-v="' + v.id + '">' + esc(showDate(v.id.replace(/^(\d{4})(\d{2})(\d{2}).*/, "$1-$2-$3")) + ", " + v.id.slice(9, 11) + ":" + v.id.slice(11, 13)) + '</button></li>').join("") + '</ul><div class="version"><p class="soft">Links eine Fassung wählen.</p></div></div>' : '<p class="soft">Noch keine. Die erste entsteht beim Weiterschreiben.</p>',
      ready: (form, close) => { const pane = $(".version", form); $$("[data-v]", form).forEach((b) => { b.onclick = async () => { try { const old = (await api("/api/dokumente/" + projectId + "/text/" + b.dataset.v)).data; $$("[data-v]", form).forEach((x) => x.setAttribute("aria-pressed", x === b)); pane.innerHTML = '<button type="button" class="btn">Diese Fassung wiederherstellen</button><div class="old">' + sanitize(old.content) + "</div>"; $("button", pane).onclick = async () => { await doc.save(true); Object.assign(paper, old); editor.innerHTML = sanitize(paper.content); refresh(); store(); await doc.save(true); close(); toast("Fassung wiederhergestellt."); }; } catch (error) { fail(error); } }; }); } });
  }

  style(); refresh();
  reload().catch(fail);
  return {
    reload: () => { reload().catch(fail); rail.reload(); }, picker,
    leave: () => { alive = false; clearTimeout(soon); $$(".note-pop,.cite-pop").forEach((b) => b.remove()); document.removeEventListener("selectionchange", remember); unwatch(); if (doc.dirty) { paper.content = sanitize(editor.innerHTML); refresh(); store(); doc.flush().catch(fail); } }
  };
}
