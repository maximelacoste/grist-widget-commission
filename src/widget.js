/* Widget Commission CDOEA – v1
   Lié à la table Commissions. Lit Dossiers_CDOEA_RS26, Calendrier, Elem_prim_clg
   et Etablissements_31_avec_SEGPA_RS26 par docApi (accès complet requis).
   Navigation : ← → entre dossiers de la séance, ↑ ↓ entre sections du dossier. */


const VERSION_APP = "20261217i";
const T_DOSSIERS = "Dossiers_CDOEA_RS26";
const T_ECOLES = "Elem_prim_clg";
const T_VOEUX = "Etablissements_31_avec_SEGPA_RS26";
const T_CAL = "Calendrier";
const DECISIONS = ["Favorable", "Défavorable", "Report en commission plénière"];
const SECTIONS = ["Situation", "Évaluation", "Pièces jointes", "Décision"];
const sectionInitiale = () => (mode === "presentation" ? 1 : 0);
const TOUT = SECTIONS.length;
const PAGES_PRES = [0, 1];   // en présentation : identité et notes, puis évaluation (radars) avec le bouton Décision   // 5e entrée du sélecteur latéral : les 4 pages l'une sous l'autre

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* ---------- État ---------- */
let commissions = [];          // lignes de Commissions
let dossiers = new Map();      // id -> fiche dossier
let ecoles = new Map();        // id -> { commune }
let voeux = new Map();         // id -> libellé
let items = [];                // référentiel Items_eval
let evaluations = new Map();   // "commission-item" -> { id, valeur }
let seances = [];              // [{ id, date, secteur, salle }]
let seanceId = null;
let commId = null;             // ligne Commissions affichée
let section = 0;
let recap = true;              // page récapitulative affichée avant le premier dossier
let saisie = true;
let mode = "saisie";           // lecture (4 sections) · saisie · presentation (une page, sans légendes)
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
  const [d, e, v, c, it] = await Promise.all([
    grist.docApi.fetchTable(T_DOSSIERS),
    grist.docApi.fetchTable(T_ECOLES).catch(() => null),
    grist.docApi.fetchTable(T_VOEUX).catch(() => null),
    grist.docApi.fetchTable(T_CAL),
    grist.docApi.fetchTable("Items_eval"),
  ]);
  items = lignes(it).map((r) => ({ ...r, classes: (Array.isArray(r.classes) ? r.classes.filter((x) => x !== "L") : []) })).sort((a, b) => a.ordre - b.ordre || a.id - b.id);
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
  return formDecision(c);
}
function formDecision(c) {
  return `<div class="fr-select-group"><label class="fr-label" for="f-decision">Décision de la commission</label>
      <select class="fr-select" id="f-decision"><option value="">—</option>${DECISIONS.map((x) => `<option${c.decision === x ? " selected" : ""}>${esc(x)}</option>`).join("")}</select></div>
    <div class="fr-input-group fr-mt-2w"><label class="fr-label" for="f-motivation">Motivation</label>
      <textarea class="fr-input" id="f-motivation" rows="6">${esc(c.motivation)}</textarea></div>`;
}

