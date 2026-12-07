# DataBridge AI — Lancer en local & avec Portainer / Docker

## Option A — Local (sans Docker)

### Prérequis
- **Node.js 18+** (idéalement 20 LTS) → [nodejs.org](https://nodejs.org)
- **npm 9+**
- Git (optionnel)

### 1. Backend

```bash
cd DataBridgeAI/backend

# Dépendances
npm install

# Base SQLite + schéma
npx prisma generate
npx prisma db push

# Compte démo (optionnel mais pratique)
npx tsx prisma/seed.ts
# → email: demo@databridge.ai
# → password: Demo1234!

# Lancer l’API (recharge auto)
npm run dev
```

API disponible sur **http://localhost:3001**  
Health check : http://localhost:3001/api/health

Variables déjà dans `backend/.env` (ou copie `.env.example`).

### 2. Frontend

Dans un **second terminal** :

```bash
cd DataBridgeAI/frontend
npm install
npm run dev
```

UI disponible sur **http://localhost:5173**

Le proxy Vite redirige `/api` → `http://localhost:3001`.

### 3. Tester le flux complet

1. Ouvre http://localhost:5173  
2. Login : `demo@databridge.ai` / `Demo1234!` (ou crée un compte)  
3. Crée un projet  
4. Upload `sample-data/customers_old.csv` en **source**  
5. Upload `sample-data/customers_new_schema.json` en **destination**  
6. Clique **Generate Mapping** → Preview → Transform & Export  

---

## Option B — Docker Compose (local)

### Prérequis
- Docker Desktop (Windows/Mac) ou Docker Engine + Compose (Linux)

### Lancer

```bash
cd DataBridgeAI

# Build + démarrage
docker compose up -d --build

# Logs
docker compose logs -f
```

| Service   | URL |
|-----------|-----|
| Frontend  | **http://localhost:8080** |
| API directe | http://localhost:3001 |

Données persistantes :
- Volume `databridge_data` → SQLite
- Volume `databridge_uploads` → fichiers uploadés / exports

### Arrêter

```bash
docker compose down
# Garder les données :
docker compose down   # volumes conservés
# Tout supprimer :
docker compose down -v
```

### Seed du compte démo (après le premier démarrage)

```bash
docker compose exec backend npx tsx prisma/seed.ts
```

(Si `tsx` n’est pas en prod, tu peux aussi t’inscrire via l’UI.)

---

## Option C — Portainer

Portainer gère les stacks Docker Compose très simplement.

### Méthode 1 — Stack depuis le fichier

1. Ouvre Portainer → **Stacks** → **Add stack**
2. Nom : `databridge-ai`
3. Colle le contenu de `docker-compose.yml`  
   **ou** choisis **Repository** si le projet est sur Git
4. Dans **Environment variables** (si besoin) :
   ```
   JWT_SECRET=un-secret-tres-long-et-aleatoire
   CORS_ORIGIN=http://IP-OU-DOMAINE:8080
   ```
5. **Deploy the stack**

### Méthode 2 — Build depuis le code sur le serveur

Sur la machine qui héberge Portainer / Docker :

```bash
# Cloner ou copier le projet
cd /opt   # ou ton chemin
# (copie DataBridgeAI ici)

cd DataBridgeAI
docker compose up -d --build
```

Puis dans Portainer → **Containers** : tu verras `databridge-backend` et `databridge-frontend`.

### Ports à ouvrir / publier
- **8080** → UI (frontend)
- **3001** → API (optionnel, déjà proxyfié via nginx)

### Volumes Portainer
Les volumes `databridge_data` et `databridge_uploads` apparaissent dans **Volumes**.  
Ne les supprime pas si tu veux conserver la base et les fichiers.

---

## Dépannage rapide

| Problème | Solution |
|----------|----------|
| `prisma` / modules manquants | Relancer `npm install` dans backend |
| Port 3001 ou 8080 déjà pris | Changer le mapping dans `docker-compose.yml` (`"8081:80"`) |
| CORS error en local | Vérifier `CORS_ORIGIN` dans `.env` / compose |
| Upload échoue | Taille max 50 Mo ; vérifier le volume `uploads` |
| Frontend ne parle pas à l’API (Docker) | nginx proxy `/api` → `backend:3001` (déjà configuré) |
| Healthcheck backend fail | Attendre 20–30 s au premier démarrage (prisma db push) |

---

## Architecture Docker (rappel)

```
┌─────────────────┐      :8080       ┌──────────────────┐
│  Navigateur     │ ───────────────► │  frontend        │
│                 │                  │  (nginx)         │
└─────────────────┘                  │  / → SPA         │
                                     │  /api → backend  │
                                     └────────┬─────────┘
                                              │
                                              ▼
                                     ┌──────────────────┐
                                     │  backend         │
                                     │  Express :3001   │
                                     │  Prisma + SQLite │
                                     │  /app/uploads    │
                                     └──────────────────┘
```

En local sans Docker : frontend Vite (`:5173`) + backend (`:3001`) séparés, proxy Vite.
