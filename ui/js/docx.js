// Word-Export mit echten Fußnoten, ohne fremde Bibliothek: ein kleiner
// ZIP-Schreiber (unkomprimiert) und die nötigen OOXML-Teile.
const encoder = new TextEncoder();
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (bytes) => { let c = 0xffffffff; for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function zip(files, now = new Date()) {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts = [], central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const path = encoder.encode(name), data = typeof content === "string" ? encoder.encode(content) : content, crc = crc32(data);
    const header = (signature, extra) => {
      const view = new DataView(new ArrayBuffer(extra ? 46 : 30));
      let at = 0;
      const u16 = (v) => { view.setUint16(at, v, true); at += 2; }, u32 = (v) => { view.setUint32(at, v, true); at += 4; };
      u32(signature); if (extra) u16(20); u16(20); u16(0x0800); u16(0); u16(time); u16(date); u32(crc); u32(data.length); u32(data.length); u16(path.length); u16(0);
      if (extra) { u16(0); u16(0); u16(0); u32(0); u32(offset); }
      return new Uint8Array(view.buffer);
    };
    const localHeader = header(0x04034b50, false);
    central.push(header(0x02014b50, true), path);
    parts.push(localHeader, path, data);
    offset += localHeader.length + path.length + data.length;
  }
  const size = central.reduce((n, p) => n + p.length, 0), count = Object.keys(files).length;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, count, true); end.setUint16(10, count, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}

const xml = (v) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const twips = (cm) => Math.round(Number(cm) * 567);

const run = (r) => {
  if (r.note) return '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="' + r.note + '"/></w:r>';
  if (r.br) return "<w:r><w:br/></w:r>";
  const props = (r.b ? "<w:b/>" : "") + (r.i ? "<w:i/>" : "") + (r.u ? '<w:u w:val="single"/>' : "");
  return "<w:r>" + (props ? "<w:rPr>" + props + "</w:rPr>" : "") + '<w:t xml:space="preserve">' + xml(r.text) + "</w:t></w:r>";
};
const paragraph = (runs, style, props = "") => "<w:p><w:pPr>" + (style ? '<w:pStyle w:val="' + style + '"/>' : "") + props + "</w:pPr>" + runs.map(run).join("") + "</w:p>";
const text = (value, extra = {}) => [{ text: value, ...extra }];
const field = (code, shown) => '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r><w:r><w:instrText xml:space="preserve"> ' + code + ' </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>' + shown + '</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>';

