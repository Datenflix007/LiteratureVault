// NSDAP-Mitgliederkartei (NARA A3340): Rollenauswahl und Kartensuche.
// Portiert aus NARA-Trace und archive-tracer. Neu: Geburtsdatum und
// Mitgliedsnummer werden feldnah aus dem OCR-Text gelesen und als Beleg für
// oder gegen eine Zuordnung ausgewiesen.
import { fold, foldLoose, nameVariants, surnames, clean } from "./names.js";

export const MANIFEST_URL = "https://raw.githubusercontent.com/usnationalarchives/nsdap/main/docs/nsdap.json";
const S3 = "https://nara-nsdap.s3.us-east-2.amazonaws.com";
export const COLLECTIONS = { MFKL: "NSDAP-Zentralkartei (MFKL)", MFOK: "NSDAP-Ortsgruppenkartei (MFOK)" };
const ROLLS_WITHOUT_FIRST_NAME = 3;

const rollKey = (value) => fold(value).replace(/tz/g, "z");

export function parseManifest(data) {
  if (!Array.isArray(data)) throw new Error("Das Rollenverzeichnis der NARA hat ein unerwartetes Format.");
  return data.flatMap((entry) => {
    const collection = String(entry?.agency ?? "").toUpperCase();
    if (!COLLECTIONS[collection] || !entry.id || !entry.box || !entry.title || !entry.s3) return [];
    const cut = entry.title.indexOf(" - ");
    return [{
      naid: String(entry.id), collection, box: entry.box, title: entry.title, s3: entry.s3,
      start: cut < 0 ? "" : rollKey(entry.title.slice(0, cut)), end: cut < 0 ? "" : rollKey(entry.title.slice(cut + 3))
    }];
  });
}

export function levenshteinRatio(a, b) {
  if (!a.length && !b.length) return 1;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return 1 - row[b.length] / Math.max(a.length, b.length);
}

/** Rollen, in die der Name alphabetisch fällt, samt Nachbarrollen. Nie der ganze Bestand. */
export function selectRolls(rolls, surname, firstName = "", neighbours = 1) {
  const surnameKey = rollKey(surname);
  if (!surnameKey) return [];
  const key = rollKey(surname + " " + firstName);
  const chosen = [];
  for (const collection of Object.keys(COLLECTIONS)) {
    const list = rolls.filter((roll) => roll.collection === collection);
    if (!rollKey(firstName)) {
      const first = list.findIndex((r) => [r.start, r.end].some((k) => k === surnameKey || k.startsWith(surnameKey + " ")));
      if (first >= 0) { chosen.push(...list.slice(first, first + ROLLS_WITHOUT_FIRST_NAME)); continue; }
    }
    let hits = list.flatMap((r, i) => (r.start && r.end && r.start <= key && key <= r.end ? [i] : []));
    if (hits.length > 1) {
      const near = (i) => Math.max(levenshteinRatio(key, list[i].start), levenshteinRatio(key, list[i].end));
      hits = [hits.reduce((best, i) => (near(i) > near(best) ? i : best))];
    }
    if (!hits.length) {
      const bounded = list.map((r, i) => [i, r]).filter(([, r]) => r.start && r.end);
      if (bounded.length) {
        const after = bounded.find(([, r]) => key < r.start);
        hits = [after ? Math.max(0, after[0] - 1) : bounded[bounded.length - 1][0]];
      }
    }
    hits.forEach((i) => chosen.push(...list.slice(Math.max(0, i - neighbours), i + neighbours + 1)));
  }
  const seen = new Set();
  return chosen.filter((r) => !seen.has(r.naid) && seen.add(r.naid));
}

