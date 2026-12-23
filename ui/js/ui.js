// Kleine Bausteine für alle Ansichten.
export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/** Nur http(s) und zotero: als Verweis zulassen. */
export const href = (url) => (/^(https?:|zotero:)/i.test(String(url || "")) ? esc(url) : "");
export const count = (n, one, many) => Number(n).toLocaleString("de-DE") + " " + (n === 1 ? one : many);

const paths = {
  search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm4.7 11.2L20 20", plus: "M12 5v14M5 12h14", close: "M6 6l12 12M18 6 6 18", check: "m5 12.5 4.5 4.5L19 7.5", more: "M6 12h.01M12 12h.01M18 12h.01", open: "M14 5h5v5M19 5l-8 8M10 6H6a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-4",
  gear: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5", note: "M5 4h14v11l-5 5H5zM14 20v-5h5", bold: "M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z", italic: "M10 5h7M7 19h7M14 5l-4 14", underline: "M7 4v7a5 5 0 0 0 10 0V4M6 20h12", list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01", olist: "M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5M4 14h2.5L4 18h2.5", quote: "M5 17c3-1 4-3 4-7H5V6h6v4c0 5-2 8-6 9zM14 17c3-1 4-3 4-7h-4V6h6v4c0 5-2 8-6 9z", down: "m6 9 6 6 6-6", warn: "M12 4 3 19h18zM12 10v4M12 17h.01", trash: "M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13", clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2", side: "M4 5h16v14H4zM14 5v14"
};
export const icon = (name) => '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="' + paths[name] + '"/></svg>';

let toastTimer = 0;
export function toast(message, { error = false, action, onAction } = {}) {
  const box = $("#toast");
  box.innerHTML = "<span>" + esc(message) + "</span>" + (action ? '<button type="button" class="link">' + esc(action) + "</button>" : "");
  box.className = "shown" + (error ? " bad" : "");
  if (action) $("button", box).onclick = () => { box.className = ""; onAction(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.className = ""; }, error || action ? 8000 : 4000);
}
export const fail = (error) => { if (error?.name === "AbortError") return; console.error(error); toast(error?.message || String(error), { error: true }); };

/** Ein Dialog für alles. `submit` bekommt die Formulardaten und darf `false` zurückgeben, um offen zu bleiben. */
export function dialog({ title, intro = "", body, actions = [["Schließen", ""]], wide = false, submit, ready }) {
  const box = document.createElement("dialog");
  box.className = wide ? "wide" : "";
  box.innerHTML = '<form method="dialog" novalidate><header><h2>' + esc(title) + '</h2><button type="button" class="icon-btn" data-close aria-label="Schließen">' + icon("close") + "</button></header>" + (intro ? '<p class="soft">' + intro + "</p>" : "") + '<div class="dialog-main">' + body + "</div>" + (actions.length ? "<footer>" + actions.map(([label, value, tone]) => '<button type="' + (value ? "submit" : "button") + '" value="' + esc(value) + '" class="btn ' + (tone || (value ? "" : "plain")) + '"' + (value ? "" : " data-close") + ">" + esc(label) + "</button>").join("") + "</footer>" : "") + "</form>";
  document.body.append(box);
  const form = $("form", box);
  $$("[data-close]", box).forEach((b) => { b.onclick = () => box.close(); });
  box.addEventListener("close", () => box.remove());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!submit) return box.close();
    const button = event.submitter || $("footer .btn[type=submit]", form);
    if (!form.checkValidity() && button?.value !== "loeschen") { form.reportValidity(); return; }
    if (button) button.disabled = true;
    try { if ((await submit(Object.fromEntries(new FormData(form)), button?.value || "", form)) !== false) box.close(); } catch (error) { fail(error); } finally { if (button) button.disabled = false; }
  });
  box.showModal();
  ready?.(form, () => box.close());
  $("[autofocus]", form)?.focus();
  return box;
}

export const confirmDialog = (title, text, action, tone = "danger") => new Promise((resolve) => {
  let answer = false;
  dialog({ title, body: "<p>" + esc(text) + "</p>", actions: [["Abbrechen", ""], [action, "ok", tone]], submit: () => { answer = true; } }).addEventListener("close", () => resolve(answer));
});

/** Menü an einem Knopf; Einträge: [Beschriftung, Funktion, Ton?]. */
export function menu(anchor, entries) {
  $(".menu")?.remove();
  const box = document.createElement("div");
  box.className = "menu"; box.setAttribute("role", "menu");
  box.innerHTML = entries.map(([label, , tone], i) => (label === "-" ? "<hr>" : '<button type="button" role="menuitem" data-i="' + i + '" class="' + (tone || "") + '">' + esc(label) + "</button>")).join("");
  (anchor.closest("dialog") || document.body).append(box);
  const r = anchor.getBoundingClientRect();
  box.style.top = Math.min(r.bottom + 4, innerHeight - box.offsetHeight - 8) + "px";
  box.style.left = Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8)) + "px";
  const buttons = $$("button", box);
  const close = (back) => { box.remove(); document.removeEventListener("pointerdown", outside, true); if (back) anchor.focus(); };
  const outside = (e) => { if (!box.contains(e.target)) close(false); };
  document.addEventListener("pointerdown", outside, true);
  box.onclick = (e) => { const b = e.target.closest("button"); if (b) { close(true); try { Promise.resolve(entries[b.dataset.i][1]()).catch(fail); } catch (error) { fail(error); } } };
  box.onkeydown = (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) { e.preventDefault(); buttons[(buttons.indexOf(document.activeElement) + step + buttons.length) % buttons.length].focus(); }
  };
  buttons[0]?.focus();
}

export const field = (label, name, value = "", attributes = "", hint = "") => '<label class="field"><span>' + esc(label) + "</span><input name=\"" + name + '" value="' + esc(value) + '" ' + attributes + ">" + (hint ? "<small>" + esc(hint) + "</small>" : "") + "</label>";
export const area = (label, name, value = "", rows = 3, attributes = "") => '<label class="field"><span>' + esc(label) + '</span><textarea name="' + name + '" rows="' + rows + '" ' + attributes + ">" + esc(value) + "</textarea></label>";
export const choice = (label, name, options, value) => '<label class="field"><span>' + esc(label) + '</span><select name="' + name + '">' + Object.entries(options).map(([k, v]) => '<option value="' + esc(k) + '"' + (String(k) === String(value) ? " selected" : "") + ">" + esc(v) + "</option>").join("") + "</select></label>";

export function download(name, content, type = "text/plain;charset=utf-8") {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
export const fileName = (text) => (String(text).replace(/[^\p{L}\p{N} _-]+/gu, "").trim().replace(/\s+/g, "-").slice(0, 60) || "Projekt");
export async function copy(text, done = "Kopiert.") { try { await navigator.clipboard.writeText(text); toast(done); } catch { toast("Kopieren ist hier nicht erlaubt. Text bitte markieren und mit Strg+C kopieren.", { error: true }); } }
export const showDate = (value) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || ""); return m ? new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", year: "numeric" }).format(new Date(+m[1], +m[2] - 1, +m[3])) : ""; };
export const grow = (box) => { box.style.height = "auto"; box.style.height = box.scrollHeight + 2 + "px"; };
