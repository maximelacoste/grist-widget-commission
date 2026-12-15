/* Widget Commission CDOEA – v1
   Lié à la table Commissions. Lit Dossiers_CDOEA_RS26, Calendrier, Elem_prim_clg
   et Etablissements_31_avec_SEGPA_RS26 par docApi (accès complet requis).
   Navigation : ← → entre dossiers de la séance, ↑ ↓ entre sections du dossier. */

import { initAccessibilite } from "./accessibilite.js?v=20261215c";

const VERSION_APP = "20261215c";
const T_DOSSIERS = "Dossiers_CDOEA_RS26";
const T_ECOLES = "Elem_prim_clg";
const T_VOEUX = "Etablissements_31_avec_SEGPA_RS26";
const T_CAL = "Calendrier";
const DECISIONS = ["Favorable", "Défavorable", "Report en commission plénière"];
const SECTIONS = ["Situation", "Évaluation", "Pièces jointes", "Décision"];

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* ---------- État ---------- */
let commissions = [];          // lignes de Commissions
let dossiers = new Map();      // id -> fiche dossier
let ecoles = new Map();        // id -> { commune }
let voeux = new Map();         // id -> libellé
let seances = [];              // [{ id, date, secteur, salle }]
let seanceId = null;
let commId = null;             // ligne Commissions affichée
let section = 0;
let recap = true;              // page récapitulative affichée avant le premier dossier
let saisie = false;
let alerteTimer = null;

/* ---------- Utilitaires ---------- */
const fmtDate = (v) => (typeof v === "number" ? new Date(v * 1000).toLocaleDateString("fr-FR", { timeZone: "UTC" }) : "—");
function alerte(type, msg) {
  clearTimeout(alerteTimer);
  $("alerte").innerHTML = msg ? `<div class="fr-alert fr-alert--${type} fr-alert--sm"><p>${esc(msg)}</p></div>` : "";
  if (msg && type === "success") alerteTimer = setTimeout(() => ($("alerte").innerHTML = ""), 2500);
}
/* Table docApi -> tableau de lignes { id, ...colonnes } */
function lignes(t) {
  const out = [];
  (t.id || []).forEach((id, i) => {
    const r = { id };
    for (const k of Object.keys(t)) if (k !== "id" && k !== "manualSort") r[k] = t[k][i];
    out.push(r);
  });
  return out;
}
/* Libellé d'une ligne : première colonne texte parmi des candidats, sinon première colonne texte non vide */
function libelleLigne(r, candidats) {
  for (const c of candidats) if (typeof r[c] === "string" && r[c]) return r[c];
  for (const k of Object.keys(r)) if (k !== "id" && typeof r[k] === "string" && r[k]) return r[k];
  return "";
}

/* ---------- Chargement des tables liées ---------- */
async function chargerReferences() {
  const [d, e, v, c] = await Promise.all([
    grist.docApi.fetchTable(T_DOSSIERS),
    grist.docApi.fetchTable(T_ECOLES).catch(() => null),
    grist.docApi.fetchTable(T_VOEUX).catch(() => null),
    grist.docApi.fetchTable(T_CAL),
  ]);
  dossiers = new Map(lignes(d).map((r) => [r.id, r]));
  ecoles = new Map(e ? lignes(e).map((r) => [r.id, r]) : []);
  voeux = new Map(v ? lignes(v).map((r) => [r.id, libelleLigne(r, ["Nom_etablissement", "Nom", "nom", "Etablissement", "libelle"])]) : []);
  seances = lignes(c)
    .filter((r) => typeof r.Date === "number")
    .map((r) => ({ id: r.id, date: r.Date, secteur: r.Secteur, salle: r.Salle }))
    .sort((a, b) => a.date - b.date);
}

