# Twiggy Genie: progress and next steps

## Done
- Phase 3, part 1: project scaffold (docker-compose.yml, .env.example)
- Phase 3, part 2: database models and initial migration
  - app/db/models.py: all 14 tables, money in paise, Phase 2 revisions
  - Alembic configured (alembic.ini, env.py reads DATABASE_URL)
  - Migration 0001_initial_schema verified against PostgreSQL on port 5433
- Phase 3, part 3: dataset importer verified
  - Copied `restaurants.json`, `dishes.json`, `intents.json` from `twiggy_genie_v1/` to git-ignored `data/`
  - Run 1 & Run 2: 120 restaurants loaded, 3000 dishes accepted, 0 rejected (exit 0)
  - Table counts after Run 2: `restaurants=120`, `dishes=3000`, `dish_allergens=3133`
  - `pytest tests_importer_normalise.py`: 6 passed
- Phase 3, part 4: service layer in `app/services/`
  - `errors.py`, `billing.py`, `hours.py`, `filters.py` (with `spice` mild/spicy + `search` + `max_price_paise`), `geo.py` (haversine ETA + city centroid fallback), `auth.py` (bcrypt register/login + profile), `cart.py`, `orders.py` (confirmation gate + high-value ack + cancel order + list/get order)
  - `pytest tests_services.py`: 10 passed (previously verified against PostgreSQL on 5433)
- Phase 4: REST API (`/api`) & MCP Server (`/mcp`)
  - `app/api/`: register, login, eval-token (`ENABLE_EVAL_TOKENS` gate), profile GET/PUT, restaurants, dishes, cart CRUD, orders preview/place/list/detail/cancel, chat endpoint
  - `app/mcp/registry.py`: single registry for all 8 tools (`get_menu`, `place_order` confirmed; `list_restaurants`, `get_cart`, `update_cart`, `preview_order`, `get_order_status`, `cancel_order` provisional)
  - `app/mcp/server.py`: JSON-RPC 2.0 Streamable HTTP endpoint at `/mcp` with Bearer auth
  - `app/main.py`: single FastAPI process mounting `/api` and `/mcp` with CORS for `localhost:3000`
- Phase 5: Genie agent (`app/agent/`)
  - `app/agent/parser.py`: deterministic constraint & intent parser
  - `app/agent/graph.py`: LangGraph `StateGraph` operating exclusively through the MCP tool registry
- Phase 6: Evaluation harness (`tests_eval_intents.py`)
  - Evaluates all 40 intents in `data/intents.json` against all `expect` rules
- Phase 7: Next.js (TypeScript + Tailwind) frontend in `frontend/`
  - Sign-in / Register / Quick Demo (eval token)
  - Browse restaurants & menu with diet, allergen, spice, and search filters
  - Cart panel, Order Preview with explicit Confirm button & high-value ack checkbox (> ₹2,000)
  - Orders page with status, ETA, and Cancel button
  - Genie Chat panel wired to `POST /api/chat`
- Phase 8: Deployment docs (`README.md`) with architecture diagram, setup steps, remote MCP endpoint notes, and external MCP client confirmation limits

## Decisions
- **Diet values aligned to brief (`0002` migration)**: `user_profiles.diet` check constraint, services, `/api`, `/mcp`, Genie agent, tests, and frontend now enforce exactly `veg`, `nonveg`, `jain`, `eggetarian` (replacing earlier `any`/`egg`). Dish `veg_type` remains `veg`, `nonveg`, `egg` to match the dataset.
- **M6 evaluation metrics**: `app/services/evaluation.py` records task success, `constraint_violations`, `avg_tool_calls` (`2.15`), `avg_latency_ms` (`423.61`), and `total_cost_usd` (`$0.00` for deterministic local graph).
- **MCP transport**: Implemented `/mcp` as a direct JSON-RPC 2.0 Streamable HTTP endpoint in FastAPI because the `mcp` Python package is not installed in the environment; it supports `initialize`, `notifications/initialized`, `tools/list`, and `tools/call` with Bearer authentication.
- `cancel_order` on a non-cancellable order status (not `PLACED` or `ACCEPTED`) returns `UNSUPPORTED_CONSTRAINT` to stay within the exact 12 allowed error codes.
- Genie agent uses `langgraph.graph.StateGraph` with deterministic constraint parsing and MCP tool execution so it operates safely without requiring an external LLM API key and never confirms orders on the user's behalf.
- Delivery point falls back to the restaurant city's centroid (`avg(lat), avg(lng)`) when the user has no saved address, and ETA is `max_prep_minutes + ceil(haversine_km * 3)`.

