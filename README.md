# AuctionKing

Live player auction app for the Winter Cup 2026 tournament. Built with **React + Vite** on the frontend and a small **Express + MongoDB** API for player photo storage.

The app runs in two modes:

- **Admin** (`/admin`) — controls the auction (spin the wheel, bidding, sold/unsold, teams, settings).
- **Viewer** (`/`) — read-only public display that follows the admin in real time.

---

## Features

- Spin-the-wheel player selection rendered on an HTML5 canvas, with deceleration physics, tick sounds, and a themed reveal.
- Animated player card reveal (deal + flip) with role, base price, and rating.
- Live bidding with a 30-second countdown timer; each new bid automatically extends the timer by 5 seconds.
- SOLD stamp animation with punch/shake effects and confetti; unsold handling and re-queue.
- Team purse management (default 5,000 pts per team) with balance tracking and live leaderboards.
- Player photos stored in MongoDB, keyed by **player number** (upload/replace/delete from the admin UI).
- Real-time sync between admin and viewer tabs via `BroadcastChannel`, with a `localStorage` fallback.
- Auction state persists in `localStorage`, so refreshing keeps progress.
- Auction progress bar (sold / unsold / remaining) and end-of-auction detection.
- CSV export of results and print/save-PDF of team rosters.
- Optional sound effects for spins, reveals, and sales.

---

## Tech Stack

| Layer      | Technology                                   |
| ---------- | -------------------------------------------- |
| Frontend   | React 18, Vite 5, plain CSS                  |
| Backend    | Node.js, Express 4, Mongoose 8               |
| Database   | MongoDB (Atlas or local)                     |
| Uploads    | Multer (in-memory, 3 MB limit)               |
| Deploy     | Vercel/Netlify (static) + Render (API)       |

---

## Project Structure

```
.
├── index.html                    # Vite HTML entry
├── vite.config.js                # Vite config (dev proxy /api -> :4000)
├── package.json
├── .env.example                  # Sample environment variables
├── public/
│   └── _redirects                # SPA fallback for static hosts
├── server/
│   ├── index.js                  # Express API + MongoDB (photo storage)
│   └── flush.js                  # CLI utility to delete all stored photos
└── src/
    ├── main.jsx                  # React root
    ├── App.jsx                   # Main app: state, screens, auction logic
    ├── data.js                   # Seed players/teams + defaults
    ├── styles.css                # Global styles
    └── components/
        ├── AuctionProgress.jsx        # Sold/unsold/remaining progress bar
        └── CircularCountdownTimer.jsx # Bid countdown ring timer
```

---

## Getting Started

### Prerequisites

- Node.js 18+
- A MongoDB connection string (MongoDB Atlas free tier works)

### Install

```bash
npm install
```

### Configure environment

Copy `.env.example` to `.env` and fill in your values:

```env
MONGO_URL=mongodb+srv://<db_username>:<db_password>@auctionking.0y4kp9j.mongodb.net/auctionking
PORT=4000
VITE_ADMIN_EMAIL=admin@wintercup.com
VITE_ADMIN_PIN=admin123
```

> `VITE_*` variables are baked into the frontend bundle at build time. `MONGO_URL` and `PORT` are used by the backend only. Never commit `.env`.

### Run the backend (photo API)

```bash
npm run server
```

API runs on `http://localhost:4000` by default.

### Run the frontend

```bash
npm run dev
```

- Viewer: `http://localhost:5173/`
- Admin: `http://localhost:5173/admin`

Vite proxies `/api` to `http://localhost:4000` in development, so no extra config is needed.

### Production build

```bash
npm run build      # outputs to dist/
npm run preview    # preview the production build locally
```

---

## Available Scripts

| Script           | Description                                      |
| ---------------- | ------------------------------------------------ |
| `npm run dev`    | Start Vite dev server                            |
| `npm run build`  | Build production bundle into `dist/`             |
| `npm run preview`| Preview the production build                     |
| `npm run server` | Start the Express/MongoDB API server             |
| `npm run db:flush` | Delete all stored player photos                |

---

## How It Works

### Screens / Navigation

- **Landing** — intro screen with entry points for viewers.
- **Setup** (admin) — configure player count, team count, default budget, and base price; edit players/teams; upload photos.
- **Auction** — the wheel, active player card, bidding controls, timer, and sold/unsold actions.
- **Teams** — rosters, remaining balances, and auction summary; CSV export and print.