/** blocks: [{ tag: "h1"|"h2"|"h3"|"p"|"quote"|"li"|"oli", runs }], notes: [string], bibliography: [{ title, lines }] */
export function buildDocx({ meta, settings, blocks, notes, bibliography }) {
  const font = /Garamond/.test(settings.fontFamily) ? "Garamond" : /Arial/.test(settings.fontFamily) ? "Arial" : /Calibri/.test(settings.fontFamily) ? "Calibri" : "Times New Roman";
  const size = Math.round(settings.fontSize * 2), small = Math.round(settings.footnoteSize * 2);
  const align = settings.align === "justify" ? "both" : settings.align || "both";
  const numbered = settings.numberingStyle !== "none";
  const section = (extra) => '<w:sectPr>' + extra + '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="' + twips(settings.marginTop) + '" w:right="' + twips(settings.marginRight) + '" w:bottom="' + twips(settings.marginBottom) + '" w:left="' + twips(settings.marginLeft) + '" w:header="709" w:footer="709" w:gutter="0"/>';
  const title = [
    ...[meta.university, meta.institute, meta.semester, meta.course, meta.lecturer].filter(Boolean).map((l) => paragraph(text(l), "Titelangaben")),
    paragraph(text(meta.title || "Ohne Titel"), "Title"), meta.subtitle ? paragraph(text(meta.subtitle), "Subtitle") : "",
    ...[["Name", meta.author], ["Matrikelnummer", meta.matriculation], ["Studiengang", meta.study], ["Fachsemester", meta.studySemester], ["E-Mail", meta.email], ["Anschrift", meta.address], ["Abgabe", meta.submission]].filter(([, v]) => v).map(([k, v]) => paragraph(text(k + ": " + v), "Titelangaben"))
  ].join("");
  const toc = paragraph(text("Inhaltsverzeichnis"), "Verzeichnistitel") + "<w:p>" + field('TOC \\o "1-' + settings.tocDepth + '" \\h \\z \\u', "In Word: Rechtsklick, „Felder aktualisieren“") + "</w:p>";
  const styles = { h1: "Heading1", h2: "Heading2", h3: "Heading3", quote: "Quote", li: "ListParagraph", oli: "ListParagraph" };
  const body = blocks.map((b) => paragraph(b.runs, styles[b.tag] || "", b.tag === "li" ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>' : b.tag === "oli" ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="' + (3 + (b.list || 0)) + '"/></w:numPr>' : "")).join("");
  const lists = Math.max(0, ...blocks.map((b) => (b.tag === "oli" ? (b.list || 0) + 1 : 0)));
  const refs = bibliography.filter((g) => g.lines.length);
  const end = refs.length ? paragraph(text("Quellen- und Literaturverzeichnis"), "Verzeichnistitel", "<w:pageBreakBefore/><w:outlineLvl w:val=\"0\"/>") + refs.map((g) => paragraph(text(g.title), "Verzeichnisgruppe") + g.lines.map((l) => paragraph(text(l), "Bibliography")).join("")).join("") : "";
  const document = HEAD + "<w:document " + W + "><w:body>" + title + "<w:p><w:pPr>" + section("") + "</w:sectPr></w:pPr></w:p>" + toc + "<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>" + body + end + section('<w:footerReference w:type="default" r:id="rId4"/>') + "</w:sectPr></w:body></w:document>";
  const base = '<w:rFonts w:ascii="' + font + '" w:hAnsi="' + font + '" w:cs="' + font + '" w:eastAsia="' + font + '"/>';
  const spacing = '<w:spacing w:before="0" w:after="120" w:line="' + Math.round(settings.lineHeight * 240) + '" w:lineRule="auto"/>';
  const style = (id, name, p, r = "", type = "paragraph", based = "Normal") => '<w:style w:type="' + type + '" w:styleId="' + id + '"><w:name w:val="' + name + '"/>' + (based ? '<w:basedOn w:val="' + based + '"/>' : "") + (p ? "<w:pPr>" + p + "</w:pPr>" : "") + (r ? "<w:rPr>" + r + "</w:rPr>" : "") + "</w:style>";
  const heading = (n, s) => style("Heading" + n, "heading " + n, "<w:keepNext/>" + (numbered ? '<w:numPr><w:ilvl w:val="' + (n - 1) + '"/><w:numId w:val="1"/></w:numPr>' : "") + '<w:spacing w:before="' + (n === 1 ? 360 : 240) + '" w:after="120" w:line="276" w:lineRule="auto"/><w:jc w:val="left"/><w:outlineLvl w:val="' + (n - 1) + '"/>', '<w:b/><w:sz w:val="' + s + '"/>');
  const stylesXml = HEAD + "<w:styles " + W + "><w:docDefaults><w:rPrDefault><w:rPr>" + base + '<w:sz w:val="' + size + '"/><w:szCs w:val="' + size + '"/><w:lang w:val="de-DE"/></w:rPr></w:rPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr>' + spacing + '<w:jc w:val="' + align + '"/></w:pPr></w:style>' + heading(1, size + 6) + heading(2, size + 2) + heading(3, size) +
    style("Title", "Title", '<w:spacing w:before="3400" w:after="200" w:line="276" w:lineRule="auto"/><w:jc w:val="center"/>', '<w:b/><w:sz w:val="36"/>') + style("Subtitle", "Subtitle", '<w:spacing w:before="0" w:after="3400"/><w:jc w:val="center"/>', '<w:sz w:val="26"/>') +
    style("Titelangaben", "Titelangaben", '<w:spacing w:before="0" w:after="40" w:line="276" w:lineRule="auto"/><w:jc w:val="left"/>') + style("Verzeichnistitel", "Verzeichnistitel", '<w:keepNext/><w:spacing w:before="0" w:after="200"/><w:jc w:val="left"/>', '<w:b/><w:sz w:val="' + (size + 6) + '"/>') +
    style("Verzeichnisgruppe", "Verzeichnisgruppe", '<w:keepNext/><w:spacing w:before="200" w:after="80"/><w:jc w:val="left"/>', "<w:b/>") + style("Bibliography", "Bibliography", '<w:spacing w:before="0" w:after="100" w:line="264" w:lineRule="auto"/><w:ind w:left="567" w:hanging="567"/><w:jc w:val="left"/>') +
    style("Quote", "Quote", '<w:spacing w:before="60" w:after="160" w:line="264" w:lineRule="auto"/><w:ind w:left="567"/>', '<w:sz w:val="' + (size - 2) + '"/>') + style("ListParagraph", "List Paragraph", '<w:ind w:left="567"/>') +
    style("TOC1", "toc 1", '<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="' + (11906 - twips(settings.marginLeft) - twips(settings.marginRight)) + '"/></w:tabs>') + style("TOC2", "toc 2", '<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="' + (11906 - twips(settings.marginLeft) - twips(settings.marginRight)) + '"/></w:tabs><w:ind w:left="240"/>') +
    style("Footer", "footer", '<w:spacing w:before="0" w:after="0"/><w:jc w:val="right"/>') + style("FootnoteText", "footnote text", '<w:spacing w:before="0" w:after="40" w:line="240" w:lineRule="auto"/>', '<w:sz w:val="' + small + '"/>') +
    style("FootnoteReference", "footnote reference", "", '<w:vertAlign w:val="superscript"/>', "character", "") + "</w:styles>";
  const level = (i, format, value, ind) => '<w:lvl w:ilvl="' + i + '"><w:start w:val="1"/><w:numFmt w:val="' + format + '"/><w:lvlText w:val="' + value + '"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="' + ind + '" w:hanging="' + ind + '"/></w:pPr></w:lvl>';
  const top = { roman: "upperRoman", alpha: "upperLetter" }[settings.numberingStyle] || "decimal";
  const numbering = HEAD + "<w:numbering " + W + '><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="multilevel"/>' + level(0, top, "%1", 567) + level(1, "decimal", "%1.%2", 567) + level(2, "decimal", "%1.%2.%3", 709) + '</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>' + level(0, "bullet", "–", 567) + '</w:abstractNum><w:abstractNum w:abstractNumId="2"><w:multiLevelType w:val="hybridMultilevel"/>' + level(0, "decimal", "%1.", 567) + "</w:abstractNum>" +
    '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>' + Array.from({ length: Math.max(1, lists) }, (_, i) => '<w:num w:numId="' + (3 + i) + '"><w:abstractNumId w:val="2"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>').join("") + "</w:numbering>";
  const footnotes = HEAD + "<w:footnotes " + W + '><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>' +
    notes.map((n, i) => '<w:footnote w:id="' + (i + 1) + '"><w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr><w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> ' + xml(n) + "</w:t></w:r></w:p></w:footnote>").join("") + "</w:footnotes>";
  const O = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/", M = "application/vnd.openxmlformats-officedocument.wordprocessingml.";
  const rel = (id, type, target) => '<Relationship Id="' + id + '" Type="' + O + type + '" Target="' + target + '"/>';
  return zip({
    "[Content_Types].xml": HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="' + M + 'document.main+xml"/>' + [["styles", "styles"], ["footnotes", "footnotes"], ["numbering", "numbering"], ["footer1", "footer"], ["settings", "settings"]].map(([p, t]) => '<Override PartName="/word/' + p + '.xml" ContentType="' + M + t + '+xml"/>').join("") + "</Types>",
    "_rels/.rels": HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + rel("rId1", "officeDocument", "word/document.xml") + "</Relationships>",
    "word/_rels/document.xml.rels": HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + rel("rId1", "styles", "styles.xml") + rel("rId2", "footnotes", "footnotes.xml") + rel("rId3", "numbering", "numbering.xml") + rel("rId4", "footer", "footer1.xml") + rel("rId5", "settings", "settings.xml") + "</Relationships>",
    "word/document.xml": document, "word/styles.xml": stylesXml, "word/footnotes.xml": footnotes, "word/numbering.xml": numbering,
    "word/footer1.xml": HEAD + "<w:ftr " + W + '><w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr>' + field("PAGE", "1") + "</w:p></w:ftr>",
    "word/settings.xml": HEAD + "<w:settings " + W + '><w:updateFields w:val="true"/>' + (settings.hyphenation ? "<w:autoHyphenation/>" : "") + '<w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr></w:settings>'
  });
}
