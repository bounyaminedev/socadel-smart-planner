# SOCADEL Smart Planner

PWA mobile-first pour importer les communiqués officiels de rationnement électrique SOCADEL, conserver leurs images originales, contrôler les programmes extraits et produire des documents fiables.

## Fonctionnalités disponibles

- Interface opérateur protégée par mot de passe et session navigateur HttpOnly.
- Tableau de bord et historique alimentés par les programmes réels de l'API.
- Import de plusieurs images JPEG, PNG et WebP vers un stockage privé.
- Conservation des métadonnées et de l'empreinte SHA-256 des images.
- API de préparation, correction et validation des programmes avec traçabilité.
- Extraction OCR Gemini déclenchée par l’opérateur après import, avec lecture renforcée des cellules de quartier fusionnées et seconde passe ciblée pour récupérer les secteurs manquants lorsque les coordonnées du tableau sont disponibles. Les lignes restent en statut `PENDING`.
- Écran de contrôle des images sources, correction des horaires/localisations et validation ligne par ligne.
- Génération et téléchargement d’un PDF A4 regroupé par région, réservé aux programmes validés.

Aucune donnée de démonstration n'est affichée comme donnée réelle. Un lot d'images importé n'est pas présenté comme un programme tant que l'extraction n'a pas créé celui-ci.

## Architecture

- Frontend : React, TypeScript, Vite et PWA.
- Backend : Node.js, Express, TypeScript et Prisma.
- Base de données : PostgreSQL.
- Extraction : adaptateur Google Gemini Vision côté serveur.

## Démarrage local

Prérequis : Node.js 20+, npm et Docker Compose.

### 1. Backend et PostgreSQL

```bash
cd server
cp .env.example .env
docker compose up -d postgres
npm install
npm run db:generate
npm run db:push
```

Dans `server/.env`, définir au minimum :

- `DATABASE_URL`
- `REVIEW_LOGIN_PASSWORD` (12 caractères minimum)
- `REVIEW_SESSION_SECRET` (générer avec `openssl rand -hex 32`)
- `CORS_ORIGINS=http://localhost:5173`
- `GEMINI_API_KEY` : clé API Google AI Studio (obligatoire pour lancer l’OCR).
- `GEMINI_MODEL=gemini-2.5-flash` (valeur par défaut).

Démarrer l'API :

```bash
npm run dev
```

Elle écoute par défaut sur `http://localhost:8787`.

### 2. Frontend

Depuis la racine du dépôt :

```bash
npm install
```

Créer un fichier `.env.local` à la racine :

```env
VITE_API_URL=http://localhost:8787
```

Puis démarrer :

```bash
npm run dev
```

Ouvrir `http://localhost:5173` et utiliser le mot de passe défini dans `REVIEW_LOGIN_PASSWORD`.

Le frontend utilise les cookies de session et ne contient aucun secret opérateur. En production, servir le frontend et l'API sous le même site (ou derrière un reverse proxy adapté), utiliser HTTPS et déclarer l'origine exacte dans `CORS_ORIGINS`.

## Vérifications

À la racine :

```bash
npm run typecheck
npm test
npm run build
```

Dans `server/` :

```bash
npm run typecheck
npm test
npm run build
```

## Limites actuelles

- L’export PDF est disponible pour les programmes validés ; les filtres avancés et l’export multi-programmes restent à réaliser.
- Avant une mise en production : migrations Prisma versionnées, limitation de débit partagée, stockage objet privé, sauvegardes, supervision et déploiement HTTPS.

## Sécurité

Les clés Gemini, le mot de passe opérateur, le secret de session et le token technique sont des variables serveur. Ne jamais les placer dans une variable `VITE_*`, dans le frontend ou dans Git. Les images sources sont conservées hors du dossier public.
