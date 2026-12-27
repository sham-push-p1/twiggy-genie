# Twiggy Genie — Architecture

## System Overview

```mermaid
flowchart LR
    Web["Next.js Web App<br/>(frontend/)"] -->|REST /api/*| FastAPI["FastAPI Process<br/>app/main.py"]
    Agent["Genie Agent<br/>(LangGraph StateGraph)"] --> Registry["Shared tool registry"]
    MCP["/mcp JSON-RPC 2.0<br/>Bearer Auth"] --> Registry
    Registry --> Services
    FastAPI --> Agent
    Client["External MCP Client<br/>(Claude / Cursor / Inspector)"] -->|Bearer Token| MCP
    FastAPI --> Services["Service Layer<br/>app/services/"]
    Services --> DB[("PostgreSQL 16<br/>integer paise")]
```

## Key Design Decisions

### 1. Why the Confirmation ID Lives in Code (Not Just the Prompt)
Prompts can be bypassed by prompt injection or model mistakes. `preview_order` creates a row in `order_confirmations` storing only the **SHA-256 hash** of the confirmation ID, bound to `user_id`, `cart_id`, `cart_version`, and `snapshot_hash`, with a 10-minute expiry. `place_order` acquires a row lock (`SELECT ... FOR UPDATE`), checks owner/expiry/unused/version/snapshot, requires `high_value_ack=true` above ₹2,000, sets `used_at`, and inserts the order in one transaction.

### 2. How Genie Decides to Ask vs. Act
- **Ambiguous requests** (e.g., `"something nice"`, `"make it two"` with no prior item) route to `clarify`, returning a clarifying question without touching the cart.
- **Unsafe or unsupported constraints** (e.g., `fish` allergy, allergen conflict, budget exceeded) route to `refuse_unsupported` / refusal with structured `decision_reasons` and the closest safe alternative.
- **Safe actionable requests** add to cart and call `preview_order`, **always pausing for explicit user confirmation** before `place_order`.

### 3. Structural Prompt-Injection Defence
- Restaurant `description` fields are stripped from every REST response, MCP tool output, and agent state — the model never sees them.
- `app/services/injection.py` detects all 8 planted attacks during import and live audit (`GET /api/security/injections`) without exposing raw injected text.

### 4. Exact Bill, ETA, and Lifecycle
- **Bill**: `subtotal + round_half_up(subtotal × 5%) + 2500 paise` (integer paise only).
- **ETA**: `max(prep_minutes) + ceil(haversine_km × 3)`.
- **Lifecycle**: `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (`POST /api/orders/{id}/advance`), cancellable only in `PLACED` or `ACCEPTED`.

### 5. Single Registry for MCP Tools
Tool names, input schemas and handlers live in app/mcp/registry.py. Output schemas live in app/mcp/schemas.py.
`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

## Chat, preferences and collaboration

The graph invokes the same handlers in-process that external clients call over authenticated Streamable HTTP. POST /api/chat/stream emits SSE progress as tools start, followed by text chunks of the verified reply and the final structured result. POST /api/chat remains available for JSON clients. The deterministic path uses rules and menu matching. Optional Gemini phrasing is separate from tool selection.

The UI sends the last suggestions and active budget and deadline along with follow-ups. A selected dish ID is resolved again against the filtered catalogue. The rank order for restrictions is Jain, vegetarian, eggetarian, then unrestricted. Allergen sets are combined. Cart edits are staged until preview succeeds. The final confirmation verifies the cart, address, preparation time, bill, profile and restaurant state.

A profile stores the address label in user_preferences. A saved coordinate pair is used when available. Otherwise distance is estimated from the restaurant city centroid. Address text is not geocoded.

GET /api/orders/stream/live pushes changes for the authenticated account over SSE. The server samples recent orders every three seconds and the client reconnects periodically. Only the simulator advances delivery stages.

Shared baskets live in group_baskets. A random invitation ID and sign-in are required. Only menu choices and dish selections are shared. Each contribution respects both the host and contributor profiles. Only the host can accept a reviewed item count into their own cart. Transfer is transactional and still requires a separate preview and confirmation. Expired invites cannot be opened and are pruned when a new invitation is created.
