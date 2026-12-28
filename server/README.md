# SOCADEL Smart Planner API

API privée de réception, conservation, extraction et revue des programmes officiels de rationnement SOCADEL.

## Démarrage local

Prérequis : Node.js 20+ et Docker Compose.

```bash
cd server
cp .env.example .env
docker compose up -d postgres
npm install
npm run db:generate
npm run db:push
```

Définir dans `.env` un secret opérateur d'au moins 32 caractères. Pour en générer un :

```bash
openssl rand -hex 32
```

Copier le résultat dans `REVIEW_API_TOKEN`. Pour ouvrir une session depuis l'interface web, définir également `REVIEW_LOGIN_PASSWORD` (12 caractères minimum) et générer `REVIEW_SESSION_SECRET` avec `openssl rand -hex 32`. Démarrer ensuite l'API avec `npm run dev`.

L'API écoute par défaut sur http://localhost:8787. `GET /health` vérifie la connexion à PostgreSQL et ne nécessite pas d'authentification.

## Authentification opérateur

Les routes opérateur acceptent soit le token technique (pour les clients de confiance), soit une session navigateur. Pour le navigateur, `POST /api/v1/auth/login` échange le mot de passe opérateur contre un cookie signé `HttpOnly`, `SameSite=Strict`, valable 8 heures. En production, le cookie porte aussi l'attribut `Secure` (HTTPS obligatoire). Les tentatives de connexion sont limitées à 5 par adresse IP sur 15 minutes dans chaque instance. `GET /api/v1/auth/session` vérifie la session et `POST /api/v1/auth/logout` la ferme. Le mot de passe et la clé de signature restent côté serveur ; aucun secret n'est nécessaire dans le JavaScript du navigateur. La limitation en mémoire doit être doublée d'une protection au reverse proxy en production et partagée si plusieurs instances sont déployées.

Toutes les routes qui manipulent des images ou des programmes acceptent aussi le token technique :

```
Authorization: Bearer <REVIEW_API_TOKEN>
```

Le token technique reste exclusivement côté serveur. Sans token technique ni clé de session configurés, les routes opérateur répondent `503 OPERATOR_AUTH_NOT_CONFIGURED`. Un identifiant absent ou incorrect donne `401 UNAUTHORIZED`. Les comparaisons de secrets utilisent une comparaison à temps constant. Ne jamais intégrer un secret dans le code frontend, dans une variable Vite publique ou dans Git.

## Routes

| Méthode | Route | Fonction |
|---|---|---|
| GET | `/health` | État de l'API et de PostgreSQL |
| POST | `/api/v1/auth/login` | Ouvrir une session navigateur |
| GET | `/api/v1/auth/session` | Vérifier la session courante |
| POST | `/api/v1/auth/logout` | Fermer la session navigateur |
| POST | `/api/v1/sources` | Importer un lot via multipart, champs `images` |
| POST | `/api/v1/batches/:batchId/extract` | Lancer l’OCR Gemini sur un lot importé (opérateur authentifié) |
| GET | `/api/v1/programs` | Lister les 50 derniers programmes |
| GET | `/api/v1/programs/:programId` | Lire le programme, ses lignes et ses sources |
| PATCH | `/api/v1/programs/:programId` | Corriger la date du programme |
| PATCH | `/api/v1/entries/:entryId` | Corriger une ligne |
| PATCH | `/api/v1/entries/:entryId/review` | Marquer une ligne VALIDATED ou REJECTED |
| POST | `/api/v1/programs/:programId/validate` | Valider le programme si toutes les lignes sont validées |
| GET | `/api/v1/programs/:programId/pdf` | Télécharger le PDF du programme validé, regroupé par région |
| GET | `/api/v1/sources/:sourceId/content` | Consulter l'image originale en accès privé |

Les réponses de consultation sont marquées `Cache-Control: no-store`. Les images originales ne sont jamais exposées dans un dossier public.

### Règles de revue

- Toute ligne extraite commence en statut `PENDING`.
- Une correction de ligne la remet automatiquement en attente de validation.
- Les horaires sont contrôlés au format 24 h. Le marqueur de passage à la journée suivante doit correspondre aux heures ; les plages identiques sont refusées comme ambiguës.
- Une ligne rejetée ou en attente empêche la validation globale.
- La validation du programme et du lot associé est transactionnelle.
- Un programme validé est verrouillé contre les modifications ultérieures.
- Le PDF n’est généré que si le programme est `VALIDATED` et contient des lignes ; les horaires de nuit indiquent explicitement le passage au lendemain.
- La date du programme est corrigible avant validation.
- Chaque ligne conserve son image source, sa page, sa ligne et sa colonne lorsqu'elles sont disponibles.

## Formats et stockage

Formats acceptés : JPEG, PNG et WebP. Limites par défaut : 20 images, 15 Mio par image. Le type MIME déclaré est vérifié à nouveau à partir de la signature réelle du fichier. Les fichiers sont stockés hors du dossier public. Chaque source conserve son nom d'origine, sa clé privée, son type, sa taille, son empreinte SHA-256 et sa date de réception.

## Modèle de données

- `UploadBatch` : lot d'images et état global.
- `SourceAsset` : provenance et empreinte de chaque image.
- `ScheduleProgram` : programme associé à un lot.
- `ScheduleEntry` : ligne extraite, plage horaire, localisation, statut de revue et provenance.

## Extraction OCR/IA

L'adaptateur Google Gemini Vision se trouve dans `src/extraction/gemini-provider.ts`. Le service `src/extraction/service.ts` orchestre les images d'un lot, vérifie la cohérence des dates et enregistre les candidats dans une transaction PostgreSQL.

Configurer côté serveur uniquement dans `server/.env` (ou dans les secrets privés de l’hébergeur) :

- `GEMINI_API_KEY` : clé API Google AI Studio.
- `GEMINI_MODEL` : modèle Gemini (par défaut `gemini-2.5-flash`).

Le prompt demande une lecture structurée des tableaux et la répétition des quartiers explicitement couverts par des cellules fusionnées. Lorsqu'un secteur reste vide et que la ligne/colonne source est connue, une seconde lecture Gemini ciblée tente de le retrouver ; elle ne renseigne le champ que si les coordonnées correspondent exactement et que la confiance atteint 85 %. En cas de doute ou d'échec, le secteur reste vide plutôt que d'être inventé. Les résultats passent par validation Zod et restent tous en attente de revue. L’opérateur déclenche l’analyse avec `POST /api/v1/batches/:batchId/extract`. La route exige une session ou un token opérateur et répond `503 OCR_NOT_CONFIGURED` si `GEMINI_API_KEY` est absente. Un lot déjà extrait ne peut pas être traité une seconde fois. Les erreurs du fournisseur sont signalées sans créer de programme partiel. Les candidats créés restent `PENDING` jusqu’au contrôle humain.

## Production

Définir explicitement `CORS_ORIGINS`, `REVIEW_API_TOKEN`, `DATABASE_URL` et `UPLOAD_DIR` sur des secrets/volumes privés. Utiliser HTTPS, un PostgreSQL managé, des sauvegardes, une politique de rotation du token et une limitation de débit au niveau du reverse proxy/API. Ne pas exposer le service sans ces protections.

`npm run db:push` est réservé au développement. Les évolutions de schéma destinées à la production devront être livrées avec des migrations Prisma versionnées et déployées par `prisma migrate deploy`.

## Tests

```bash
npm run typecheck
npm test
npm run build
```