/* ---------- Séances et dossiers ---------- */
function seancesAvecDossiers() {
  const ids = new Set(commissions.map((c) => c.seance).filter(Boolean));
  return seances.filter((s) => ids.has(s.id));
}
function choisirSeanceParDefaut() {
  const liste = seancesAvecDossiers();
  if (!liste.length) return null;
  const auj = Date.now() / 1000 - 86400;
  const prochaine = liste.find((s) => s.date >= auj);
  return (prochaine || liste[liste.length - 1]).id;
}
function dossiersDeLaSeance() {
  return commissions
    .filter((c) => c.seance === seanceId && dossiers.has(c.dossier))
    .sort((a, b) => (a.ordre_de_passage || a.id) - (b.ordre_de_passage || b.id) || a.id - b.id);
}
function rendreSelecteur() {
  const liste = seancesAvecDossiers();
  $("seance").innerHTML = liste
    .map((s) => `<option value="${s.id}"${s.id === seanceId ? " selected" : ""}>${fmtDate(s.date)} – secteur ${esc(s.secteur)}${s.salle ? " – " + esc(s.salle) : ""}</option>`)
    .join("") || `<option>Aucune séance avec dossier</option>`;
}

/* ---------- Rendu ---------- */
function nomEcole(d) {
  const nom = d.eleve_etablissement_Nom_etablissement || "";
  const e = ecoles.get(d.eleve_etablissement);
  const commune = e && (e.Nom_commune || e.nom_commune);
  return commune ? `${nom} (${commune})` : nom;
}
function vueSituation(c, d) {
  const v = [d.voeu_1, d.voeu_2, d.voeu_3].map((id) => voeux.get(id) || "").filter(Boolean);
  const notes = saisie
    ? `<textarea class="fr-input" id="f-notes" rows="8" placeholder="Notes affichées pendant la commission">${esc(c.notes_projetables)}</textarea>`
    : c.notes_projetables ? `<div class="notes-proj">${esc(c.notes_projetables)}</div>` : `<p class="vide">Aucune note.</p>`;
  return `
    <div class="entete">
      <h1>${esc(d.eleve_nom)} ${esc(d.eleve_prenom)}</h1>
      <span>Né(e) le ${fmtDate(d.eleve_ddn)}</span>
      <span class="fr-badge fr-badge--blue-ecume">${esc(d.eleve_classe || "classe ?")}</span>
      <span class="fr-badge fr-badge--info">Dossier n° ${d.id}</span>
      <span class="fr-badge fr-badge--grey">Secteur ${esc(d.secteur_cdo ?? "?")}</span>
    </div>
    <div class="grille">
      <div class="carte"><h3>École d'origine</h3><p>${esc(nomEcole(d)) || '<span class="vide">—</span>'}</p>
        <p class="fr-text--sm">${esc(d.eleve_etablissement_nom_circonscription2 || "—")}</p></div>
      <div class="carte"><h3>Vœux</h3>${v.length ? "<ol>" + v.map((x) => `<li>${esc(x)}</li>`).join("") + "</ol>" : '<p class="vide">Aucun vœu.</p>'}</div>
    </div>
    <div class="carte fr-mt-2w"><h3>Notes projetables</h3>${notes}</div>`;
}
function vueBientot(titre) {
  return `<p class="vide">${esc(titre)} : à venir dans une prochaine version.</p>`;
}
function vueDecision(c) {
  if (!saisie) {
    return `<p><strong>Décision :</strong> ${c.decision ? esc(c.decision) : '<span class="vide">non saisie</span>'}</p>
      <div class="carte"><h3>Motivation</h3>${c.motivation ? `<div class="notes-proj">${esc(c.motivation)}</div>` : '<p class="vide">—</p>'}</div>`;
  }
  return `<div class="fr-select-group"><label class="fr-label" for="f-decision">Décision de la commission</label>
      <select class="fr-select" id="f-decision"><option value="">—</option>${DECISIONS.map((x) => `<option${c.decision === x ? " selected" : ""}>${esc(x)}</option>`).join("")}</select></div>
    <div class="fr-input-group fr-mt-2w"><label class="fr-label" for="f-motivation">Motivation</label>
      <textarea class="fr-input" id="f-motivation" rows="6">${esc(c.motivation)}</textarea></div>`;
}

