<p align="center"><img src="https://crewdeck-topaz.vercel.app/logo.png" width="120" alt="CrewDeck logo" /></p>

<p align="center"><a href="https://crewdeck-topaz.vercel.app"><img src="https://img.shields.io/badge/Live%20Demo-Vercel-000000?style=for-the-badge&logo=vercel" alt="Live demo" /></a> <img src="https://img.shields.io/badge/Next.js-15-000000?style=for-the-badge&logo=nextdotjs" alt="Next.js" /> <img src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" /> <img src="https://img.shields.io/badge/Python-FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI" /></p>

# CrewDeck — the assignment desk for AI crews

**Live demo:** https://crewdeck-topaz.vercel.app  
**Demo login:** `demo@crewdeck.app` / `demo1234` (prefilled on the login page; demo data only)

A multi-agent crew studio: assemble role-based agents, assign tasks with
blocked-by dependencies, write one brief, and watch the crew file a finished
deliverable in a live run console.

**Pattern credit:** CrewDeck's agents / tasks / crew model is inspired by
[CrewAI](https://github.com/crewAIInc/crewAI) (MIT, ~62k stars). All code,
copy, design and crew members in this repository are original — no CrewAI
source is copied. The Python service can optionally execute through CrewAI
itself when installed.

## What's inside

- **Agent roster** — 7 seeded specialists (market researcher in Karachi,
  fact-checker in Gothenburg, copywriter in Kochi, data analyst, strategy
  lead, editor, SEO scout) with role / goal / backstory / tools / model /
  temperature. Create, edit, duplicate, remove (with undo), full validation.
- **Task board** — owners, expected outputs, blocked-by dependencies,
  reorder controls; run order is a topological sort of the board.
- **Templates** — "Launch a product", "Research a competitor",
  "Write a grant proposal" instantiate full agent + task sets.
- **Run console** — sequential execution respecting dependencies, live step
  cards with tool calls (web search / calculator / file read — the calculator
  really computes from numbers in your brief), timing, token + cost
  estimates, pause / cancel, stamped final deliverable with `.md` download.
- **Brief-aware demo mode** — zero keys needed. Keywords extracted from your
  brief are woven through every agent's filing, each in their role's voice.
- **BYOK** — paste a Groq / Gemini / OpenAI / Anthropic key (free tiers for
  Groq + Gemini) and each step becomes a real model call from your browser.
  Key lives only in localStorage; failures fall back to labelled demo steps.
- **History** — statuses, durations, re-run, side-by-side compare of two
  runs, runs-per-week chart, success rate, token totals.
- **Studio chrome** — Cmd/Ctrl+K palette, toasts with undo, settings that
  persist, export / import crew as JSON.
- **API routes** — `/api/health`, `/api/agents`, `/api/runs`, `/api/stats`.
- **Python service** — `services/api/` FastAPI app with CrewAI-style
  agents/tasks/crew, LangChain tools (calculator / web search / file read),
  demo fallback when no key is present.
- **Database** — `db/schema.sql` PostgreSQL schema (agents, tasks,
  task_dependencies, runs, run_steps) for Neon / Supabase free tier.

## Design

"Mission control / newsroom assignment desk": off-white paper, ink navy,
signal orange-red, Archivo display type + IBM Plex Mono console, agent cards
as press badges with real portrait photos, live ticker, stamp-like status
marks. Landing: assignment-desk hero with an animating live-run preview,
roster wall, workflow strip, desk-tier pricing. Animation throughout with
`prefers-reduced-motion` respected; layout-safe fixed avatar sizes and
min-width:0 flex children, mobile-checked at 390px.

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
```

Demo login (prefilled): `demo@crewdeck.app` / `demo1234`

Python service (optional):

```bash
cd services/api
pip install -r requirements.txt
uvicorn main:app --reload --port 8000   # /health, /agents, POST /run
```

Everything runs free: demo mode needs no keys at all, and BYOK works with
free-tier Groq / Gemini keys.

## Redesign 2026-12-18 — Broadcast control room + real free APIs
- Identity: live broadcast control room (near-black blue-charcoal, acid chartreuse, monitor-wall agent feeds with tally lights + timecode, bottom-dock app navigation). Generated logo at public/logo.png (stacked monitors + play + tally dot), used in header, login, footer and favicon.
- Real free tools (no key, browser-direct): Web Search = Wikipedia API + DuckDuckGo instant answers with source links; Currency FX = open.er-api.com live USD-PKR/EUR/GBP; Calculator = real arithmetic on brief figures; File Read = counts prior filed steps.
- Writing engines, badged per step: Live free AI (Pollinations keyless, text.pollinations.ai, model=openai-fast, anonymous limit ~1 reply/45s, honest labelled demo fallback), Demo engine (offline templates), or BYOK (Groq/Gemini free tiers, OpenAI, Anthropic; key in localStorage only).
- Nothing invented: unreachable live services say so on the step instead of fabricating sources or rates.

## Architecture

- Next.js 15 (App Router) + TypeScript + React 19, hand-written CSS design system (no UI kit).
- Seeded demo state in the browser (`localStorage`) so the live demo runs with zero keys and zero cost; numbers on screen are computed from that data.
- Node.js API routes under the app's `api/` folder mirror the domain for health/stats/data checks.
- `db/schema.sql` (+ seed where present) is the PostgreSQL schema for a production deployment on a free tier such as Neon or Supabase.
- `services/api/` — optional Python FastAPI service (see below); the web demo does not depend on it.

## Getting started

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # production build
npm start          # serve the production build
npm run typecheck  # TypeScript check
```

No environment variables are required for the demo.

## Environment, keys and honest demo scope

- The live demo runs in seeded demo mode with **zero paid keys**. Where an AI/provider feature exists, the UI labels the actual engine used (live free API, your own key, or demo fallback) — demo output is never presented as a live model.
- Bring-your-own-key (BYOK) keys, where supported, are entered in Settings and stored only in your browser's `localStorage`; they are never committed to this repository.
- For a production database, copy `.env.example` to `.env.local` (where present) and set `DATABASE_URL` to a free Neon/Supabase PostgreSQL connection string after running `db/schema.sql`. Never commit a real `.env` file.

## License

MIT © 2026 Muhammad Ammar Amjad. See [LICENSE](LICENSE).

Pattern inspiration: CrewAI (MIT). Original code; no source copied.
