// Namen: Schreibweisen, Vergleich, Personenprofil.
// Aus NARA-Trace (NameNormalizer), archive-tracer (query.ts) und
// AuthorPublicationTracker (normalize.py) zusammengeführt.

export const clean = (value) => String(value ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();

/** Akzente, Groß-/Kleinschreibung und Satzzeichen ausgeblendet. */
export function fold(value) {
  return clean(value).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, " ").trim();
}

/** Zusätzlich ae/oe/ue = ä/ö/ü, für den Vergleich mit OCR-Text. */
export const foldLoose = (value) => fold(value).replace(/tz/g, "z").replace(/ae/g, "a").replace(/oe/g, "o").replace(/ue/g, "u");

/** Historische Schreibweisen eines Nachnamens mit Gewicht und Begründung. */
export function nameVariants(value) {
  const original = clean(value);
  if (!original) return [];
  const list = [[original, "wie eingegeben", 1]];
  if (original.includes("-")) {
    list.push([original.replace(/-/g, " "), "ohne Bindestrich", 0.94]);
    list.push([original.replace(/-/g, ""), "zusammengeschrieben", 0.88]);
    list.push([original.split("-")[0].trim(), "nur erster Namensteil", 0.62]);
  }
  const swap = (map) => original.replace(/[äöüÄÖÜß]/g, (c) => map[c]);
  list.push([swap({ ä: "ae", ö: "oe", ü: "ue", Ä: "Ae", Ö: "Oe", Ü: "Ue", ß: "ss" }), "Umlaut ausgeschrieben", 0.9]);
  list.push([swap({ ä: "a", ö: "o", ü: "u", Ä: "A", Ö: "O", Ü: "U", ß: "ss" }), "Umlaut vereinfacht", 0.82]);
  if (/^von\s+/i.test(original)) {
    const rest = original.replace(/^von\s+/i, "");
    list.push(["v. " + rest, "Adelsprädikat abgekürzt", 0.9], [rest, "ohne Adelsprädikat", 0.68]);
  }
  const seen = new Set();
  return list.map(([name, reason, weight]) => ({ value: clean(name), key: foldLoose(name), reason, weight }))
    .filter((v) => v.key && !seen.has(v.value.toLowerCase()) && seen.add(v.value.toLowerCase()));
}

export const emptyPerson = () => ({ firstName: "", lastName: "", birthName: "", variants: [], birthDate: "", birthYear: "", birthPlace: "", residence: "", membershipNumber: "" });

/** „Paul Schultze-Naumburg“ oder „Schultze-Naumburg, Paul“ in Vor- und Nachname teilen. */
export function splitName(value) {
  const name = clean(value);
  if (name.includes(",")) {
    const [last, ...first] = name.split(",");
    return { lastName: clean(last), firstName: clean(first.join(" ")) };
  }
  const parts = name.split(" ");
  if (parts.length < 2) return { lastName: name, firstName: "" };
  let cut = parts.length - 1;
  while (cut > 1 && /^(von|van|de|der|den|zu|zum|zur|vom|du|la|le)$/i.test(parts[cut - 1])) cut -= 1;
  return { firstName: parts.slice(0, cut).join(" "), lastName: parts.slice(cut).join(" ") };
}

export function surnames(person) {
  const seen = new Set();
  return [person.lastName, person.birthName, ...(person.variants || [])].map(clean)
    .filter((name) => name && !seen.has(name.toLowerCase()) && seen.add(name.toLowerCase()));
}

export const fullName = (person) => clean(person.firstName + " " + person.lastName);

export function describePerson(person) {
  const parts = [fullName(person) || "(ohne Namen)"];
  if (clean(person.birthName)) parts.push("geb. " + clean(person.birthName));
  if (person.variants?.length) parts.push("auch: " + person.variants.join(", "));
  if (person.birthDate) parts.push("* " + person.birthDate);
  else if (person.birthYear) parts.push("* " + person.birthYear);
  if (clean(person.birthPlace)) parts.push("Geburtsort " + clean(person.birthPlace));
  if (clean(person.residence)) parts.push("Wohnort " + clean(person.residence));
  if (clean(person.membershipNumber)) parts.push("Mitgliedsnr. " + clean(person.membershipNumber));
  return parts.join("; ");
}

/** Ähnlichkeit 0–1 über die längsten gemeinsamen Blöcke (Ratcliff/Obershelp). */
export function similarity(a, b) {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const total = a.length + b.length;
  let matched = 0;
  const stack = [[0, a.length, 0, b.length]];
  while (stack.length) {
    const [al, ah, bl, bh] = stack.pop();
    let best = 0, ai = 0, bi = 0;
    let row = new Map();
    for (let i = al; i < ah; i += 1) {
      const next = new Map();
      for (let j = bl; j < bh; j += 1) {
        if (a[i] !== b[j]) continue;
        const length = (row.get(j - 1) || 0) + 1;
        next.set(j, length);
        if (length > best) { best = length; ai = i - length + 1; bi = j - length + 1; }
      }
      row = next;
    }
    if (!best) continue;
    matched += best;
    if (al < ai && bl < bi) stack.push([al, ai, bl, bi]);
    if (ai + best < ah && bi + best < bh) stack.push([ai + best, ah, bi + best, bh]);
  }
  return (2 * matched) / total;
}

const IGNORED = new Set(["dr", "prof", "professor", "von", "van", "de", "der", "zu", "jr", "sr"]);
const tokens = (value) => new Set(fold(value).split(" ").filter((t) => t.length > 1 && !IGNORED.has(t)));

export function nameSimilarity(left, right) {
  // Reihenfolge angleichen: „Nachname, Vorname“ wird zu „Vorname Nachname“.
  const order = (value) => { const { firstName, lastName } = splitName(value); return fold(firstName + " " + lastName); };
  const a = order(left), b = order(right);
  if (!a || !b) return 0;
  if (a === b) return 1;
  // „J. Müller“ ist nicht Paul Müller: ein abweichender Anfangsbuchstabe zählt dagegen.
  const given = [left, right].map((v) => fold(splitName(v).firstName).split(" ").filter(Boolean));
  if (given[0].length && given[1].length && given.some((g) => g.every((n) => n.length === 1)) && !given[0].some((n) => given[1].some((m) => m[0] === n[0]))) return 0.4;
  const as = tokens(left), bs = tokens(right);
  const shared = [...as].filter((t) => bs.has(t)).length;
  const bonus = a.split(" ").pop() === b.split(" ").pop() ? 0.12 : 0;
  return Math.min(1, 0.52 * (shared / Math.max(1, new Set([...as, ...bs]).size)) + 0.48 * similarity(a, b) + bonus);
}

export const bestNameMatch = (candidates, wanted) =>
  Math.max(0, ...candidates.flatMap((candidate) => wanted.map((name) => nameSimilarity(candidate, name))));
