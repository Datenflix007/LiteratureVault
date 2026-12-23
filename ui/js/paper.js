// Dokumentmodell des Textes: Bereinigen, Gliederung, Zählung, LaTeX, Druck.
// Aus PaperMaker übernommen. Braucht DOM, aber keine Oberfläche.
import { esc } from "./ui.js";
import { bibKeys, bibliography, texEscape } from "./cite.js";

export const FONTS = { '"Times New Roman", Times, serif': "Times New Roman", '"EB Garamond", Garamond, serif': "Garamond", "Arial, Helvetica, sans-serif": "Arial", "Calibri, Carlito, sans-serif": "Calibri" };
export const paperDefaults = () => ({ fontFamily: '"Times New Roman", Times, serif', fontSize: 12, lineHeight: 1.5, align: "justify", marginTop: 2.5, marginRight: 4, marginBottom: 2.5, marginLeft: 2, footnoteSize: 10, charLimit: 0, tocDepth: 2, numberingStyle: "decimal", hyphenation: true });

const KEEP = { B: "strong", STRONG: "strong", I: "em", EM: "em", U: "u", H1: "h1", H2: "h2", H3: "h3", H4: "h3", BLOCKQUOTE: "blockquote", UL: "ul", OL: "ol", LI: "li", P: "p", BR: "br" };
const BLOCK = /^(DIV|SECTION|ARTICLE|TABLE|TR|HEADER|FOOTER|MAIN|FIGURE|DD|DT)$/;
/** Nur die Auszeichnungen behalten, die der Text kennt. Gilt für Einfügen und Laden. */
export function sanitize(html) {
  const source = new DOMParser().parseFromString(html || "", "text/html").body, out = document.createElement("div");
  const walk = (from, to) => {
    for (const node of from.childNodes) {
      if (node.nodeType === 3) { to.append(node.textContent.replace(/[\r\n\t]+/g, " ")); continue; }
      if (node.nodeType !== 1 || /^(SCRIPT|STYLE|META|LINK|TITLE|TEMPLATE|IFRAME|OBJECT|SVG|MATH)$/i.test(node.tagName)) continue;
      const id = node.tagName === "SUP" && (node.dataset.fn || node.dataset.footnoteId);
      if (id && /^[\w:-]+$/.test(id)) { to.append(mark(id)); continue; }
      const style = node.getAttribute("style") || "";
      let name = KEEP[node.tagName] || (BLOCK.test(node.tagName) && ![...node.children].some((c) => KEEP[c.tagName]?.length > 1 && /^(p|h|ul|ol|bl)/.test(KEEP[c.tagName])) ? "p" : "");
      if (!name && /font-style:\s*italic/i.test(style)) name = "em";
      if (!name && /font-weight:\s*(bold|[6-9]00)/i.test(style)) name = "strong";
      // Keine Blöcke in Überschriften oder Absätzen verschachteln.
      if (/^(p|h[1-3]|ul|ol|blockquote)$/.test(name) && /^(P|H[1-3])$/.test(to.tagName)) name = "";
      if (!name || (name === "strong" && /font-weight:\s*normal/i.test(style))) { walk(node, to); continue; }
      const copy = document.createElement(name);
      walk(node, copy);
      to.append(copy);
    }
  };
  walk(source, out);
  return out.innerHTML;
}

export function mark(id) { const sup = document.createElement("sup"); sup.className = "fn"; sup.dataset.fn = id; sup.contentEditable = "false"; sup.textContent = "?"; return sup; }
export const marks = (editor) => [...editor.querySelectorAll("sup.fn[data-fn]")];

const roman = (n) => [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]].reduce((s, [v, r]) => { while (n >= v) { s += r; n -= v; } return s; }, "");
export function headings(editor, settings) {
  const counters = [0, 0, 0];
  return [...editor.querySelectorAll("h1,h2,h3")].filter((h) => h.textContent.trim()).map((element) => {
    const level = Number(element.tagName[1]);
    counters[level - 1] += 1; counters.fill(0, level);
    const parts = counters.slice(0, level).map((n) => String(n || 1));
    if (settings.numberingStyle === "roman") parts[0] = roman(counters[0] || 1);
    if (settings.numberingStyle === "alpha") parts[0] = String.fromCharCode(64 + (counters[0] || 1));
    return { element, level, number: settings.numberingStyle === "none" ? "" : parts.join("."), title: element.textContent.replace(/\s+/g, " ").trim() };
  });
}

