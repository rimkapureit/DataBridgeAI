# DataBridge AI — Architecture Technique

## Vue d'ensemble

Application SaaS multi-tenant pour la migration et le mapping de données.

```
┌─────────────┐     HTTPS      ┌──────────────────┐
│  React SPA  │ ──────────────►│  Express API     │
│  (Vite+TS)  │                │  JWT Auth        │
└─────────────┘                │  Multi-tenant    │
                               └────────┬─────────┘
                                        │
                    ┌───────────────────┼───────────────────┐
                    ▼                   ▼                   ▼
              ┌──────────┐      ┌─────────────┐     ┌────────────┐
              │ Prisma   │      │  Engines    │     │ Connectors │
              │ SQLite/  │      │  Profiler   │     │ File (CSV  │
              │ Postgres │      │  Mapping    │     │ XLSX JSON) │
              └──────────┘      │  Transform  │     │ + future   │
                                │  TypeDetect │     │ SQL/API    │
                                └─────────────┘     └────────────┘
```

## Multi-tenancy

Chaque enregistrement métier porte un `tenantId`.
Le JWT contient `tenantId` + `role`.
Toutes les requêtes filtrent par tenant.

Rôles : `admin` | `analyst` | `client`

## Engines (cœur métier)

### TypeDetector
Détection déterministe (regex + statistiques) :
email, phone, date, currency, postal_code, boolean, uuid, url, integer, decimal, identifier, text.
Confiance 0-100 basée sur le taux de match sur échantillon.

### DataProfiler
Par colonne : nulls, uniques, doublons, validité sémantique, longueurs, exemples, score qualité 0-100.
Score global = moyenne pondérée.

### MappingEngine
- Similarité de noms (Levenshtein + tokens)
- Alias sémantiques (firstname ↔ prenom, email ↔ mail…)
- Boost type sémantique
- Champs calculés (FirstName + LastName → FullName)
- Détection conversions de format (dates)

### TransformationEngine
uppercase, lowercase, trim, replace, concatenate, split, formatDate, toNumber, default, removeAccents…
Preview avant/après. Erreurs ligne/colonne/valeur.

## Connecteurs

Interface générique `FileConnector` (extensible).
MVP : CSV (auto-delimiter), XLSX, JSON.
Architecture prête pour : PostgreSQL, MySQL, REST, OAuth2, Google Sheets, Salesforce.

## Workflow statut projet

draft → analysis → mapping → validation → ready → running → completed | failed

## Sécurité

- Helmet, rate-limit, CORS strict
- Validation type/taille fichiers
- bcrypt cost 12
- Isolation tenant
- Secrets jamais exposés frontend
- Fichiers temporaires isolés

## Extensibilité future

- AIAnalysisEngine (OpenAI / Anthropic / local) — couche indépendante
- Jobs asynchrones (queue)
- Streaming gros volumes
- Stripe (Free / Pro / Business)
- Export PDF rapports