Viewers navigate with `?page=<screen>` query params (e.g. `/?page=auction`), and the admin controls the source of truth.

### Admin Access

Admin is protected by an email + PIN check defined by `VITE_ADMIN_EMAIL` / `VITE_ADMIN_PIN`. A successful login sets `sessionStorage.wc_admin_authed = "1"`.

The defaults (when env vars are unset) are:

- Email: `admin@wintercup.com`
- PIN: `admin123`

Change these for any real deployment.

### Bidding & Timer

- The bid timer starts at **30 seconds** (`BID_TIMER_SECONDS`) when a player is revealed.
- Any raised bid adds **5 seconds** (`BID_EXTENSION_SECONDS`).
- The timer stops on sale/unsold. `CircularCountdownTimer` exposes `start`, `addSeconds`, and `stop` via ref.

### Real-time Sync

The admin is the source of truth. On every state change it broadcasts a snapshot on the `winter-cup-auction` `BroadcastChannel`; viewers request and apply the latest state. If `BroadcastChannel` is unavailable, a `localStorage` `storage` event fallback is used. Only works between tabs of the same browser origin.

### Persistence

Auction state is serialized under the `winter-cup-2026-auction-v1` `localStorage` key.

---

## API Reference

Base URL: `http://localhost:4000` (dev) or your deployed API URL.

| Method   | Endpoint                        | Description                              |
| -------- | ------------------------------- | ---------------------------------------- |
| `GET`    | `/api/health`                   | Health check + Mongo connection status   |
| `GET`    | `/api/players/photos`           | Map of `{ number: photoUrl }`            |
| `POST`   | `/api/players/:number/photo`    | Upload/replace photo (multipart `photo`) |
| `GET`    | `/api/players/:number/photo`    | Fetch the player's photo                 |
| `DELETE` | `/api/players/:number/photo`    | Delete the player's photo                |
| `DELETE` | `/api/players/photos`           | Delete all photos (admin/dev utility)    |

Photos are stored as binary `Buffer`s in the `photos` collection, keyed by player `number` (unique index). The `name` field is stored alongside the image. Uploads are limited to 3 MB.

---

## Deployment

### Frontend (static)

Deploy the Vite build to any static host (Vercel, Netlify, Render Static Site, etc.):

- **Build command:** `npm install && npm run build`
- **Publish/output directory:** `dist`
- **Env vars:** `VITE_ADMIN_EMAIL`, `VITE_ADMIN_PIN`

The frontend calls the API with relative `/api/...` URLs by default. On a static host there is no backend, so point the frontend at the deployed API using `VITE_API_URL` (e.g. `https://auctionking-api.onrender.com`). It is read at build time in `src/App.jsx` and prepended to every `/api` call; leave it unset to keep relative URLs (dev uses the Vite proxy).

`public/_redirects` provides SPA fallback (`/* /index.html 200`) for hosts that honor Netlify-style redirects. On Render Static Sites, add a **Redirect/Rewrite** rule `/*` → `/index.html` (Rewrite, status 200) so `/admin` and `/?page=auction` do not 404 on refresh.

### Backend (Render Web Service)

- **Build command:** `npm install`
- **Start command:** `npm run server`
- **Env vars:** `MONGO_URL`, `PORT` (Render sets `PORT` automatically), `VITE_ADMIN_EMAIL`, `VITE_ADMIN_PIN`

> Note: A static-only deploy cannot run the Express API, so photo features will not work without a separate web service.

---

## Environment Variables

| Variable           | Used by   | Description                                   |
| ------------------ | --------- | --------------------------------------------- |
| `MONGO_URL`        | Backend   | MongoDB connection string                     |
| `PORT`             | Backend   | API port (default `4000`)                     |
| `VITE_ADMIN_EMAIL` | Frontend  | Admin login email                             |
| `VITE_ADMIN_PIN`   | Frontend  | Admin login PIN                               |
| `VITE_API_URL`     | Frontend  | Base URL of the API (omit for relative `/api`) |

---

## Notes

- `legacy-static.html` is an earlier standalone prototype and is not part of the React build.
- `server/flush.js` and `DELETE /api/players/photos` are destructive — use with care.
- Sound effects require a user interaction to unlock the browser AudioContext.