export function counts(editor, notes) {
  const clone = editor.cloneNode(true);
  clone.querySelectorAll("sup.fn").forEach((n) => n.remove());
  const body = [...clone.childNodes].map((n) => n.textContent).join(" ").replace(/\s+/g, " ").trim(), foot = notes.join(" ");
  return { body: body.length, bodyTight: body.replace(/\s/g, "").length, all: body.length + foot.length, allTight: (body + foot).replace(/\s/g, "").length, words: body ? body.split(" ").length : 0 };
}

/** Absätze mit Auszeichnung für den Word-Export. */
export function toBlocks(editor) {
  const blocks = [];
  let note = 0, list = -1;
  const runs = (node, style = {}) => [...node.childNodes].flatMap((n) => {
    if (n.nodeType === 3) return n.textContent ? [{ text: n.textContent.replace(/\s+/g, " "), ...style }] : [];
    if (n.nodeType !== 1) return [];
    if (n.matches("sup.fn")) return [{ note: (note += 1) }];
    if (n.tagName === "BR") return n.nextSibling ? [{ br: true }] : [];
    return runs(n, { ...style, ...({ STRONG: { b: true }, B: { b: true }, EM: { i: true }, I: { i: true }, U: { u: true } }[n.tagName] || {}) });
  });
  const push = (tag, node, extra) => { const r = runs(node); if (r.some((x) => x.note || x.text?.trim())) blocks.push({ tag, runs: r, ...extra }); };
  for (const node of editor.childNodes) {
    if (node.nodeType === 3) { if (node.textContent.trim()) blocks.push({ tag: "p", runs: [{ text: node.textContent }] }); continue; }
    if (node.nodeType !== 1) continue;
    const tag = node.tagName;
    if (tag === "UL") [...node.children].forEach((li) => push("li", li));
    else if (tag === "OL") { list += 1; [...node.children].forEach((li) => push("oli", li, { list })); }
    else if (tag === "BLOCKQUOTE") { const inner = [...node.children].filter((c) => c.tagName === "P"); inner.length ? inner.forEach((p) => push("quote", p)) : push("quote", node); }
    else if (/^H[1-3]$/.test(tag)) push(tag.toLowerCase(), node);
    else if (/^(STRONG|EM|U|B|I|SUP)$/.test(tag)) { const holder = document.createElement("p"); holder.append(node.cloneNode(true)); push("p", holder); }
    else push("p", node);
  }
  return blocks;
}

