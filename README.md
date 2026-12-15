# grist-widget-commission

Widget Grist pour la commission CDOEA (évaluation des dossiers SEGPA).

- Se branche sur la table `Commissions` (accès complet requis).
- Navigation : ← → entre les dossiers d'une séance, ↑ ↓ entre les sections d'un dossier.
- Mode projection (par défaut) et mode saisie.

Version 1 : section Situation, section Décision. Évaluation (radars) et pièces jointes à venir.

## Fichiers

- `vendor/dsfr/` et `vendor/grist/` : DSFR et API de plugin Grist hébergés dans le dépôt (aucun appel à un site tiers). Copiés depuis `grist-widget-affectation`.
- `src/accessibilite.js` : menu flottant « Affichage » (taille du texte, densité, thème, interligne, liens soulignés, animations réduites) et bouton « Retour en haut ».
- Politique de sécurité de contenu dans `index.html` : si le widget reste blanc après une modification, chercher « Refused to … » dans la console.
