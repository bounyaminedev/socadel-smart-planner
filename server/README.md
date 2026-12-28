# SOCADEL Smart Planner API

API privée de réception et de conservation des images sources du planning.

## Démarrage local

```bash
cd server
cp .env.example .env
npm install
npm run dev
```

L'API écoute par défaut sur http://localhost:8787.

## Routes

- `GET /health` : vérification de disponibilité.
- `POST /api/v1/sources` : envoi multipart avec un ou plusieurs champs `images`.

Formats acceptés : JPEG, PNG et WebP. Limites par défaut : 20 images, 15 Mio par image. Le type MIME déclaré est vérifié à nouveau à partir de la signature réelle du fichier. Les fichiers acceptés sont stockés hors du dossier public et identifiés par UUID. La réponse fournit leur empreinte SHA-256 pour détecter les doublons.

## Configuration

Copier `.env.example` vers `.env`. En production, définir explicitement `CORS_ORIGINS`, `UPLOAD_DIR` sur un volume persistant privé et les limites d'upload. Aucun secret de fournisseur OCR/IA ne doit être placé dans le frontend.

## Limitation actuelle

Cette première version conserve les originaux sur disque et retourne leurs métadonnées. La base de données, l'authentification, le stockage objet distant et le traitement OCR seront ajoutés dans les étapes suivantes avant toute mise en production publique.
