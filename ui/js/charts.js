// Diagramme ohne Bibliothek. Farbe trägt nur Bedeutung: Gold Quellen, Blau Literatur.
import { $, $$, esc } from "./ui.js";

const nf = (n) => Number(n).toLocaleString("de-DE", { maximumFractionDigits: 1 });
const niceTop = (max) => { if (max <= 4) return 4; const p = 10 ** Math.floor(Math.log10(max)); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((v) => v >= max && Number.isInteger(v / (p >= 10 ? 1 : 0.5))) || Math.ceil(max); };

/** Rahmen: Überschrift nennt den Befund, die Tabelle steht auf Wunsch daneben. */
export function figure(title, body, { note = "", table, legend = [], wide = false, id = "" } = {}) {
  return '<figure class="chart' + (wide ? " wide" : "") + '"' + (id ? ' data-chart="' + id + '"' : "") + "><figcaption><h3>" + esc(title) + "</h3>" + (note ? "<p>" + esc(note) + "</p>" : "") + (legend.length > 1 ? '<div class="legend">' + legend.map(([name, cls]) => '<span><i class="' + cls + '"></i>' + esc(name) + "</span>").join("") + "</div>" : "") + "</figcaption>" + body +
    (table ? "<details><summary>Als Tabelle</summary><div class=\"table-scroll\"><table><thead><tr>" + table.head.map((h) => "<th>" + esc(h) + "</th>").join("") + "</tr></thead><tbody>" + table.rows.map((r) => "<tr>" + r.map((c, i) => (i ? "<td>" : '<th scope="row">') + esc(typeof c === "number" ? nf(c) : c) + (i ? "</td>" : "</th>")).join("") + "</tr>").join("") + "</tbody></table></div></details>" : "") + "</figure>";
}

/** Gestapelte Säulen. `series`: [{ name, cls, values }], `groups`: Beschriftungen. */
export function columns(groups, series, { height = 190, width = 640, every = 0, unit = "", key = "" } = {}) {
  const totals = groups.map((_, i) => series.reduce((s, x) => s + (x.values[i] || 0), 0)), top = niceTop(Math.max(1, ...totals));
  const left = 34, bottom = 24, plot = height - bottom - 12, step = (width - left) / groups.length, w = Math.min(46, Math.max(2, step - Math.max(2, step * 0.22))), y = (v) => 12 + plot - (v / top) * plot;
  const skip = every || Math.ceil(groups.length / Math.max(1, Math.floor((width - left) / 58)));
  const ticks = [0, top / 2, top];
  return '<div class="plot"><svg viewBox="0 0 ' + width + " " + height + '" role="img" aria-label="' + esc(series.map((s) => s.name).join(" und ") + " je Zeitraum, höchster Wert " + nf(Math.max(...totals))) + '">' +
    ticks.map((t) => '<line class="' + (t ? "grid" : "base") + '" x1="' + left + '" x2="' + width + '" y1="' + y(t) + '" y2="' + y(t) + '"/><text class="tick" x="' + (left - 7) + '" y="' + (y(t) + 4) + '" text-anchor="end">' + nf(t) + "</text>").join("") +
    groups.map((g, i) => {
      const x = left + i * step + (step - w) / 2; let base = 0; const parts = series.map((s) => [s, s.values[i] || 0]).filter(([, v]) => v > 0);
      const shapes = parts.map(([s, v], n) => { const y1 = y(base + v), y0 = y(base) - (n ? 2 : 0), h = Math.max(1.5, y0 - y1), last = n === parts.length - 1, r = last ? Math.min(4, w / 2, h) : 0; base += v; return '<path class="' + s.cls + '" d="M' + x + " " + (y1 + h) + "V" + (y1 + r) + (r ? "Q" + x + " " + y1 + " " + (x + r) + " " + y1 : "") + "H" + (x + w - r) + (r ? "Q" + (x + w) + " " + y1 + " " + (x + w) + " " + (y1 + r) : "") + "V" + (y1 + h) + 'Z"/>'; }).join("");
      const tip = g + "\n" + (parts.length ? parts.map(([s, v]) => s.name + ": " + nf(v) + unit).join("\n") : "nichts");
      return '<g class="col"' + (key && totals[i] ? ' data-pick="' + esc(key + ":" + g) + '" tabindex="0" role="button" aria-label="' + esc(tip.replace(/\n/g, ", ")) + '"' : "") + ' data-tip="' + esc(tip) + '"><rect class="target" x="' + (left + i * step) + '" y="0" width="' + step + '" height="' + (height - bottom) + '"/>' + shapes + "</g>" + (i % skip === 0 ? '<text class="tick" x="' + (x + w / 2) + '" y="' + (height - 7) + '" text-anchor="middle">' + esc(g) + "</text>" : "");
    }).join("") + "</svg></div>";
}

