# Bud-J — budget, pots et patrimoine d'un couple

Next.js (App Router, JavaScript) · Supabase (Auth + Postgres + RLS) · Recharts · Vercel. Aucun identifiant bancaire stocké : import de fichiers (CSV/Excel) uniquement. Interface en français, montants en euros, usage mobile important.

## Mise en route

1. **Supabase** (région UE) : créer les 2 utilisateurs (Auth → Users, « Auto Confirm »), **désactiver « Allow new users to sign up »**.
2. **SQL Editor**, dans l'ordre : `supabase/schema.sql`, `002_pots.sql`, `003_placements.sql`, `004_grants.sql`, `008_update.sql` (cumulatif, relançable : il contient aussi les nouveautés v10 à v12).
3. **Vercel** (depuis le dépôt GitHub) — variables d'environnement :
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (publiques par conception : seule la RLS protège les données) ;
   - `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET` (serveur uniquement, jamais en `NEXT_PUBLIC_`) : réservées à la tâche planifiée des cours (`vercel.json`).
4. Local : `cp .env.example .env.local && npm install && npm run dev`. Tests : `npm test` (Node ≥ 20, sans dépendance).

## Organisation du code

```
app/                    une page = un écran ; elles orchestrent (chargement, états, mise en page)
  page.js               tableau de bord (répartition, flux Sankey, évolution, tableau)
  transactions/         opérations (liste filtrée, import, doublons, catégorisation)
  pots/  patrimoine/  reglages/
  api/                  routes serveur : cours Yahoo (cron + bouton) et fiche d'un placement
components/             composants réutilisables, un dossier par écran pour ses morceaux
  transactions/ patrimoine/ pots/ reglages/   (fenêtres, onglets, hooks propres à l'écran)
lib/                    logique sans interface — testable
  utils.js              helpers partagés (r2, parseDecimal, isoToday, normHeader)
  parsers.js            imports bancaires (Fortuneo, Crédit Agricole, Crédit Mutuel, modèle GSheet)
  positions.js          import de portefeuille (CSV « , » ou « ; », Excel)
  analytics.js          agrégats du tableau de bord, Sankey groupé
  pots.js wealth.js     règles métier des pots et du patrimoine
  categories.js rules.js duplicates.js reconcile.js geo.js prices.js export.js
  data.js               accès Supabase génériques (fetchAll, loaders, annulation des modifications)
supabase/               schéma et migrations
tests/                  tests unitaires (node:test) des modules de lib/
```

Conventions : un fichier = une responsabilité ; les accès base passent par `getSupabase()` (jamais de clé service côté navigateur) ; toute modification annulable passe par `pushUndo` (Ctrl+Z global) ; les confirmations par `confirmAsk` ; les données lourdes sont mises en cache mémoire (`lib/cache.js`) puis rafraîchies en arrière-plan.

## Règles métier

- **Excédent** = revenus − dépenses perso (virements vers le commun inclus), hors dépenses payées par un pot. Déficit débité du pot *Imprévu* ; le pot *Reste* prend le solde non réparti.
- *Transfert interne* ignoré partout. *Vir. compte commun* : dépense en vue Perso, revenu en vue Commun, exclu en Consolidé. Un crédit rangé dans une catégorie de dépense vient en déduction (remboursement).
- Une catégorie peut être liée à un pot (propre à chaque utilisateur) : ses opérations sont payées par défaut par ce pot (déclencheur SQL `tx_default_pot`).
- Catégories, groupes et règles de catégorisation sont communs aux deux utilisateurs.
- Patrimoine : un actif se rattache à un compte et hérite de sa banque / enveloppe. Les cours Yahoo ne sont appelés que sur demande (« Actualiser les cours ») ou par la tâche quotidienne ; le résumé des fonds (secteurs, frais) seulement sur demande.
- Réconciliation : entre deux soldes bancaires connus, la somme des opérations doit égaler la variation ; un écart passe le mois en « À faire » sur le tableau de bord.

## Sécurité

Row Level Security sur toutes les tables (compte perso = propriétaire ; compte commun = les 2 utilisateurs). Inscriptions désactivées. Routes `/api` : jeton Supabase vérifié (ou `CRON_SECRET` pour la tâche planifiée). Sauvegarde/export dans Réglages ; « Déconnecter tous les appareils » disponible.

## Ajouter une banque

`lib/parsers.js` → `parseBankCsv` : détection de l'en-tête, sens des montants, ordre des dates ; ajouter un test dans `tests/parsers.test.mjs` à partir d'un export anonymisé.