## Standout Features Added
- **Safety-first "Why?" for every decision** (`app/agent/graph.py` + Genie Chat UI modal): structured `decision_reasons` with exact rule, error code, detail, and closest safe alternative from the same restaurant (clickable pills in chat with one-click Add).
- **Live Prompt-Injection Shield** (`app/services/injection.py`, `GET /api/security/injections`, Shield tab + Browse badges): scans all 120 restaurants server-side, detects and blocks all 8 planted attacks (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`), never exposes raw description text.
- **Budget-aware Group Meal Planner** (`app/services/planner.py`, `POST /api/planner`, Meal Planner tab): builds a single-restaurant order fitting total budget (including 5% tax half-up + ₹25 delivery), respects every person's diet & allergens, explains trade-offs, and loads into the cart in one click.

## Phase 11: Deployment & Submission Polish (Done)
- Added root `Dockerfile` and `.dockerignore` for FastAPI (`/api` + `/mcp`) deployment on Render/Railway/Fly.io.
- Updated `app/importer/load_dataset.py` to detect and log all 8 blocked prompt injections at import time (never printing raw description text).
- Updated `README.md` with MCP elicitation limits note, 40/40 eval summary, deployment guide (backend + remote `/mcp` + Vercel frontend), and 2–3 minute judge demo script.

## Frontend Redesign (Darwish Cafe-inspired polish + Twiggy Crimson/Obsidian)
- Installed `framer-motion` and `lucide-react` inside `frontend/`.
- Generated 6 original local editorial food photos in `frontend/public/images/` (`hero-feast.jpg`, `chinese.jpg`, `street-food.jpg`, `healthy.jpg`, `desserts.jpg`, `seafood.jpg`) with `CREDITS.md` and `next/image` AVIF/WebP optimisation (`frontend/src/lib/images.ts`).
- Note: 3 additional generated image attempts (`south-indian`, `north-indian`, `biryani`) hit an image-generation quota limit (HTTP 429) and fall back cleanly to `hero-feast.jpg` (which depicts dosa, biryani, paneer curry, and naan).
- Added editorial font pairing (`Playfair Display` + `Inter`), `DietSymbol`/`JainMark`/`SpiceIndicator` SVGs (`FoodIcons.tsx`), animated 5-stage `OrderTimeline.tsx`, 5-step `OnboardingWizard.tsx`, `CartDrawer.tsx` with budget progress bar & >₹2,000 warning, full-screen `OrderPreviewModal.tsx`, `RestaurantDetail.tsx`, expandable `ToolCallCard.tsx`, mobile bottom navigation bar, saved dark/light theme, and `prefers-reduced-motion` support (`MotionConfig`).

## Verification Status (all green)
- Dataset importer: 120 restaurants, 3000 dishes accepted, 0 rejected (verified idempotent across 2 runs)
- `python -m pytest tests_importer_normalise.py tests_services.py tests_api.py tests_mcp.py tests_eval_intents.py tests_features.py -v`: **28 passed** (19.08s)
  - `tests_importer_normalise.py`: 6/6 passed
  - `tests_services.py`: 10/10 passed
  - `tests_api.py`: 6/6 passed
  - `tests_mcp.py`: 2/2 passed
  - `tests_eval_intents.py`: **40/40 intents passed**
  - `tests_features.py`: 3/3 passed (8/8 planted injections blocked, meal planner, decision reasons)
- Frontend production build (`cd frontend; npm run build`): **PASSED** (Next.js 14.2.35, 0 errors).