const BADGE_DECISION = { "Favorable": "success", "Défavorable": "error", "Report en commission plénière": "warning" };
function cellulesBilan(c) {
  const lst = items.filter((it) => it.bloc === "Évaluation CDOEA");
  const valeurs = lst.map((it) => (evaluations.get(`${c.id}-${it.id}`) || {}).valeur);
  return calcBilan(lst, valeurs).map((r) => `<td>${r.pct == null ? '<span class="vide">—</span>' : `<strong>${r.pct} %</strong>${r.saisis < r.tous ? ' <span class="fr-hint-text">(incomplet)</span>' : ""}`}</td>`).join("");
}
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
      <td>${esc([d.voeu_1, d.voeu_2, d.voeu_3].map((id) => voeux.get(id) || "").filter(Boolean).join(" · ")) || "—"}</td>
      ${cellulesBilan(c)}
      <td>${badge}</td>${actions}</tr>`;
  }).join("");
  return `<section class="section"><h2 class="fr-h5">Récapitulatif de la séance</h2>
    <p>${s ? `${fmtDate(s.date)} – secteur ${esc(s.secteur)}${s.salle ? " – " + esc(s.salle) : ""} · ` : ""}${liste.length} dossier${liste.length > 1 ? "s" : ""}</p>
    ${saisie ? '<p class="fr-text--sm fr-hint-text">Ordre de passage : glissez une ligne ou utilisez les boutons Monter et Descendre.</p>' : ""}
    <div class="fr-table fr-table--no-caption"><table><caption>Dossiers de la séance dans l'ordre de passage</caption>
      <thead><tr><th scope="col">N°</th><th scope="col">Élève</th><th scope="col">Classe</th><th scope="col">École</th><th scope="col">Vœux</th><th scope="col">Français</th><th scope="col">Mathématiques</th><th scope="col">Décision</th>${saisie ? '<th scope="col">Ordre</th>' : ""}</tr></thead>
      <tbody>${lignesHtml}</tbody></table></div></section>
    <p class="aide">→ ouvrir le premier dossier · cliquer sur un nom pour ouvrir son dossier</p>`;
}

/* ---------- Évaluation : grille en blocs, radar ou pastilles ---------- */
const LIBELLE_NS = "NS";
function optionsEchelle(e) { return /\|/.test(e || "") ? e.split("|").map((x) => x.trim()) : null; }
function bornes(e) { const m = /(\d+)-(\d+)/.exec(e || ""); return m ? [Number(m[1]), Number(m[2])] : null; }
/* Valeur -> nombre pour le radar ; null = non évalué (NS ou vide) */
function niveau(it, valeur) {
  if (valeur === "" || valeur == null) return null;
  const o = optionsEchelle(it.echelle);
  if (o) { const i = o.indexOf(String(valeur)); return i <= 0 ? null : i; }
  const n = Number(valeur); return Number.isFinite(n) ? n : null;
}
function maxEchelle(it) {
  const o = optionsEchelle(it.echelle); if (o) return o.length - 1;
  const b = bornes(it.echelle); return b ? b[1] : 10;
}

/* Bilan en % de l'évaluation CDOEA : français (3 premiers items) et maths (les autres), sur le maximum de chaque item */
const ITEMS_FRANCAIS = ["Fluence", "Lecture – compréhension orale", "Production écrite"];
function calcBilan(lst, valeurs) {
  const grp = [["Français", (it) => ITEMS_FRANCAIS.includes(it.item)], ["Mathématiques", (it) => !ITEMS_FRANCAIS.includes(it.item)]];
  return grp.map(([lib, test]) => {
    let pts = 0, max = 0, saisis = 0, tous = 0;
    lst.forEach((it, i) => { if (!test(it)) return; const m = maxEchelle(it); max += m; tous++; const n = niveau(it, valeurs[i]); if (n != null) { pts += n; saisis++; } });
    return { lib, pts, max, saisis, tous, pct: saisis ? Math.round((100 * pts) / max) : null };
  });
}
function bilanCdoea(nom, lst, valeurs) {
  if (nom !== "Évaluation CDOEA") return "";
  const parts = calcBilan(lst, valeurs).map((r) => r.pct == null
    ? `<span class="bilan__ligne">${r.lib} : <span class="vide">—</span></span>`
    : `<span class="bilan__ligne">${r.lib} : <strong>${r.pct} %</strong> <span class="fr-hint-text">(${r.pts}/${r.max}${r.saisis < r.tous ? ", incomplet" : ""})</span></span>`);
  return `<p class="bilan">${parts.join("")}</p>`;
}

/* Couleurs : Oui / F / satisfaisant en vert, Non / D / à besoin en rouge, R / fragile en orange */
const COULEUR_VALEUR = { "Oui": "success", "Non": "error", "F": "success", "R": "warning", "D": "error", "satisfaisant": "success", "fragile": "warning", "à besoin": "error", "MI": "error", "MF": "orange-terre-battue", "MS": "green-bourgeon", "TM": "success" };
const HEX_VALEUR = { "MI": "#ce0500", "MF": "#b34000", "MS": "#5c7a00", "TM": "#18753c", "Oui": "#18753c", "Non": "#ce0500" };
/* Libellés complets affichés dans les menus de saisie (la valeur enregistrée reste le code court) */
const LIBELLES = { MI: "Maîtrise insuffisante", MF: "Maîtrise fragile", MS: "Maîtrise satisfaisante", TM: "Très bonne maîtrise", D: "Défavorable", R: "Réservé", F: "Favorable", NS: "Non saisi", DS: "Décrochage scolaire", AF: "Absences fréquentes", AR: "Absences rares", A: "Assiduité normale" };
const LIBELLE_ACCORD = { "F": "Favorable", "R": "Réservé", "D": "Défavorable" };
function badgeValeur(it, v, grand) {
  if (v === "" || v == null) return '<span class="vide">—</span>';
  const accord = /D\|R\|F/.test(it.echelle || "");
  const texte = accord && LIBELLE_ACCORD[v] ? LIBELLE_ACCORD[v] : v;
  return `<span class="fr-badge ${grand ? "" : "fr-badge--sm "}fr-badge--no-icon fr-badge--${COULEUR_VALEUR[v] || "blue-ecume"}">${esc(texte)}</span>`;
}
function radarSvg(titre, lst, valeurs, pres) {
  const n = lst.length, W = pres ? 590 : 600, H = pres ? 380 : 420, cx = W / 2, cy = H / 2, R = pres ? 138 : 135, FS = pres ? 21 : 20, LMAX = pres ? 12 : 15;
  const ang = (i) => -Math.PI / 2 + (2 * Math.PI * i) / n;
  const frac = (i, v) => Math.min(1, v / maxEchelle(lst[i]));   // chaque axe est ramené à son propre maximum
  const pt = (i, f) => [cx + R * f * Math.cos(ang(i)), cy + R * f * Math.sin(ang(i))];
  const max = 1;
  const anneaux = Array.from({ length: 5 }, (_, k) => {
    const v = (k + 1) / 5;
    return `<polygon points="${lst.map((_, i) => pt(i, v).map((x) => x.toFixed(1)).join(",")).join(" ")}" fill="none" stroke="var(--border-default-grey)" stroke-width="1"/>`;
  }).join("");
  const axes = lst.map((_, i) => { const [x, y] = pt(i, max); return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--border-default-grey)"/>`; }).join("");
  const evalue = lst.some((it, i) => niveau(it, valeurs[i]) != null || (valeurs[i] !== "" && valeurs[i] != null));
  const pts = evalue ? lst.map((it, i) => ({ i, v: niveau(it, valeurs[i]) ?? 0 })) : [];   // NS ou vide = 0 sur le radar
  const forme = pts.length >= 3 ? `<polygon points="${pts.map((p) => pt(p.i, frac(p.i, p.v)).map((x) => x.toFixed(1)).join(",")).join(" ")}" fill="var(--background-action-high-blue-france)" fill-opacity=".25" stroke="var(--background-action-high-blue-france)" stroke-width="2"/>` : "";
  const points = pts.map((p) => { const [x, y] = pt(p.i, frac(p.i, p.v)); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="var(--background-action-high-blue-france)"/>`; }).join("");
  const etiquettes = lst.map((it, i) => {
    const [x, y] = pt(i, 1.1), c = Math.cos(ang(i));
    const ancre = Math.abs(c) < 0.25 ? "middle" : c > 0 ? "start" : "end";
    const v = valeurs[i];
    // Étiquette sur deux lignes au plus ; en présentation, la valeur est ajoutée en couleur à la fin
    const mots = it.item.split(" "), lignes = [""];
    mots.forEach((m) => { const l = lignes[lignes.length - 1]; if ((l + " " + m).trim().length <= LMAX || !l) lignes[lignes.length - 1] = (l + " " + m).trim(); else lignes.push(m); });
    if (lignes.length > 2) { lignes.length = 2; lignes[1] = lignes[1].slice(0, LMAX) + "…"; }
    const val = pres && v !== "" && v != null ? `(${v})` : "";
    
    const y0 = y - ((lignes.length - 1) * FS * 0.55);
    const tsp = lignes.map((l, k) => {
      const dernier = k === lignes.length - 1;
      return `<tspan x="${x.toFixed(1)}" dy="${k ? (FS * 1.15).toFixed(1) : (FS * 0.33).toFixed(1)}">${esc(l)}${dernier && val ? `<tspan fill="${HEX_VALEUR[v] || "currentColor"}" font-weight="800"> ${esc(val)}</tspan>` : ""}</tspan>`;
    }).join("");
    return `<text x="${x.toFixed(1)}" y="${y0.toFixed(1)}" text-anchor="${ancre}" font-size="${FS}" font-weight="600" fill="var(--text-default-grey)">${tsp}</text>`;
  }).join("");
  const resume = lst.map((it, i) => `${it.item} : ${valeurs[i] === "" || valeurs[i] == null ? "non renseigné" : valeurs[i]}`).join(" ; ");
  return `<svg viewBox="0 0 ${W} ${H}" class="radar" role="img" aria-label="${esc(titre)} – ${esc(resume)}">${anneaux}${axes}${forme}${points}${etiquettes}</svg>`;
}
function champEval(it, valeur, c, lectureSeule) {
  const id = `ev-${it.id}`;
  const lib = `${esc(it.item)}`;
  if (!saisie || lectureSeule) return badgeValeur(it, valeur);
  const o = optionsEchelle(it.echelle);
  if (o) return `<select class="fr-select fr-select--sm" id="${id}" data-eval-item="${it.id}" aria-label="${lib}"><option value="">—</option>${o.map((x) => `<option${String(valeur) === x ? " selected" : ""} value="${esc(x)}">${esc(LIBELLES[x] || x)}</option>`).join("")}</select>`;
  const b = bornes(it.echelle) || [0, 10];
  return `<input class="fr-input" type="number" id="${id}" data-eval-item="${it.id}" aria-label="${lib}" min="${b[0]}" max="${b[1]}" value="${valeur == null ? "" : esc(valeur)}">`;
}
const AVIS_VERS_ACCORD = { "Favorable": "F", "Réservé": "R", "Défavorable": "D" };
const estIen = (it) => it.bloc === "Accords" && String(it.item).trim().toUpperCase() === "IEN";
/* Blocs d'évaluation applicables au dossier (classe de l'élève), avec leurs valeurs */
function blocsEval(c, d) {
  const classe = d.eleve_classe;
  const pertinents = items.filter((it) => !it.classes.length || it.classes.includes(classe));
  const blocs = new Map();
  pertinents.forEach((it) => { if (!blocs.has(it.bloc)) blocs.set(it.bloc, []); blocs.get(it.bloc).push(it); });
  return [...blocs.entries()].map(([nom, lst]) => {
    const deIen = (it) => estIen(it) && AVIS_VERS_ACCORD[d.avis_ien];   // avis saisi dans l'interface IEN : pas de double saisie
    const valeurs = lst.map((it) => (deIen(it) ? AVIS_VERS_ACCORD[d.avis_ien] : (evaluations.get(`${c.id}-${it.id}`) || {}).valeur));
    return { nom, lst, valeurs, deIen, radar: lst[0].affichage === "radar" && lst.length >= 3 };
  });
}
/* Grille 2 × 3 : case 1 = les 4 blocs sans araignée (dans cet ordre), puis les radars */
const BLOCS_SYNTHESE = ["Accords", "Relation famille", "Accompagnements extérieurs", "Aménagements"];
function repartir(blocs) {
  return {
    synth: BLOCS_SYNTHESE.map((n) => blocs.find((b) => b.nom === n)).filter(Boolean),
    radars: blocs.filter((b) => b.radar),
    extras: blocs.filter((b) => !b.radar && !BLOCS_SYNTHESE.includes(b.nom)),
  };
}
function vueEvaluation(c, d) {
  const classe = d.eleve_classe;
  const liste = (b) => `<dl class="evals">${b.lst.map((it, i) => `<div class="evals__ligne"><dt><label${saisie && !b.deIen(it) ? ` for="ev-${it.id}"` : ""}>${esc(it.item)}</label></dt><dd>${b.deIen(it) ? `${champEval(it, b.valeurs[i], c, true)} <span class="fr-text--xs fr-hint-text">avis de l'IEN</span>` : champEval(it, b.valeurs[i], c)}</dd></div>`).join("")}</dl>`;
  const detail = (b) => b.lst.some(b.deIen) && d.avis_ien_detail ? `<p class="fr-text--sm fr-mt-1w"><strong>Avis de l'IEN :</strong> ${esc(d.avis_ien_detail)}</p>` : "";
  const sousBloc = (b) => `<div class="sous-bloc"><h3>${esc(b.nom)}</h3>${liste(b)}${detail(b)}</div>`;
  const { synth, radars, extras } = repartir(blocsEval(c, d));
  const cartes = [
    synth.length ? `<div class="carte carte--synthese">${synth.map(sousBloc).join("")}</div>` : "",
    ...radars.map((b) => `<div class="carte carte--radar"><h3>${esc(b.nom)}</h3>${radarSvg(b.nom, b.lst, b.valeurs)}${bilanCdoea(b.nom, b.lst, b.valeurs)}${liste(b)}</div>`),
    ...extras.map((b) => `<div class="carte">${sousBloc(b)}</div>`),
  ];
  if (!items.length) return `<p class="vide">Le référentiel Items_eval est vide.</p>`;
  return `<p class="fr-text--sm fr-hint-text">Grille adaptée à la classe de l'élève : ${esc(classe || "classe non renseignée")}.</p><div class="grille grille--eval">${cartes.join("")}</div>`;
}
/* Évaluation en mode présentation : grille 2 × 3, sans légendes sous les radars */
function vueEvaluationPres(c, d) {
  const blocPres = (b) => `<section class="pres__bloc"><h2>${esc(b.nom)}</h2><ul>${b.lst.map((it, i) => `<li><span>${esc(it.item)}</span> ${badgeValeur(it, b.valeurs[i], true)}</li>`).join("")}</ul></section>`;
  const { synth, radars, extras } = repartir(blocsEval(c, d));
  const detailIen = d.avis_ien_detail ? `<p class="pres__detail"><strong>Avis de l'IEN :</strong> ${esc(d.avis_ien_detail)}</p>` : "";
  return `<div class="pres__grille">
      ${synth.length ? `<div class="pres__synthese">${synth.map(blocPres).join("")}${detailIen}</div>` : ""}
      ${radars.map((b) => `<figure class="pres__radar"><figcaption>${esc(b.nom)}${bilanCdoea(b.nom, b.lst, b.valeurs)}</figcaption>${radarSvg(b.nom, b.lst, b.valeurs, true)}</figure>`).join("")}
      ${extras.map((b) => `<div class="pres__synthese">${blocPres(b)}</div>`).join("")}
    </div>`;
}
/* Réduit la page présentation pour qu'elle tienne dans la fenêtre, sans défilement */
function ajusterPresentation() {
  const fit = document.getElementById("pres-fit"), zone = $("contenu");
  if (!fit) return;
  fit.style.transform = ""; fit.style.width = ""; zone.style.height = "";
  const haut = zone.getBoundingClientRect().top + window.scrollY;
  const dispo = window.innerHeight - haut - 24;
  fit.style.height = `${dispo}px`;
  document.querySelectorAll(".pres__synthese").forEach((el) => { el.style.zoom = ""; const r = el.clientHeight / el.scrollHeight; if (r < 1) el.style.zoom = String(Math.max(0.55, r - 0.01)); });  // la synthèse se réduit pour tenir dans sa case           // la grille (radars) occupe toute la hauteur disponible
  const k = Math.min(1, dispo / Math.max(fit.scrollHeight, dispo));
  if (k < 1) { fit.style.transformOrigin = "top left"; fit.style.transform = `scale(${k})`; fit.style.width = `${100 / k}%`; zone.style.height = `${fit.scrollHeight * k}px`; }
}
window.addEventListener("resize", ajusterPresentation);
/* Écriture d'une valeur : on ne supprime jamais une ligne (historique pour les recours), on la vide */
let fileEcriture = Promise.resolve();
function ecrireEval(itemId, brut) {
  const it = items.find((x) => x.id === itemId); if (!it || commId == null) return;
  const cle = `${commId}-${itemId}`, cid = commId;
  let valeur = brut;
  if (!optionsEchelle(it.echelle)) valeur = brut === "" ? "" : Number(brut);
  const avant = evaluations.get(cle);
  evaluations.set(cle, { id: avant ? avant.id : null, valeur });
  fileEcriture = fileEcriture.then(async () => {
    try {
      const ex = evaluations.get(cle);
      if (ex && ex.id) await grist.docApi.applyUserActions([["UpdateRecord", "Evaluations", ex.id, { valeur }]]);
      else {
        const r = await grist.docApi.applyUserActions([["AddRecord", "Evaluations", null, { commission: cid, item: itemId, valeur }]]);
        evaluations.set(cle, { id: r && r.retValues ? r.retValues[0] : null, valeur });
      }
      alerte("success", "Enregistré.");
    } catch (e) { alerte("error", "Enregistrement impossible : " + (e && e.message ? e.message : e)); }
  });
  rendre();
  document.getElementById(`ev-${itemId}`)?.focus();
}
function majBarre(d) {
  // Dans un dossier : le nom de l'élève remplace le sélecteur de séance ; bouton Présentation / Retour à la saisie
  $("groupe-seance").hidden = !!d;
  $("nom-eleve").hidden = !d;
  $("btn-pres").hidden = !d;
  $("btn-accueil").hidden = !d;
  if (d) {
    $("nom-eleve").innerHTML = `<strong>${esc(d.eleve_nom)} ${esc(d.eleve_prenom)}</strong> <span class="fr-badge fr-badge--blue-ecume fr-badge--no-icon">${esc(d.eleve_classe || "classe ?")}</span>`;
    $("btn-pres").textContent = mode === "presentation" ? "Retour à la saisie" : "Présentation";
    $("btn-pres").classList.toggle("fr-btn--secondary", mode === "presentation");
  }
}
function rendre() {
  rendreSelecteur();
  majBarre(null);
  document.body.classList.toggle("mode-pres", mode === "presentation" && !recap);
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
  majBarre(d);
  if (mode === "presentation") {
    if (!PAGES_PRES.includes(section)) section = 1;
    $("points").innerHTML = PAGES_PRES.map((i) => { const nom = i === TOUT ? "Tout sur une page" : SECTIONS[i]; return `<button type="button" title="${esc(nom)}" aria-label="${esc(nom)}" data-s="${i}"${i === section ? ' aria-current="true"' : ""}></button>`; }).join("");
    const bouton = `<p class="pres__bouton-decision"><button type="button" class="fr-btn fr-btn--lg" data-decision>Décision${c.decision ? " : " + esc(c.decision) : ""}</button></p>`;
    const page = { 0: () => vueSituation(c, d), 1: () => vueEvaluationPres(c, d) + bouton };
    $("contenu").innerHTML = `<div class="pres" id="pres"><div class="pres__fit" id="pres-fit">${section === 1 ? "" : `<h2 class="fr-h5">${esc(SECTIONS[section])}</h2>`}${page[section]()}</div></div>`;
    ajusterPresentation();
    return;
  }
  $("points").innerHTML = [...SECTIONS, "Tout afficher"].map((nom, i) => `<button type="button" title="${esc(nom)}" aria-label="${esc(nom)}" data-s="${i}"${i === section ? ' aria-current="true"' : ""}></button>`).join("");
  const corps = [() => vueSituation(c, d), () => vueEvaluation(c, d), () => vueBientot("Pièces jointes"), () => vueDecision(c)];
  const affichees = section === TOUT ? SECTIONS.map((_, i) => i) : [section];
  $("contenu").innerHTML = affichees.map((i) => `<section class="section"><h2 class="fr-h5">${esc(SECTIONS[i])}</h2>${corps[i]()}</section>`).join("")
    + `<p class="aide">← → dossier · ↑ ↓ page · pastilles à droite : choisir la page, la dernière affiche tout${saisie ? "" : " · les notes confidentielles ne sont jamais affichées"}</p>`;
}
function allerDossier(delta) {
  const liste = dossiersDeLaSeance();
  if (!liste.length) return;
  if (recap) { if (delta > 0) { recap = false; commId = liste[0].id; section = sectionInitiale(); rendre(); } return; }
  const idx = liste.findIndex((c) => c.id === commId);
  if (idx === 0 && delta < 0) { recap = true; rendre(); return; }
  const n = Math.min(liste.length - 1, Math.max(0, idx + delta));
  if (liste[n].id === commId) return;
  commId = liste[n].id; section = mode === "presentation" ? section : 0; rendre();
  try { grist.setCursorPos({ rowId: commId }); } catch (e) {}
}
function allerSection(delta) {
  const ordre = mode === "presentation" ? PAGES_PRES : [0, 1, 2, 3, TOUT];
  const i = ordre.indexOf(section);
  const n = ordre[Math.min(ordre.length - 1, Math.max(0, (i < 0 ? 0 : i) + delta))];
  if (n !== section) { section = n; rendre(); }
}
document.addEventListener("keydown", (ev) => {
  if (/^(TEXTAREA|INPUT|SELECT)$/.test(ev.target.tagName) || ev.target.closest("dialog")) return;
  const k = ev.key;
  if (k === "ArrowRight") { allerDossier(1); ev.preventDefault(); }
  else if (k === "ArrowLeft") { allerDossier(-1); ev.preventDefault(); }
  else if (k === "ArrowDown" && !recap) { allerSection(1); ev.preventDefault(); }
  else if (k === "ArrowUp" && !recap) { allerSection(-1); ev.preventDefault(); }
});
$("prec").addEventListener("click", () => allerDossier(-1));
$("suiv").addEventListener("click", () => allerDossier(1));
$("points").addEventListener("click", (ev) => { const b = ev.target.closest("[data-s]"); if (b) { section = Number(b.dataset.s); rendre(); } });
$("seance").addEventListener("change", (ev) => { seanceId = Number(ev.target.value); commId = null; section = sectionInitiale(); recap = true; rendre(); });
$("btn-accueil").addEventListener("click", () => { recap = true; rendre(); });
$("btn-pres").addEventListener("click", () => {
  mode = mode === "presentation" ? "saisie" : "presentation";
  saisie = mode === "saisie";
  section = sectionInitiale();
  rendre();
});

/* ---------- Pop-up décision (présentation) ---------- */
document.addEventListener("click", (ev) => {
  if (ev.target.closest("[data-decision]")) {
    const c = commissions.find((x) => x.id === commId);
    if (!c) return;
    $("dlg-contenu").innerHTML = formDecision(c);
    $("dlg-decision").showModal();
  } else if (ev.target.closest("#dlg-fermer")) $("dlg-decision").close();
});
$("dlg-decision").addEventListener("close", () => rendre());
/* ---------- Écriture ---------- */
async function enregistrer(champs) {
  try {
    await grist.getTable().update({ id: commId, fields: champs });
    alerte("success", "Enregistré.");
  } catch (e) { alerte("error", "Enregistrement impossible : " + (e && e.message ? e.message : e)); }
}
document.addEventListener("focusout", (ev) => {
  if ((!saisie && !ev.target.closest("#dlg-decision")) || commId == null) return;
  const c = commissions.find((x) => x.id === commId);
  if (!c) return;
  if (ev.target.id === "f-notes" && ev.target.value !== (c.notes_projetables || "")) enregistrer({ notes_projetables: ev.target.value });
  if (ev.target.id === "f-motivation" && ev.target.value !== (c.motivation || "")) enregistrer({ motivation: ev.target.value });
});
document.addEventListener("change", (ev) => {
  if (ev.target.dataset && ev.target.dataset.evalItem) ecrireEval(Number(ev.target.dataset.evalItem), ev.target.value);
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
  else if (o) { recap = false; commId = Number(o.dataset.ouvrir); section = sectionInitiale(); rendre(); try { grist.setCursorPos({ rowId: commId }); } catch (e) {} }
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
    evaluations = new Map(lignes(await grist.docApi.fetchTable("Evaluations")).map((r) => [`${r.commission}-${r.item}`, { id: r.id, valeur: r.valeur }]));
  } catch (e) { alerte("error", "Lecture des tables impossible : " + (e && e.message ? e.message : e)); enChargement = false; return; }
  enChargement = false;
  if (seanceId == null || !seancesAvecDossiers().some((s) => s.id === seanceId)) seanceId = choisirSeanceParDefaut();
  if (!(document.activeElement && /^(TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && document.activeElement.id !== "seance")) rendre();
  if (rechargerEncore) { rechargerEncore = false; recharger(); }
}
grist.onRecords(() => { recharger(); });
