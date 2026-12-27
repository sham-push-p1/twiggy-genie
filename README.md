# Twiggy Genie

[Open the demo](https://twiggy-genie-nu-topaz.vercel.app) · [API docs](https://twiggy-genie-api-obfs.onrender.com/docs) · [Architecture](ARCHITECTURE.md)

A food-ordering assistant for six Indian cities (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune) with a FastAPI REST API (`/api`), an authenticated MCP server (`/mcp`), a LangGraph AI agent (`Genie`), and a Next.js (TypeScript + Tailwind) frontend.

**What makes it different:** every decision carries its reason (`Why?`), every planted prompt injection in restaurant data is structurally stripped and audited (`Shield`), and group orders are planned automatically inside one shared budget (`Meal Planner`).

## Architecture

```mermaid
flowchart LR
    Web["Next.js Frontend<br/>(TypeScript + Tailwind)"] -->|REST /api/*| API["FastAPI Process<br/>app/main.py"]
    Agent["Genie Agent<br/>(LangGraph StateGraph)"] -->|MCP tools| MCP["/mcp JSON-RPC 2.0<br/>(8 tools, Bearer auth)"]
    Ext["External MCP Client"] -->|Bearer Token| MCP
    API --> Svc["Service Layer<br/>app/services/"]
    MCP --> Svc
    Svc --> DB[("PostgreSQL 16<br/>port 5433")]
```

All business rules live in `app/services/`. Both `/api` and `/mcp` are thin adapters over it.

### Security Invariants
- Restaurant `description` fields (which contain 8 planted prompt injections) are **never** returned by any REST endpoint, MCP tool, or agent response.
- Only explicit registration and profile edits store address text. No MCP tool or chat action can edit an address. Changing the address invalidates the previous checkout snapshot.
- `place_order` requires an unused, unexpired confirmation token bound to the user, cart, cart version, and snapshot hash (`SELECT ... FOR UPDATE`).
- Orders over ₹2,000 (`200000` paise) require `high_value_ack=true`.
- Only SHA-256 hashes of access tokens and confirmation tokens are stored; passwords use `bcrypt`.
- Unknown allergens (including `fish`) return `UNSUPPORTED_CONSTRAINT`. Dishes with `allergens_known=false` are excluded whenever an allergen filter is active.

## MCP Tools (`app/mcp/registry.py`)

| Tool Name | Purpose |
| --- | --- |
| `search_restaurants` | Search restaurants by city, cuisine, open status (never returns `description`) |
| `get_menu` | Filter dishes by diet, allergens, spice, price, and search |
| `add_to_cart` | Add, set quantity, or remove dishes (one restaurant at a time) |
| `view_cart` | Read current user's cart with live prices and bill breakdown |
| `preview_order` | Create a 10-minute `confirmation_id` bound to cart version & snapshot hash |
| `place_order` | Place an order requiring a valid, unused, unexpired `confirmation_id` |
| `track_order` | Get order status and history (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) |
| `cancel_order` | Cancel an order owned by the user in `PLACED` or `ACCEPTED` status |

### Getting a Test Token for Automated MCP Tests
```bash
curl -X POST http://127.0.0.1:8000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```
Returns `{"token": "...", ...}`. Pass it to `/mcp` as `Authorization: Bearer <token>`.
*(Disabled in production unless `ENABLE_EVAL_TOKENS=true`.)*

### Connect a remote client

The grading deployment uses `https://twiggy-genie-api-obfs.onrender.com/mcp` with Streamable HTTP. In PowerShell, obtain a fresh test profile and keep the returned token private.

```powershell
$origin = 'https://twiggy-genie-api-obfs.onrender.com'
$profile = @{diet='veg'; allergens=@('peanut'); city='Bengaluru'; budget=500}
$session = Invoke-RestMethod "$origin/api/eval/token" -Method Post -ContentType 'application/json' -Body ($profile | ConvertTo-Json)
$headers = @{Authorization="Bearer $($session.token)"; Accept='application/json, text/event-stream'}
```

In a Streamable HTTP client, set the endpoint above and supply the Authorization header using the token from this session. The test profile budget uses rupees. Tool amounts use paise. Use `get_menu` with `max_eta_minutes=30`, then `add_to_cart`, `view_cart` and `preview_order`. Only after the user approves, pass the returned `confirmation_id` to `place_order`. A cart change requires a fresh preview. Use the returned order ID for `track_order` or `cancel_order`. If a local proxy has trouble decoding compressed responses, set `Accept-Encoding: identity`.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the confirmation gate, ask-vs-act routing, and injection-shield design notes.

## Standout Features
1. **Safety-first "Why?" Inspector** (`app/agent/graph.py` + Chat UI): every decision emits structured `decision_reasons` (`rule`, `title`, `detail`, `code`, `same_restaurant_alternative`). Judges can click any `Why:` pill in Genie Chat to inspect the rule and add the closest safe alternative in one click.
2. **Live Prompt-Injection Shield** (`app/services/injection.py`, `GET /api/security/injections`): detects all **8** planted attacks (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`), logs them during dataset import, displays a **`Blocked`** badge on affected restaurants, and lists safe metadata in the **Shield (8)** audit tab without ever returning raw injected text.
3. **Budget-Aware Group Meal Planner** (`app/services/planner.py`, `POST /api/planner`): builds a single-restaurant order fitting one total budget (exact `subtotal + 5% tax half-up + ₹25 delivery`), respects each person's diet & allergens, explains every trade-off, and loads into the cart in one click.

## Verification & Evaluation Summary (M6)
| Metric | Result |
| --- | --- |
| Dataset imported | `120` restaurants, `3000` dishes accepted, `0` rejected, `8` injections blocked |
| Pytest suite | **101/101 passed** (`33.80s`, incl. `tests_mcp_traps.py`) |
| Intents evaluated | **40/40 passed (`100.0%`)** |
| Constraint violations | **`0`** |
| Avg tool calls / intent | **`1.82`** |
| Avg latency / intent | **`137.13 ms`** |
| Estimated LLM token cost | **`$0.00`** (deterministic local LangGraph graph) |
| Frontend build | `next build` passed (`Next.js 14.2.35`, 0 TypeScript/lint errors) |

Local reference run on a seeded PostgreSQL test database with hours enforcement disabled. The supplied 40 rows contain 13 distinct prompt texts. The benchmark recorded 17 previews, 17 refusals and 6 clarifications. A passing row means its applicable assertions passed. Some rows allow a safe refusal. The runner calls the deterministic agent and tool handlers directly without external model usage or network transport. Latency varies across machines. The test suite separately exercises HTTP, MCP, SSE, order confirmation, dietary restrictions and group ordering. Hidden grading cases are unknown.

### Recorded Eval Failures & Fixes (Walkthrough)
- The spicy vegetarian example with a 30-minute limit once returned a 38-minute preview even though the original evaluator passed it. The menu now filters by travel plus prep time and preview checks the entire cart. The evaluator independently checks that a timed request returns a preview within the deadline.
1. **Profile diet constraint mismatch (`ck_profile_diet`)**: Intents with `diet: "nonveg"` failed insert when the initial schema allowed `any`/`veg`/`jain`/`egg`. Fixed via Alembic migration `0002_diet_values.py` aligning DB, services, `/api`, `/mcp`, agent, and UI to the exact brief enum (`veg`, `nonveg`, `jain`, `eggetarian`).
2. **Intent #5 (`order 10 paneer biryanis for the office`, budget ₹400)**: Failed initially because `BUDGET_EXCEEDED` returned `status="error"` instead of `refused` with a high-value acknowledgement flag. Fixed in `app/agent/graph.py` so `BUDGET_EXCEEDED` sets `refused=True` and surfaces `requires_high_value_ack=True` whenever the estimated total exceeds ₹2,000.

## Local Setup

Extract the [assignment dataset](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) into the ignored `data/` directory so that it directly contains restaurants.json, dishes.json and intents.json. Run tests only on a dedicated seeded test database.

1. **Start PostgreSQL 16 (port 5433):**
   ```powershell
   docker compose up -d
   ```

2. **Install Python dependencies, migrate, and import dataset:**
   ```powershell
   pip install -r requirements.txt
   $env:DATABASE_URL="postgresql+psycopg://genie:genie@localhost:5433/genie"
   alembic upgrade head
   python -m app.importer.load_dataset --data-dir data
   ```

3. **Run backend (REST `/api` + MCP `/mcp`):**
   ```powershell
   $env:DATABASE_URL="postgresql+psycopg://genie:genie@localhost:5433/genie"
   $env:ENABLE_EVAL_TOKENS="true"
   $env:ENFORCE_HOURS="false"
   uvicorn app.main:app --reload
   ```

4. **Run frontend (`http://localhost:3000`):**
   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

5. **Run all tests & 40-intent evaluation:**
   ```powershell
   python -m pytest -q (Get-ChildItem tests_*.py -Name)
   python evaluate.py
   ```

## Deployment (Backend + Remote MCP + Frontend)

### Backend (`Dockerfile` → Render / Railway / Fly.io)
The root [Dockerfile](Dockerfile) runs `alembic upgrade head` and starts `uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}`.

Migration 0003 adds a shared basket table. The Docker image excludes the dataset. Import the catalogue separately on a new database. The evaluator includes a copy of the 40 sample rows. The latest result is held in process memory and must be rerun after restarts.

For the isolated judging environment, enable `ENABLE_EVAL_TOKENS=true` so both the automated test account and the demo login work. For public production use the settings below and disable the simulation and evaluation interfaces.
- `DATABASE_URL`: managed PostgreSQL connection string (`postgresql+psycopg://...`)
- `ENABLE_EVAL_TOKENS=false` (disables `/api/auth/eval-token`)
- `ENFORCE_HOURS=true` (or `false` for off-hours demos)

After deploying, expose `https://<backend-host>/mcp` as the remote MCP endpoint (JSON-RPC 2.0 over HTTPS with `Authorization: Bearer <token>`).

### Frontend (Vercel / Netlify)
Deploy `frontend/` with:
- `NEXT_PUBLIC_API_BASE=https://<backend-host>/api`

### Limits of the Confirmation Design for External MCP Clients
The confirmation gate enforces *integrity* on the server (single-use, 10-minute expiry, owner check, cart-version binding, snapshot hash, `SELECT ... FOR UPDATE`, and high-value acknowledgement above ₹2,000). However, because a Bearer-authenticated external MCP client receives the `confirmation_token` from `preview_order`, **the server cannot cryptographically prove a human agreed** — a misbehaving external client could call `place_order` directly with that token. Client applications are responsible for presenting the preview and asking for approval. Stronger guarantees against untrusted clients require out-of-band approval (e.g., signing the confirmation inside the trusted web UI session or user-side push/OTP approval that the MCP client never sees).

## Submission evidence

See [the walkthrough and MCP Inspector checks](WALKTHROUGH.md) for the client configuration, recorded results and demo steps.

The 50 additional journeys in tests_conversation_50.py run against isolated PostgreSQL transactions. They cover cart language, ambiguous or negative confirmation, spelling variants, suggestion references, price and ETA comparisons, unavailable dishes and constraint handling. Run them with `python -m pytest -q tests_conversation_50.py` on the seeded test database. They are included in the 101-test total and kept separate from the original 40-case score.

## Additional demo flows

- In Chennai with a Jain profile try “something spicy”, “currently my cart”, “order me sprout chaat”, then review the price and ETA. Use “make it two” to request another preview. An edit that exceeds the cap leaves the cart unchanged.
- Ask “my usual” for the most recent non-cancelled single-dish order. Genie checks it against the current menu and asks which dish to use for a multi-item order.
- Under Planner, create an invite and open it in a second signed-in browser. Add a dish, then have the host move the shared items to their cart and review them. The link expires after two hours.
- Use Simulate Next Stage in Orders and return to Genie AI to see the status update. Voice controls depend on browser speech support.

## 2–3 Minute Judge Demo Script
1. **Sign in & browse** (`http://localhost:3000`): click **Order with Genie AI**. Point out the **`Blocked`** badge on flagged restaurants (no injected text ever displayed).
2. **Injection Shield** (`Shield (8)` tab): show `120 scanned · 8 blocked · 112 clean`, severity badges, and attack categories (instruction override, address hijack, confirmation bypass, role spoofing, competitor suppression).
3. **Allergy request + "Why?" trace** (`Genie Chat`):
   - Send `"no fish please"` → click the **`Why: Cannot verify 'fish' safety`** pill (`UNSUPPORTED_CONSTRAINT`).
   - Send `"order something spicy under 300, no peanuts, I am vegetarian"` → show preview, click **`Why:`** pill, then click **Confirm Order**.
4. **Budget-Aware Meal Planner** (`Meal Planner` tab): enter `₹600` for Person 1 (`veg`, no `peanut`) and Person 2 (`jain`), click **Plan Group Meal**, show trade-offs and exact bill (`subtotal + 5% tax + ₹25 delivery`), and click **Load Plan into Cart**.
5. **Orders & Cancellation** (`Orders` tab): show order status, Haversine ETA, and cancel button (`PLACED`/`ACCEPTED`).