const tex = (value) => texEscape(value).replace(/„([^“]*)“/g, "\\enquote{$1}").replace(/\u00a0/g, "~");
export function toLatex(editor, { meta, settings, notes, refs }) {
  const s = settings, star = s.numberingStyle === "none" ? "*" : "";
  let index = 0;
  const node = (n) => {
    if (n.nodeType === 3) return tex(n.textContent.replace(/\s+/g, " "));
    if (n.nodeType !== 1) return "";
    if (n.matches("sup.fn")) return "\\footnote{" + tex(notes[index++] || "") + "}";
    const inner = [...n.childNodes].map(node).join("");
    const items = () => [...n.children].map((li) => "  \\item " + [...li.childNodes].map(node).join("").trim()).join("\n");
    switch (n.tagName) {
      case "BR": return n.nextSibling ? "\\\\\n" : "";
      case "STRONG": case "B": return "\\textbf{" + inner + "}";
      case "EM": case "I": return "\\emph{" + inner + "}";
      case "U": return "\\underline{" + inner + "}";
      case "H1": return "\n\\section" + star + "{" + inner + "}\n\n";
      case "H2": return "\n\\subsection" + star + "{" + inner + "}\n\n";
      case "H3": return "\n\\subsubsection" + star + "{" + inner + "}\n\n";
      case "BLOCKQUOTE": return "\\begin{quote}\n" + inner.trim() + "\n\\end{quote}\n\n";
      case "UL": return "\\begin{itemize}\n" + items() + "\n\\end{itemize}\n\n";
      case "OL": return "\\begin{enumerate}\n" + items() + "\n\\end{enumerate}\n\n";
      default: return inner.trim() ? inner + "\n\n" : "";
    }
  };
  const body = [...editor.childNodes].map(node).join("").replace(/\n{3,}/g, "\n\n").trim();
  const lists = bibliography(refs, settings);
  const list = (title, lines) => (lines.length ? "\\subsection*{" + title + "}\n\\begin{description}[style=unboxed,leftmargin=1cm,itemsep=2pt,font=\\normalfont]\n" + lines.map((l) => "  \\item[] \\hspace*{-1cm}" + tex(l)).join("\n") + "\n\\end{description}\n" : "");
  const font = /Garamond/.test(s.fontFamily) ? "\\usepackage{ebgaramond}" : /Arial|Calibri/.test(s.fontFamily) ? "\\usepackage{helvet}\n\\renewcommand{\\familydefault}{\\sfdefault}" : "\\usepackage{mathptmx}";
  const row = (k, v) => (v ? k + ": & " + tex(v) + " \\\\\n" : "");
  return "% Erzeugt mit LiteratureVault. Übersetzen: latexmk -pdf main.tex\n\\documentclass[" + Math.min(12, Math.max(10, Math.round(s.fontSize))) + "pt,a4paper]{article}\n\\usepackage[T1]{fontenc}\n\\usepackage[utf8]{inputenc}\n\\usepackage[ngerman]{babel}\n" + font + "\n\\usepackage[autostyle=true,german=quotes]{csquotes}\n\\usepackage{setspace,enumitem}\n\\usepackage[left=" + s.marginLeft + "cm,right=" + s.marginRight + "cm,top=" + s.marginTop + "cm,bottom=" + s.marginBottom + "cm]{geometry}\n\\usepackage[hidelinks]{hyperref}\n\\setcounter{tocdepth}{" + s.tocDepth + "}\n" + (s.numberingStyle === "roman" ? "\\renewcommand{\\thesection}{\\Roman{section}}\n" : s.numberingStyle === "alpha" ? "\\renewcommand{\\thesection}{\\Alph{section}}\n" : "") + (s.align === "justify" ? "" : "\\AtBeginDocument{\\raggedright}\n") +
    "\n\\begin{document}\n\\begin{titlepage}\n\\noindent " + [meta.university, meta.institute, meta.semester, meta.course, meta.lecturer].filter(Boolean).map(tex).join("\\\\\n") + "\n\\vfill\n\\begin{center}\n{\\LARGE\\bfseries " + tex(meta.title) + "}" + (meta.subtitle ? "\\\\[0.6cm]\n{\\large " + tex(meta.subtitle) + "}" : "") + "\n\\end{center}\n\\vfill\n\\noindent\\begin{tabular}{@{}ll}\n" + row("Name", meta.author) + row("Matrikelnummer", meta.matriculation) + row("Studiengang", meta.study) + row("Fachsemester", meta.studySemester) + row("E-Mail", meta.email) + row("Anschrift", meta.address) + row("Abgabe", meta.submission) + "\\end{tabular}\n\\end{titlepage}\n\n\\tableofcontents\n\\newpage\n\\setstretch{" + (s.lineHeight / 1.2).toFixed(2) + "}\n\n" + body + "\n\n" +
    (refs.length ? "\\newpage\n\\singlespacing\n\\section*{Quellen- und Literaturverzeichnis}\n\\addcontentsline{toc}{section}{Quellen- und Literaturverzeichnis}\n" + list("Ungedruckte Quellen", lists.unprinted) + list("Gedruckte Quellen", lists.printed) + list("Literatur", lists.literature) : "") + "\n\\end{document}\n";
}

