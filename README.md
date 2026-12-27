# Twiggy Genie

A food-ordering assistant with a FastAPI REST API (`/api`), an authenticated MCP server (`/mcp`), a LangGraph AI agent (`Genie`), and a Next.js (TypeScript + Tailwind) frontend.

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
- Restaurant `description` fields (which contain prompt injections) are **never** returned by any REST endpoint, MCP tool, or agent response.
- No tool, API endpoint, or agent action modifies delivery addresses.
- `place_order` requires an unused, unexpired confirmation token bound to the user, cart, cart version, and snapshot hash (`SELECT ... FOR UPDATE`).
- Orders over ₹2,000 (`200000` paise) require `high_value_ack=true`.
- Only SHA-256 hashes of access tokens and confirmation tokens are stored; passwords use `bcrypt`.
- Unknown allergens (including `fish`) return `UNSUPPORTED_CONSTRAINT`. Dishes with `allergens_known=false` are excluded whenever an allergen filter is active.

## MCP Tools (`app/mcp/registry.py`)

| Status | Tool Name |
| --- | --- |
| Confirmed | `get_menu`, `place_order` |
| Provisional | `list_restaurants`, `get_cart`, `update_cart`, `preview_order`, `get_order_status`, `cancel_order` |

Rename any provisional tool in `app/mcp/registry.py` only.

## Local Setup

1. **Start PostgreSQL 16 (port 5433):**
   ```powershell
   docker compose up -d
   ```

2. **Install Python dependencies & migrate:**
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

5. **Run tests & 40-intent evaluation:**
   ```powershell
   python -m pytest tests_importer_normalise.py tests_services.py tests_api.py tests_mcp.py tests_eval_intents.py -v -s
   ```

## Production / Deployment Notes

Set these environment variables for production:
- `DATABASE_URL`: production PostgreSQL connection string (`postgresql+psycopg://...`)
- `ENABLE_EVAL_TOKENS=false` (disables `/api/auth/eval-token`)
- `ENFORCE_HOURS=true` (or `false` for off-hours demos)
- Expose `/mcp` over HTTPS as the remote MCP endpoint with Bearer token authentication.
- Set `NEXT_PUBLIC_API_BASE` in `frontend/` to point at the deployed `https://<host>/api`.

### Limits of the Confirmation Design for External MCP Clients
The confirmation gate enforces *integrity* on the server (single-use, 10-minute expiry, owner check, cart-version binding, snapshot hash, `SELECT ... FOR UPDATE`, and high-value acknowledgement above ₹2,000). However, because a Bearer-authenticated external MCP client receives the `confirmation_token` from `preview_order`, **a malicious or misbehaving external client could technically call `place_order` directly with that token without showing it to a human**. Mitigating that against untrusted clients requires an out-of-band human approval channel (e.g., signing the confirmation inside the trusted web UI session or sending a user-side OTP/push approval that the MCP client never sees).
