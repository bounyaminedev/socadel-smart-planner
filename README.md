# SOCADEL Smart Planner

Plateforme web progressive (PWA) pour transformer les communiqués de rationnement électrique de la SOCADEL en programmes PDF clairs, vérifiables et regroupés par région.

## Objectif

- Importer plusieurs images de communiqués.
- Extraire les dates, régions, secteurs, quartiers et plages horaires avec assistance IA.
- Faire vérifier et corriger les données avant publication.
- Générer un PDF combiné, avec une section par région.

## Principes de fiabilité

- Ne jamais inventer une donnée manquante.
- Conserver les informations originales et leur provenance.
- Signaler les lectures incertaines.
- Exiger une validation humaine avant l'export PDF.

## Architecture

Le dépôt accueillera une application React + TypeScript + Vite (PWA), ainsi qu'un backend séparé pour l'analyse d'images et la génération PDF. Les secrets d'API resteront exclusivement côté serveur.

## Statut

Initialisation du projet — Phase 1 : fondations et interface.
