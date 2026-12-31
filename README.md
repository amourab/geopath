# GeoPath — The No-Return Geography Challenge

> **One map. One journey. No second visits.**
>
> **Play Live:** [https://amourab.github.io/geopath/](https://amourab.github.io/geopath/)

GeoPath is a full-stack interactive geography, graph theory, and strategy PWA based on **Hamiltonian paths**. Start anywhere in a country, continent, or global region and visit every required territory exactly once — crossing only verified boundaries — without ever returning to a territory twice.

---

## Features

- **15 Authoritative Vector Regions** built from open geospatial datasets (**geoBoundaries CC-BY 4.0 / OGL**, **US Census Bureau `us-atlas`**, **Natural Earth `world-atlas`**):
  - **United States (48 contiguous mainland + AK/HI ferry option & Four Corners diagonal rule)**
  - **Nigeria (36 states + FCT Abuja = 37 territories + 6 Geopolitical Zones)**
  - **Canada**, **Germany**, **Brazil**, **India**, **Africa**, **Europe**, **Asia**, **South America**, **North & Central America**, **Oceania**, **Antarctica Research Sectors**, and **World Explorer**.
- **Interactive Vector Map & Numbered Route Visualization**:
  - High-contrast typography with clickable US Northeast Atlantic callout badges (`VT`, `NH`, `MA`, `RI`, `CT`, `NJ`, `DE`, `MD`), zoom/pan/fit/fullscreen, 4 map styles (`Political`, `Minimal`, `Terrain`, `Satellite`), and toggleable color-blind patterns.
  - Luminous Electric Sky-Cyan active-state highlight and directional route lines with **numbered step circles (`1`, `2`, `3`, ...)** across live play, Win/Loss route recaps, replay playback, and verified winning solutions.
- **Deterministic Graph & Hamiltonian Solver Engine** (`src/engine/`):
  - Separate boundary rules for land borders, diagonal corners, bridges, tunnels, maritime ferries, and Road Warrior highway corridors.
  - Instant optimistic move execution paired with server-side authoritative validation, WebSocket multiplayer races (`/api/ws`), Daily Challenges, Custom Puzzle Builder, Geography Master quizzes with SM-2 spaced repetition, Impossible Map mathematical proofs, and a Personal World Mastery Dashboard.

---

## Local Setup

### Prerequisites
- **Node.js 22 LTS** (uses built-in `node:sqlite` — zero native build tools required)

### Run Locally
```bash
cp .env.example .env
npm install
npm run dev
```
Open **http://localhost:3000** in your browser. Create any player account in the app or play directly as a guest.

### Automated Tests & Typecheck
```bash
npm run typecheck
npm test
```

---

## Production Deployment (Docker + PostgreSQL / PostGIS)

1. Copy `.env.example` to `.env` and populate strong random values for `POSTGRES_PASSWORD` and `GEOPATH_SESSION_SECRET` (for example via `openssl rand -hex 32`).
2. Start PostgreSQL 16 + PostGIS 3.4 and the production web server:
```bash
docker compose up -d --build
```
The full PostGIS spatial DDL schema is included in [`db/postgres-postgis-schema.sql`](db/postgres-postgis-schema.sql).
