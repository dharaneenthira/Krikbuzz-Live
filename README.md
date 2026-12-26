# Krikbuzz Live – Live Cricket Match Centre with AI

A real-time, mobile-first cricket match centre featuring a live match simulator, WebSocket ball-by-ball broadcasting with missed-ball replay, over predictions & leaderboards, moderated fan chat, AI ball commentary, and an AI match assistant.

## Tech Stack
- **Frontend**: React, Vite, Tailwind CSS, Lucide Icons
- **Backend**: Node.js, Express, `ws` WebSocket Server, Helmet, Express Rate Limit
- **Database**: PostgreSQL
- **Auth**: JWT + bcrypt (`fan` / `admin` roles)
- **AI**: Google Gemini (`@google/generative-ai`)
- **Testing**: Jest + Supertest

## Local Setup

1. **Backend**:
   ```bash
   cd backend
   cp .env.example .env
   # Update DATABASE_URL, JWT_SECRET, and GEMINI_API_KEY in .env
   npm install
   npm run migrate
   npm run dev
   ```

2. **Frontend**:
   ```bash
   cd frontend
   cp .env.example .env
   npm install
   npm run dev
   ```

3. **Run Tests**:
   ```bash
   cd backend
   npm test
   ```

## Production Deployment Architecture
Because Krikbuzz Live runs a continuous 3-second match simulator and persistent WebSocket connections (`/ws`), deploy the backend on a platform that supports **long-running Node.js processes** (e.g., **Render** paid/always-on web service, **Railway**, **Fly.io**, or a **Docker/VPS** host) paired with managed **PostgreSQL**.

### Required Environment Variables
**Backend (`backend/.env`)**:
- `PORT` (e.g. `5000`)
- `NODE_ENV=production`
- `DATABASE_URL` (PostgreSQL connection string)
- `JWT_SECRET` (long random secret)
- `GEMINI_API_KEY` (optional; AI features report unavailable if unset)
- `FRONTEND_URL` (public frontend origin for CORS)

**Frontend (`frontend/.env`)**:
- `VITE_API_URL` (public backend URL if hosted on a separate origin)
- `VITE_WS_URL` (`wss://your-backend-domain.com` if hosted on a separate origin)