const BADGE_DECISION = { "Favorable": "success", "Défavorable": "error", "Report en commission plénière": "warning" };
function vueRecap(liste) {
  const s = seances.find((x) => x.id === seanceId);
  const lignesHtml = liste.map((c, i) => {
    const d = dossiers.get(c.dossier);
    const nom = `${d.eleve_nom} ${d.eleve_prenom}`;
    const badge = c.decision ? `<span class="fr-badge fr-badge--sm fr-badge--${BADGE_DECISION[c.decision] || "info"} fr-badge--no-icon">${esc(c.decision)}</span>` : '<span class="vide">—</span>';
    const actions = saisie
      ? `<td class="recap-actions"><button type="button" class="fr-btn fr-btn--sm fr-btn--tertiary fr-icon-arrow-up-line" data-monter="${c.id}" title="Monter ${esc(nom)}"${i === 0 ? " disabled" : ""}>Monter ${esc(nom)}</button>
          <button type="button" class="fr-btn fr-btn--sm fr-btn--tertiary fr-icon-arrow-down-line" data-descendre="${c.id}" title="Descendre ${esc(nom)}"${i === liste.length - 1 ? " disabled" : ""}>Descendre ${esc(nom)}</button></td>`
      : "";
    return `<tr data-c="${c.id}"${saisie ? ' draggable="true" class="recap-ligne recap-ligne--glisser"' : ' class="recap-ligne"'}>
      <td>${i + 1}</td>
      <td><button type="button" class="fr-link fr-link--sm recap-lien" data-ouvrir="${c.id}">${esc(d.eleve_nom)} ${esc(d.eleve_prenom)}</button></td>
      <td>${esc(d.eleve_classe || "—")}</td>
      <td>${esc(nomEcole(d)) || "—"}</td>
      <td>${badge}</td>${actions}</tr>`;
  }).join("");
  return `<section class="section"><h2 class="fr-h5">Récapitulatif de la séance</h2>
    <p>${s ? `${fmtDate(s.date)} – secteur ${esc(s.secteur)}${s.salle ? " – " + esc(s.salle) : ""} · ` : ""}${liste.length} dossier${liste.length > 1 ? "s" : ""}</p>
    ${saisie ? '<p class="fr-text--sm fr-hint-text">Ordre de passage : glissez une ligne ou utilisez les boutons Monter et Descendre.</p>' : ""}
    <div class="fr-table fr-table--no-caption"><table><caption>Dossiers de la séance dans l'ordre de passage</caption>
      <thead><tr><th scope="col">N°</th><th scope="col">Élève</th><th scope="col">Classe</th><th scope="col">École</th><th scope="col">Décision</th>${saisie ? '<th scope="col">Ordre</th>' : ""}</tr></thead>
      <tbody>${lignesHtml}</tbody></table></div></section>
    <p class="aide">→ ouvrir le premier dossier · cliquer sur un nom pour ouvrir son dossier</p>`;
}
function rendre() {
  rendreSelecteur();
  const liste = dossiersDeLaSeance();
  if (!liste.length) {
    $("position").textContent = "—";
    const sansSeance = commissions.filter((c) => !c.seance).length;
    const sansDossier = commissions.filter((c) => !dossiers.has(c.dossier)).length;
    $("contenu").innerHTML = `<p class="vide">Aucun dossier dans cette séance.</p>
      <p class="fr-text--sm">Diagnostic : ${commissions.length} ligne(s) dans Commissions, dont ${sansSeance} sans séance et ${sansDossier} sans dossier lisible ; ${seances.length} séance(s) dans Calendrier ; ${dossiers.size} dossier(s) lus.${commissions[0] ? " Première ligne : séance = " + JSON.stringify(commissions[0].seance) + ", dossier = " + JSON.stringify(commissions[0].dossier) + "." : ""}</p>`;
    $("points").innerHTML = "";
    return;
  }
  if (!liste.some((c) => c.id === commId)) commId = liste[0].id;
  if (recap) {
    $("position").textContent = "Récapitulatif";
    $("points").innerHTML = "";
    $("contenu").innerHTML = vueRecap(liste);
    return;
  }
  const idx = liste.findIndex((c) => c.id === commId);
  const c = liste[idx];
  const d = dossiers.get(c.dossier);
  $("position").textContent = `${idx + 1} / ${liste.length}`;
  $("points").innerHTML = SECTIONS.map((s, i) => `<button title="${esc(s)}" data-s="${i}"${i === section ? ' aria-current="true"' : ""}></button>`).join("");
  const corps = [() => vueSituation(c, d), () => vueBientot("Évaluation"), () => vueBientot("Pièces jointes"), () => vueDecision(c)][section]();
  $("contenu").innerHTML = `<section class="section"><h2 class="fr-h5">${esc(SECTIONS[section])}</h2>${corps}</section>
    <p class="aide">← → dossier · ↑ ↓ section${saisie ? "" : " · mode projection : les notes confidentielles ne sont jamais affichées"}</p>`;
}