/** Waagerechte Balken mit direkter Beschriftung. `rows`: [Name, Wert, Hinweis?, Klasse?, Auswahl?]. */
export function bars(rows, { unit = "", cls = "c-main", max } = {}) {
  const top = max || Math.max(1, ...rows.map((r) => r[1]));
  return '<ol class="bars">' + rows.map(([name, value, hint, c, pick]) => { const tag = pick ? "button" : "div"; return "<li><" + tag + (pick ? ' type="button" data-pick="' + esc(pick) + '"' : "") + ' class="bar" data-tip="' + esc(name + "\n" + nf(value) + unit + (hint ? "\n" + hint : "")) + '"><span class="bar-name">' + esc(name) + '</span><span class="bar-track"><i class="' + (c || cls) + '" style="width:' + Math.max(0.6, (100 * value) / top) + '%"></i></span><span class="bar-value">' + nf(value) + unit + "</span></" + tag + "></li>"; }).join("") + "</ol>";
}

/** Verlauf als Treppe mit Fadenkreuz. `points`: [Zeit in ms, Wert]. */
export function curve(points, { height = 170, width = 640, format = (t) => new Date(t).toLocaleDateString("de-DE", { day: "numeric", month: "short" }), unit = "" } = {}) {
  const left = 40, bottom = 24, from = points[0][0], to = Math.max(points[points.length - 1][0], from + 1), top = niceTop(Math.max(...points.map((p) => p[1]))), x = (t) => left + ((t - from) / (to - from)) * (width - left - 12), y = (v) => 12 + (height - bottom - 12) * (1 - v / top);
  const d = points.map(([t, v], i) => (i ? "H" + x(t).toFixed(1) + "V" + y(v).toFixed(1) : "M" + x(t).toFixed(1) + " " + y(v).toFixed(1))).join("");
  const marks = [from, to].map((t, i) => '<text class="tick" x="' + x(t) + '" y="' + (height - 7) + '" text-anchor="' + (i ? "end" : "start") + '">' + esc(format(t)) + "</text>").join("");
  const end = points[points.length - 1];
  return '<div class="plot"><svg viewBox="0 0 ' + width + " " + height + '" role="img" aria-label="Verlauf bis ' + nf(end[1]) + unit + '" data-curve=\'' + esc(JSON.stringify(points.map(([t, v]) => [x(t), y(v), format(t) + "\n" + nf(v) + unit]))) + "'>" + [0, top / 2, top].map((t) => '<line class="' + (t ? "grid" : "base") + '" x1="' + left + '" x2="' + width + '" y1="' + y(t) + '" y2="' + y(t) + '"/><text class="tick" x="' + (left - 7) + '" y="' + (y(t) + 4) + '" text-anchor="end">' + nf(t) + "</text>").join("") +
    '<path class="area" d="' + d + "V" + y(0) + "H" + x(from) + 'Z"/><path class="line" d="' + d + '"/><circle class="end" cx="' + x(end[0]) + '" cy="' + y(end[1]) + '" r="4.5"/>' + marks + '<g class="cross" hidden><line y1="12" y2="' + (height - bottom) + '"/><circle r="4.5"/></g></svg></div>';
}

/** Hinweisfenster für alle Elemente mit data-tip. Einmal je Ansicht anmelden. */
export function tips(root) {
  let box = $("#tip"); if (!box) { box = document.createElement("div"); box.id = "tip"; box.hidden = true; document.body.append(box); }
  const show = (text, x, y) => { const [head, ...rest] = text.split("\n"); box.innerHTML = "<strong>" + esc(head) + "</strong>" + rest.map((l) => "<span>" + esc(l) + "</span>").join(""); box.hidden = false; box.style.left = Math.max(6, Math.min(x + 14, innerWidth - box.offsetWidth - 6)) + "px"; box.style.top = (y + 18 + box.offsetHeight > innerHeight ? y - box.offsetHeight - 10 : y + 18) + "px"; };
  const hide = () => { box.hidden = true; $$(".cross", root).forEach((c) => c.setAttribute("hidden", "")); };
  root.addEventListener("pointermove", (e) => {
    const svg = e.target.closest?.("svg[data-curve]");
    if (svg) { const r = svg.getBoundingClientRect(), at = ((e.clientX - r.left) / r.width) * svg.viewBox.baseVal.width, list = JSON.parse(svg.dataset.curve), p = list.reduce((a, b) => (Math.abs(b[0] - at) < Math.abs(a[0] - at) ? b : a)), cross = $(".cross", svg); cross.removeAttribute("hidden"); cross.setAttribute("transform", "translate(" + p[0] + " 0)"); $("circle", cross).setAttribute("cy", p[1]); return show(p[2], e.clientX, e.clientY); }
    const t = e.target.closest?.("[data-tip]"); if (t) show(t.dataset.tip, e.clientX, e.clientY); else hide();
  });
  root.addEventListener("pointerleave", hide);
  root.addEventListener("focusin", (e) => { const t = e.target.closest("[data-tip]"); if (t && t.matches(":focus-visible")) { const r = t.getBoundingClientRect(); show(t.dataset.tip, r.left + r.width / 2, r.top); } });
  root.addEventListener("focusout", hide);
  return hide;
}
