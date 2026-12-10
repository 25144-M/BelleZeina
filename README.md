# Belle Zeina

Plateforme reliant les habitants de Tevragh Zeina à la municipalité. Une photo suffit : l'IA identifie le type de problème, sa gravité et rédige la description. La municipalité reçoit une liste triée par priorité.

- **`/`** (`index.html`) — interface citoyenne : carte, photo, « Moi aussi », suivi Nouveau → En cours → Résolu.
- **`/dashboard`** (`dashboard.html`) — tableau de bord municipal : file triée par priorité, carte, changement de statut diffusé en temps réel.

## Démarrer en 30 secondes (mode démo)

```powershell
npm install
npm run dev
```

Sans configuration Supabase, l'application tourne en **mode démo** : données dans le navigateur, synchronisées en temps réel entre onglets (ouvrez la vue citoyen et le tableau de bord côte à côte), analyse IA simulée. Idéal pour répéter la démo.

## Brancher Supabase (vrai temps réel multi-appareils + vraie IA)

1. Créez un projet sur supabase.com.
2. SQL Editor → collez et exécutez `supabase/migrations/001_init.sql` (table, fonction « Moi aussi », RLS, realtime, bucket `photos`).
3. Déployez la fonction IA (Supabase CLI) :
   ```powershell
   supabase link --project-ref <votre-ref>
   supabase secrets set ANTHROPIC_API_KEY=<votre clé>
   supabase functions deploy analyze-report --no-verify-jwt
   ```
4. Copiez `.env.example` en `.env` et renseignez `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY`.

## Déployer sur Vercel

Importez le dépôt dans Vercel (preset Vite détecté automatiquement), ajoutez les deux variables `VITE_SUPABASE_*` dans Settings → Environment Variables, puis déployez. Générez le QR code de l'URL pour la démo.

## Comment marche la priorisation

`priorité = gravité × (1 + ln(personnes concernées))`

| Gravité | 1 personne | 10 personnes | 50 personnes |
|---|---|---|---|
| 2 (visible) | 2 | 6,6 | 9,8 |
| 4 (risque) | 4 | 13,2 | 19,6 |
| 5 (danger) | 5 | 16,5 | 24,6 |

Le logarithme évite qu'un problème mineur très partagé écrase un danger immédiat. Au-dessus de 10 : priorité haute.

**Doublons** : à la création, les signalements ouverts de même catégorie à moins de 120 m sont proposés avec un bouton « Moi aussi ». Chaque « Moi aussi » agrandit la zone sur la carte.

## Structure

```
index.html, dashboard.html     pages
src/citizen.js                 interface citoyenne
src/dashboard.js               tableau de bord municipal
src/mapview.js                 carte Leaflet limitée à Tevragh Zeina
src/store.js                   Supabase ou mode démo local
src/ai.js                      compression photo + appel IA
src/shared.js                  catégories, zone, score, doublons
supabase/migrations/           schéma SQL
supabase/functions/analyze-report/   fonction Edge (Claude, vision)
```

## À faire avant une vraie mise en service

- **Limites de la commune** : `ZONE` dans `src/shared.js` est un tracé approximatif — remplacez-le par le tracé officiel.
- **Authentification des agents** : pour la démo, la mise à jour du statut est ouverte (`to anon`). En production, passez la politique RLS « statut par agents » à `to authenticated` et connectez les agents via Supabase Auth.
- **Anti-abus** : limiter le nombre de « Moi aussi » par appareil côté serveur (aujourd'hui contrôlé côté navigateur).