/** LaTeX einlesen: Überschriften, Auszeichnung, Listen und Fußnoten. */
export function fromLatex(source) {
  const brace = (text, start) => { let depth = 0; for (let i = start; i < text.length; i += 1) { if (text[i] === "\\") { i += 1; continue; } if (text[i] === "{") depth += 1; if (text[i] === "}" && (depth -= 1) === 0) return [text.slice(start + 1, i), i + 1]; } return null; };
  const command = (text, name, replace) => {
    let out = "", at = 0;
    const find = new RegExp("\\\\" + name + "\\*?(?:\\[[^\\]]*\\])?\\s*(?=\\{)", "g");
    for (let m; (find.lastIndex = at, m = find.exec(text)); ) { const got = brace(text, m.index + m[0].length); if (!got) break; out += text.slice(at, m.index) + replace(got[0]); at = got[1]; }
    return out + text.slice(at);
  };
  const pick = (name) => { let value = ""; command(source, name, (v) => { value ||= v; return ""; }); return value; };
  const plain = (v) => { const box = document.createElement("div"); box.innerHTML = inline(v); return box.textContent.trim(); };
  const inline = (v) => {
    let t = esc(v.replace(/\\enquote\{([^{}]*)\}/g, "„$1“").replace(/``/g, "„").replace(/''/g, "“").replace(/"a/g, "ä").replace(/"o/g, "ö").replace(/"u/g, "ü").replace(/"s/g, "ß"));
    t = command(t, "textbf", (x) => "<strong>" + x + "</strong>"); t = command(t, "(?:emph|textit)", (x) => "<em>" + x + "</em>"); t = command(t, "underline", (x) => "<u>" + x + "</u>");
    return t.replace(/---/g, "—").replace(/--/g, "–").replace(/~/g, "\u00a0").replace(/\\\\/g, "<br>").replace(/\\(&amp;|[%$#_{}])/g, "$1").replace(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])?/g, "").replace(/[{}]/g, "").replace(/@@FN(\w+)@@/g, '<sup class="fn" data-fn="$1"></sup>');
  };
  const footnotes = [];
  let body = (/\\begin\{document\}([\s\S]*?)\\end\{document\}/.exec(source) || [, source])[1].replace(/(^|[^\\])%.*$/gm, "$1").replace(/\\begin\{titlepage\}[\s\S]*?\\end\{titlepage\}/g, "").replace(/\\(tableofcontents|newpage|clearpage|maketitle|printbibliography)(\[[^\]]*\])?/g, "");
  body = command(body, "footnote", (v) => { const id = "tex" + footnotes.length + Date.now().toString(36); footnotes.push({ id, refId: "", custom: plain(v) }); return "@@FN" + id + "@@"; });
  for (const [name, tag] of [["(?:chapter|section)", "h1"], ["subsection", "h2"], ["subsubsection", "h3"]]) body = command(body, name, (v) => "\n\n@@" + tag + "@@" + v + "\n\n");
  body = body.replace(/\\begin\{(itemize|enumerate)\}([\s\S]*?)\\end\{\1\}/g, (_, kind, inner) => "\n\n@@" + (kind === "itemize" ? "ul" : "ol") + "@@" + inner.trim().replace(/\n{2,}/g, "\n") + "\n\n").replace(/\\begin\{quot(?:e|ation)\}([\s\S]*?)\\end\{quot(?:e|ation)\}/g, (_, inner) => "\n\n@@blockquote@@" + inner.trim().replace(/\n{2,}/g, "\n") + "\n\n");
  const html = body.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).map((b) => {
    const m = /^@@(h1|h2|h3|ul|ol|blockquote)@@([\s\S]*)$/.exec(b);
    if (!m) { const t = inline(b.replace(/\n/g, " ")).trim(); return t ? "<p>" + t + "</p>" : ""; }
    if (m[1] === "ul" || m[1] === "ol") return "<" + m[1] + ">" + m[2].split(/\\item\b/).slice(1).map((i) => "<li>" + inline(i.replace(/\n/g, " ").trim()) + "</li>").join("") + "</" + m[1] + ">";
    return "<" + m[1] + ">" + inline(m[2].replace(/\n/g, " ")) + "</" + m[1] + ">";
  }).join("");
  return { html, footnotes, title: plain(pick("title")), author: plain(pick("author")) };
}

export function printHtml(editor, { meta, settings, notes, refs }) {
  const clone = editor.cloneNode(true), list = headings(clone, settings), b = bibliography(refs, settings);
  list.forEach((h) => { if (h.number) h.element.prepend(h.number + "\u2002"); });
  marks(clone).forEach((m, i) => { m.textContent = i + 1; });
  const group = (title, lines) => (lines.length ? "<h2>" + title + "</h2>" + lines.map((l) => '<p class="bib">' + esc(l) + "</p>").join("") : "");
  const row = (k, v) => (v ? "<dt>" + k + "</dt><dd>" + esc(v) + "</dd>" : "");
  return '<section class="p-title"><div>' + [meta.university, meta.institute, meta.semester, meta.course, meta.lecturer].filter(Boolean).map(esc).join("<br>") + "</div><div><h1>" + esc(meta.title) + "</h1><p>" + esc(meta.subtitle) + "</p></div><dl>" + row("Name", meta.author) + row("Matrikelnummer", meta.matriculation) + row("Studiengang", meta.study) + row("Fachsemester", meta.studySemester) + row("E-Mail", meta.email) + row("Anschrift", meta.address) + row("Abgabe", meta.submission) + '</dl></section><section class="p-toc"><h1>Inhalt</h1>' + list.filter((h) => h.level <= settings.tocDepth).map((h) => '<p class="l' + h.level + '">' + esc((h.number + " " + h.title).trim()) + "</p>").join("") + '</section><section class="p-body">' + clone.innerHTML + "</section>" + (notes.length ? '<section class="p-notes"><h1>Anmerkungen</h1><ol>' + notes.map((n) => "<li>" + esc(n) + "</li>").join("") + "</ol></section>" : "") + (refs.length ? '<section class="p-bib"><h1>Quellen- und Literaturverzeichnis</h1>' + group("Ungedruckte Quellen", b.unprinted) + group("Gedruckte Quellen", b.printed) + group("Literatur", b.literature) + "</section>" : "");
}
export { bibKeys };
