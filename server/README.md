# SOCADEL Smart Planner API

API privée de réception et de conservation des images sources du planning, avec persistance PostgreSQL.

## Démarrage local

Prérequis : Node.js 20+ et Docker Compose.

```bash
cd server
cp .env.example .env
docker compose up -d postgres
npm install
npm run db:generate
npm run db:push
npm run dev
```

L'API écoute par défaut sur http://localhost:8787. La route `GET /health` vérifie aussi la connexion à PostgreSQL.

## Routes

- `GET /health` : état de l'API et de la base de données.
- `POST /api/v1/sources` : envoi multipart avec un ou plusieurs champs `images`.

Formats acceptés : JPEG, PNG et WebP. Limites par défaut : 20 images, 15 Mio par image. Le type MIME déclaré est vérifié à nouveau à partir de la signature réelle du fichier. Les fichiers acceptés sont stockés hors du dossier public. Chaque envoi crée un lot `UploadBatch` et ses métadonnées `SourceAsset` dans PostgreSQL : nom d'origine, clé de stockage privée, type, taille, empreinte SHA-256 et date de réception.

## Modèle de données

- `UploadBatch` : lot d'images et état global du traitement.
- `SourceAsset` : provenance et empreinte de chaque image originale.
- `ScheduleProgram` : programme associé à un lot.
- `ScheduleEntry` : ligne extraite, plage horaire, localisation, statut de validation et coordonnées de provenance dans l'image.

Les entrées de planning sont conçues pour garder la trace de la page, ligne et colonne d'origine et imposer une validation humaine via `ReviewStatus`.

## Configuration

Copier `.env.example` vers `.env`. En production, utiliser un PostgreSQL managé, définir explicitement `CORS_ORIGINS`, configurer `UPLOAD_DIR` sur un volume persistant privé et remplacer tous les identifiants locaux. Ne jamais placer de secret OCR/IA dans le frontend.

`npm run db:push` synchronise le schéma pour le développement. Pour la production, les changements de schéma devront être livrés sous forme de migrations Prisma versionnées et déployées avec `prisma migrate deploy`.

## Extraction OCR/IA (service interne)

Un adaptateur Google Gemini Vision est disponible dans `src/extraction/gemini-provider.ts`. Il envoie les images au modèle configuré et exige une réponse JSON structurée. Le prompt interdit explicitement de déduire ou d'inventer des quartiers, horaires et dates. Les résultats sont ensuite validés par Zod et restent tous en attente de validation humaine.

Configurer côté serveur uniquement :

- `GEMINI_API_KEY` : clé API Google AI Studio. Elle n'est jamais envoyée au frontend.
- `GEMINI_MODEL` : modèle Gemini Vision (par défaut `gemini-2.5-flash`).

`src/extraction/service.ts` orchestre le traitement de toutes les images d'un lot, vérifie que les dates sont cohérentes, conserve la provenance de chaque ligne et enregistre les candidats dans une transaction PostgreSQL. Les lots contenant plusieurs dates sont refusés afin d'éviter de fusionner des programmes différents.

L'orchestrateur est volontairement interne : aucune route HTTP ne permet encore de lancer l'extraction. Il faut d'abord mettre en place l'authentification et les droits opérateur avant d'exposer cette action.

## Limites actuelles

Le pipeline OCR dispose maintenant d'un adaptateur Gemini et d'un service de persistance, mais il n'est pas encore activable depuis l'interface : la route sécurisée de lancement, l'écran de revue/validation, l'authentification, le stockage objet distant et les migrations de production restent à construire. Ne pas exposer cette API publiquement avant leur mise en place et une configuration de production adaptée.