/* ---------- Navigation ---------- */
function allerDossier(delta) {
  const liste = dossiersDeLaSeance();
  if (!liste.length) return;
  if (recap) { if (delta > 0) { recap = false; commId = liste[0].id; section = 0; rendre(); } return; }
  const idx = liste.findIndex((c) => c.id === commId);
  if (idx === 0 && delta < 0) { recap = true; rendre(); return; }
  const n = Math.min(liste.length - 1, Math.max(0, idx + delta));
  if (liste[n].id === commId) return;
  commId = liste[n].id; section = 0; rendre();
  try { grist.setCursorPos({ rowId: commId }); } catch (e) {}
}
function allerSection(delta) {
  const n = Math.min(SECTIONS.length - 1, Math.max(0, section + delta));
  if (n !== section) { section = n; rendre(); }
}
document.addEventListener("keydown", (ev) => {
  if (/^(TEXTAREA|INPUT|SELECT)$/.test(ev.target.tagName) || ev.target.closest("#a11y-menu")) return;
  const k = ev.key;
  if (k === "ArrowRight") { allerDossier(1); ev.preventDefault(); }
  else if (k === "ArrowLeft") { allerDossier(-1); ev.preventDefault(); }
  else if (k === "ArrowDown" && !recap) { allerSection(1); ev.preventDefault(); }
  else if (k === "ArrowUp" && !recap) { allerSection(-1); ev.preventDefault(); }
});
$("prec").addEventListener("click", () => allerDossier(-1));
$("suiv").addEventListener("click", () => allerDossier(1));
$("points").addEventListener("click", (ev) => { const b = ev.target.closest("[data-s]"); if (b) { section = Number(b.dataset.s); rendre(); } });
$("seance").addEventListener("change", (ev) => { seanceId = Number(ev.target.value); commId = null; section = 0; recap = true; rendre(); });
$("mode-saisie").addEventListener("change", (ev) => { saisie = ev.target.checked; rendre(); });

