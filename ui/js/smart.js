// Regeln statt Orakel: Vorschläge, die sich aus dem Projektstand ergeben.
import { clean, fold, similarity } from "./names.js";
import { missingFields } from "./cite.js";

const STOP = new Set("aber alle allem als also auch auf aus bei beim bis dass dem den der des die das durch ein eine einem einen einer eines für hat haben ihre ihrer ihren inwiefern inwieweit ist kann können lassen lässt man mit nach nicht noch oder sein seine seiner sich sie sind über und unter vom von vor war waren warum was welche welchen welcher welches wer werden wie wird wurde wurden zum zur zwischen genau stark rolle spielte spielten hatte hatten".split(" "));
const words = (text) => clean(text).split(/[^\p{L}\p{N}-]+/u).filter((w) => w.length > 3 && !STOP.has(w.toLowerCase()));

/** Suchbegriffe aus Frage, Schlagwörtern und Begriffen des Konzepts. */
export function searchSuggestions(project) {
  if (!project) return [];
  const list = [...(project.tags || []), ...String(project.researchConcept?.terms || "").split(/[,;\n]/)].map(clean).filter((t) => t.length > 2);
  const question = words(project.researchConcept?.question || project.researchQuestion || "").filter((w) => /^\p{Lu}/u.test(w));
  if (question.length) list.unshift(question.slice(0, 3).join(" "));
  const topic = clean(project.researchConcept?.topic);
  if (topic && topic.length < 60) list.push(topic);
  const seen = new Set();
  return list.filter((t) => !seen.has(fold(t)) && seen.add(fold(t))).slice(0, 7);
}

const bareDoi = (doi) => clean(doi).toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "");

/** Findet einen Treffer im Handapparat wieder: über DOI, ISBN, Signatur oder Titel. */
export function indexMaterial(items) {
  const keys = new Map(), titles = [];
  for (const item of items) {
    if (item.doi) keys.set("doi:" + bareDoi(item.doi), item);
    if (item.isbn) keys.set("isbn:" + String(item.isbn).replace(/[^\dX]/gi, ""), item);
    if (item.url && item.type !== "article") keys.set("url:" + item.url, item);
    titles.push([fold(item.title), item]);
  }
  return (candidate) => {
    const direct = (candidate.doi && keys.get("doi:" + bareDoi(candidate.doi))) || (candidate.isbn?.length && keys.get("isbn:" + String([].concat(candidate.isbn)[0]).replace(/[^\dX]/gi, ""))) || (candidate.url && keys.get("url:" + candidate.url));
    if (direct) return direct;
    if (["archive", "object", "newspaper"].includes(candidate.type)) return null;
    const title = fold(candidate.title);
    if (title.length < 12) return null;
    const hit = titles.find(([t, item]) => item.type !== "archive" && item.type !== "newspaper" && Math.abs(t.length - title.length) <= 4 && (!item.year || !candidate.year || Math.abs(item.year - candidate.year) <= 1) && similarity(t, title) > 0.95);
    return hit ? hit[1] : null;
  };
}

export function daysUntil(date, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date || "");
  if (!m) return null;
  return Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}
export const dueText = (days) => (days === null ? "" : days < -1 ? Math.abs(days) + " Tage überfällig" : days === -1 ? "seit gestern überfällig" : days === 0 ? "heute" : days === 1 ? "morgen" : "in " + days + " Tagen");

/** Was als Nächstes ansteht, wichtigstes zuerst. Jede Zeile nennt ihren Grund. */
export function nextSteps({ project, material = null, paper = null, now = new Date() }) {
  const steps = [];
  const add = (rank, text, why, go) => steps.push({ rank, text, why, go });
  const tasks = (project.tasks || []).filter((t) => t.status !== "done");
  const question = clean(project.researchConcept?.question || project.researchQuestion);
  for (const task of tasks) {
    const days = daysUntil(task.dueDate, now);
    if (days !== null && days <= 3) add(days < 0 ? 0 : 1, task.title, "Aufgabe, " + dueText(days), "aufgaben");
  }
  if (!question) add(1, "Forschungsfrage formulieren", "Daraus entstehen Suchvorschläge und Relevanz", "ueberblick");
  const deadline = daysUntil(project.deadline, now);
  if (material) {
    const open = material.filter((m) => m.status === "offen" && m.kind === "source");
    const literature = material.filter((m) => m.kind === "literature"), sources = material.filter((m) => m.kind === "source");
    if (question && !literature.length) add(2, "Erste Literatur suchen", "Im Handapparat liegt noch keine", "recherche");
    else if (question && !sources.length) add(3, "Quellen suchen", "Bisher liegt nur Literatur im Handapparat", "recherche/personen");
    if (open.length) add(2, open.length === 1 ? "Einen Fund am Original prüfen" : open.length + " Funde am Original prüfen", "Übernommen, aber noch nicht bestätigt", "material");
    if (paper?.cited?.size) {
      const used = material.filter((m) => paper.cited.has(m.id));
      const gaps = used.filter((m) => missingFields(m).length);
      if (gaps.length) add(1, gaps.length === 1 ? "Titelangaben ergänzen: " + gaps[0].title : "Titelangaben bei " + gaps.length + " zitierten Titeln ergänzen", "Es fehlt: " + [...new Set(gaps.flatMap(missingFields))].slice(0, 3).join(", "), "material");
      const rejected = used.filter((m) => m.status === "verworfen");
      if (rejected.length) add(0, "Verworfenen Fund aus dem Text nehmen: " + rejected[0].title, "Er wird noch zitiert", "schreiben");
      const idle = literature.filter((m) => !paper.cited.has(m.id)).length;
      if (idle > 2 && deadline !== null && deadline < 21) add(3, idle + " Titel sind noch nicht zitiert", "Abgabe " + dueText(deadline), "material");
    }
    if (paper && !paper.chars && literature.length >= 3) add(3, "Mit dem Schreiben beginnen", literature.length + " Titel liegen bereit", "schreiben");
  }
  if (deadline !== null && deadline <= 14 && project.status !== "done") add(deadline < 0 ? 0 : 1, "Abgabe " + dueText(deadline), "Termin des Projekts", "schreiben");
  const running = tasks.find((t) => t.status === "in_progress") || tasks.find((t) => t.priority === "high") || tasks[0];
  if (running && !steps.some((s) => s.text === running.title)) add(4, running.title, running.status === "in_progress" ? "In Arbeit" : "Offene Aufgabe", "aufgaben");
  return steps.sort((a, b) => a.rank - b.rank);
}