export function rollUrl(roll) {
  const path = roll.s3.replace(/^s3:\/\/nara-nsdap\//, "").replace(/^\/+|\/+$/g, "");
  if (!/^[A-Za-z0-9/_-]+$/.test(path)) throw new Error("Die Rolle liegt nicht im öffentlichen NARA-Datensatz.");
  return S3 + "/" + path + "/" + encodeURIComponent(roll.naid) + ".json";
}

export const catalogUrl = (naid, page) => "https://catalog.archives.gov/id/" + encodeURIComponent(naid) + (page ? "?objectPage=" + page : "");

export function parseRoll(data, roll) {
  const objects = data?._source?.record?.digitalObjects;
  if (!Array.isArray(objects)) throw new Error("Die Rollendatei enthält keine Kartenbilder.");
  return objects.map((o, i) => ({
    roll, number: i + 1, objectId: String(o.objectId ?? ""), filename: String(o.objectFilename ?? ""),
    text: String(o.extractedText ?? "").trim()
  }));
}

const DATE = /(\d{1,2})\s?[.,]\s?(\d{1,2})\s?[.,]\s?(\d{4}|\d{2})(?!\d)/;

function toIso(match) {
  const [, d, m, y] = match;
  const year = y.length === 4 ? Number(y) : Number(y) >= 28 ? 1800 + Number(y) : 1900 + Number(y);
  if (Number(m) < 1 || Number(m) > 12 || Number(d) < 1 || Number(d) > 31) return "";
  return year + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
}

/** Kartenfelder aus dem OCR-Text. Frakturfehler („Beb.-Datum“) sind berücksichtigt. */
export function readCard(text) {
  const flat = text.replace(/\r?\n/g, " ");
  const result = { birthDate: "", number: "" };
  const label = /[GB]eb\w{0,6}\.?\s?-?\s?Dat[uo]m\s?:?/i.exec(flat);
  if (label) {
    const end = label.index + label[0].length;
    const after = DATE.exec(flat.slice(end, end + 28));
    const before = DATE.exec(flat.slice(Math.max(0, label.index - 14), label.index));
    result.birthDate = (after && toIso(after)) || (before && toIso(before)) || "";
  }
  const number = /(?:Mitgl\.?\s?-?\s?Nr|[MRN9]t?r)\.?\s?:?\.?\s*(\d[\d. ]{4,9}\d)/i.exec(flat);
  if (number) result.number = number[1].replace(/\D/g, "");
  return result;
}

export function weighCard(text, person) {
  const card = readCard(text);
  const pro = [], contra = [];
  const wantedYear = person.birthDate ? person.birthDate.slice(0, 4) : String(person.birthYear || "");
  if (card.birthDate && (person.birthDate || wantedYear)) {
    const shown = card.birthDate.split("-").reverse().join(".");
    if (person.birthDate && card.birthDate === person.birthDate) pro.push("Geburtsdatum stimmt überein (" + shown + ")");
    else if (person.birthDate) contra.push("anderes Geburtsdatum auf der Karte (" + shown + ")");
    else if (Math.abs(Number(card.birthDate.slice(0, 4)) - Number(wantedYear)) <= 1) pro.push("Geburtsjahr passt (" + shown + ")");
    else contra.push("anderes Geburtsjahr auf der Karte (" + shown + ")");
  }
  const number = clean(person.membershipNumber).replace(/\D/g, "");
  if (number.length >= 3) {
    if (card.number === number || new RegExp("(?<!\\d)" + number.split("").join("[. ]?") + "(?!\\d)").test(text)) pro.push("Mitgliedsnummer " + number + " gefunden");
    else if (card.number.length >= 5) contra.push("andere Mitgliedsnummer erkannt (" + card.number + ")");
  }
  const folded = " " + foldLoose(text) + " ";
  for (const [label, place] of [["Geburtsort", person.birthPlace], ["Wohnort", person.residence]]) {
    const key = foldLoose(place || "");
    if (key.length > 2 && folded.includes(" " + key + " ")) pro.push(label + " " + clean(place) + " steht auf der Karte");
  }
  return { card, pro, contra };
}

function excerpt(text, key) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const start = Math.max(0, lines.findIndex((l) => foldLoose(l).includes(key)));
  const out = lines.slice(start, start + 4).join(" / ");
  return out.length > 200 ? out.slice(0, 199) + "…" : out;
}

const looksLikeFront = (text) => /(^|\n)\s*(Name|Mame|Nane)\s*:/i.test(text) || /[GB]eb\w{0,6}\.?\s?-?\s?Dat[uo]m/i.test(text);

/** Karten mit dem gesuchten Namen, beste Belege zuerst. Ein Rang ist keine Identifizierung. */
export function searchFrames(frames, person) {
  const variants = surnames(person).flatMap((name) => nameVariants(name)).filter((v) => v.reason !== "nur erster Namensteil");
  const first = foldLoose(person.firstName || "").split(" ").filter((t) => t.length > 1);
  const number = clean(person.membershipNumber).replace(/\D/g, "");
  const matches = [];
  frames.forEach((frame, index) => {
    if (!frame.text) return;
    const text = " " + foldLoose(frame.text) + " ";
    let score = 0, how = "", key = "";
    for (const v of variants) {
      if (text.includes(" " + v.key + " ") && 72 + 24 * v.weight > score) { score = 72 + 24 * v.weight; how = v.weight === 1 ? "Nachname" : "Nachname als „" + v.value + "“"; key = v.key; }
    }
    if (!score) {
      // Lesefehler auffangen: nur Wortfenster gleicher Länge im Kartenkopf vergleichen.
      const words = text.trim().split(" ").slice(0, 40);
      for (const v of variants) {
        const size = v.key.split(" ").length;
        for (let i = 0; i + size <= words.length; i += 1) {
          const window = words.slice(i, i + size).join(" ");
          if (Math.abs(window.length - v.key.length) > 2 || v.key.length < 6) continue;
          const ratio = levenshteinRatio(v.key, window);
          if (ratio >= 0.82 && ratio * v.weight * 90 > score) { score = ratio * v.weight * 90; how = "ähnlicher Name („" + window + "“)"; key = window; }
        }
      }
    }
    const evidence = weighCard(frame.text, person);
    const numberHit = number.length >= 5 && evidence.pro.some((p) => p.startsWith("Mitgliedsnummer"));
    if (!score && !numberHit) return;
    const firstFound = first.length > 0 && first.some((t) => text.includes(" " + t + " "));
    if (how) evidence.pro.unshift(firstFound ? "Vor- und " + how : how);
    score = (score || 60) + (firstFound ? 12 : 0) + 10 * (evidence.pro.length - 1) - 25 * evidence.contra.length + (frame.roll.collection === "MFKL" ? 0.5 : 0);
    const next = [];
    for (let i = index + 1; i < frames.length && next.length < 3; i += 1) {
      if (looksLikeFront(frames[i].text)) break;
      next.push(frames[i].number);
      if (!frames[i].text) break;
    }
    matches.push({ frame, score, firstFound, ...evidence, excerpt: excerpt(frame.text, key || number), following: next });
  });
  return matches.sort((a, b) => b.score - a.score || a.frame.number - b.frame.number);
}