/* ---------- Écriture ---------- */
async function enregistrer(champs) {
  try {
    await grist.getTable().update({ id: commId, fields: champs });
    alerte("success", "Enregistré.");
  } catch (e) { alerte("error", "Enregistrement impossible : " + (e && e.message ? e.message : e)); }
}
document.addEventListener("focusout", (ev) => {
  if (!saisie || commId == null) return;
  const c = commissions.find((x) => x.id === commId);
  if (!c) return;
  if (ev.target.id === "f-notes" && ev.target.value !== (c.notes_projetables || "")) enregistrer({ notes_projetables: ev.target.value });
  if (ev.target.id === "f-motivation" && ev.target.value !== (c.motivation || "")) enregistrer({ motivation: ev.target.value });
});
document.addEventListener("change", (ev) => {
  if (ev.target.id === "f-decision") enregistrer({ decision: ev.target.value });
});
/* Déplace un dossier dans l'ordre de passage de la séance : toute la séance est renumérotée 1..n */
async function deplacer(id, nouvelIdx) {
  const liste = dossiersDeLaSeance();
  const i = liste.findIndex((c) => c.id === id);
  if (i < 0 || nouvelIdx < 0 || nouvelIdx >= liste.length || nouvelIdx === i) return;
  const arr = liste.slice();
  arr.splice(nouvelIdx, 0, arr.splice(i, 1)[0]);
  const maj = arr.map((c, k) => [c, k + 1]).filter(([c, n]) => c.ordre_de_passage !== n);
  maj.forEach(([c, n]) => { c.ordre_de_passage = n; }); // affichage immédiat, avant le retour de Grist
  rendre();
  document.querySelector(`[data-monter="${id}"]:not([disabled]), [data-descendre="${id}"]:not([disabled])`)?.focus();
  try {
    await grist.docApi.applyUserActions([["BulkUpdateRecord", "Commissions", maj.map(([c]) => c.id), { ordre_de_passage: maj.map(([, n]) => n) }]]);
  } catch (e) { alerte("error", "Changement d'ordre impossible : " + (e && e.message ? e.message : e)); recharger(); }
}
let glisse = null;
document.addEventListener("click", (ev) => {
  const m = ev.target.closest("[data-monter]"), d = ev.target.closest("[data-descendre]"), o = ev.target.closest("[data-ouvrir]");
  if (m) { const id = Number(m.dataset.monter); deplacer(id, dossiersDeLaSeance().findIndex((c) => c.id === id) - 1); }
  else if (d) { const id = Number(d.dataset.descendre); deplacer(id, dossiersDeLaSeance().findIndex((c) => c.id === id) + 1); }
  else if (o) { recap = false; commId = Number(o.dataset.ouvrir); section = 0; rendre(); try { grist.setCursorPos({ rowId: commId }); } catch (e) {} }
});
document.addEventListener("dragstart", (ev) => {
  const tr = ev.target.closest && ev.target.closest("tr[data-c]");
  if (!tr || !saisie) return;
  glisse = Number(tr.dataset.c);
  ev.dataTransfer.effectAllowed = "move";
  ev.dataTransfer.setData("text/plain", String(glisse));
  tr.classList.add("recap-ligne--en-cours");
});
document.addEventListener("dragover", (ev) => {
  const tr = ev.target.closest && ev.target.closest("tr[data-c]");
  if (glisse == null || !tr) return;
  ev.preventDefault();
  document.querySelectorAll(".recap-ligne--cible").forEach((x) => x.classList.remove("recap-ligne--cible"));
  tr.classList.add("recap-ligne--cible");
});
document.addEventListener("drop", (ev) => {
  const tr = ev.target.closest && ev.target.closest("tr[data-c]");
  if (glisse == null || !tr) return;
  ev.preventDefault();
  const cible = dossiersDeLaSeance().findIndex((c) => c.id === Number(tr.dataset.c));
  const id = glisse; glisse = null;
  deplacer(id, cible);
});
document.addEventListener("dragend", () => {
  glisse = null;
  document.querySelectorAll(".recap-ligne--cible, .recap-ligne--en-cours").forEach((x) => x.classList.remove("recap-ligne--cible", "recap-ligne--en-cours"));
});

/* ---------- Démarrage ---------- */
grist.ready({ requiredAccess: "full" });
let pret = false;
/* onRecords ne sert que de déclencheur : il renvoie le texte affiché des références, pas leur numéro de ligne.
   Les valeurs brutes viennent de docApi.fetchTable. */
let enChargement = false, rechargerEncore = false;
async function recharger() {
  if (enChargement) { rechargerEncore = true; return; }
  enChargement = true;
  try {
    if (!pret) { await chargerReferences(); pret = true; }
    commissions = lignes(await grist.docApi.fetchTable("Commissions"));
  } catch (e) { alerte("error", "Lecture des tables impossible : " + (e && e.message ? e.message : e)); enChargement = false; return; }
  enChargement = false;
  if (seanceId == null || !seancesAvecDossiers().some((s) => s.id === seanceId)) seanceId = choisirSeanceParDefaut();
  if (!(document.activeElement && /^(TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && document.activeElement.id !== "seance")) rendre();
  if (rechargerEncore) { rechargerEncore = false; recharger(); }
}
grist.onRecords(() => { recharger(); });

/* Accessibilité (taille, densité, thème, retour en haut) et pied de page */
initAccessibilite();
grist.docApi.getDocName().then((nom) => {
  const p = document.createElement("p");
  p.className = "fr-text--xs fr-hint-text fr-mb-0";
  p.textContent = `Document : ${nom || "nom non lu"} · version ${VERSION_APP}`;
  document.querySelector(".app-pied").append(p);
}).catch(() => {});
