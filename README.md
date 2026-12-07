# DataBridge AI

**Intelligent Data Migration & Mapping Platform**

Professional SaaS tool for enterprises, IT consultants and data teams to analyze, map, transform and migrate data between heterogeneous systems.

## Vision

DataBridge AI automatically:
- Discovers data types, formats and semantic meaning
- Profiles data quality
- Compares source vs destination structures
- Suggests intelligent mappings
- Applies transformations
- Simulates migrations
- Exports cleaned data + documentation

## Tech Stack (MVP)

| Layer | Technology |
|-------|------------|
| Frontend | React 18 + TypeScript + Vite + Tailwind CSS |
| Backend | Node.js + Express + TypeScript |
| Database | SQLite (Prisma) — ready for PostgreSQL |
| Auth | JWT + bcrypt, multi-tenant isolation |
| File processing | csv-parse, SheetJS (xlsx) |
| Engines | Deterministic type detection, profiling, mapping, transformation |

## Quick Start

### Backend
```bash
cd backend
npm install
npx prisma generate
npx prisma db push
npx tsx prisma/seed.ts
npm run dev
```
API: http://localhost:3001

Demo: demo@databridge.ai / Demo1234!

### Frontend
```bash
cd frontend
npm install
npm run dev
```
UI: http://localhost:5173

## Core MVP Features

1. Authentication — Register / Login, multi-tenant
2. Projects — status workflow
3. File Upload — CSV, XLSX, JSON + auto-profile
4. Data Profiling — quality scores, semantic types
5. Type Detection — Email, Phone, Date, Currency, Postal, Boolean...
6. Source/Destination Comparison
7. Intelligent Mapping (exact, name, semantic, calculated)
8. Transformations (trim, concat, formatDate, etc.)
9. Preview before/after
10. Export CSV / XLSX / JSON
11. Dashboard + History

## Architecture

Extensible connectors, deterministic engines first, multi-tenancy by tenantId on every table, JWT auth, file isolation.

## License

Proprietary — DataBridge AI
# DataBridgeAI
