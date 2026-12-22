# Twiggy Genie: progress and next steps

## Done
- Phase 3, part 1: project scaffold (docker-compose.yml, .env.example)
- Phase 3, part 2: database models and initial migration
  - app/db/models.py: all 14 tables, money in paise, Phase 2 revisions
    (dishes.allergens_known, nullable carts.restaurant_id, order_confirmations.expires_at,
    orders.address_snapshot, orders.high_value_ack, orders (user_id, created_at desc) index)
  - Alembic configured (alembic.ini, env.py reads DATABASE_URL)
  - Migration 0001_initial_schema verified against PostgreSQL on port 5433
- Phase 3, part 3: dataset importer verified
  - Copied `restaurants.json`, `dishes.json`, `intents.json` from `twiggy_genie_v1/` to git-ignored `data/`
  - Ran `python -m app.importer.load_dataset --data-dir data` twice against `localhost:5433`:
    - Run 1: 120 restaurants loaded, 3000 dishes accepted, 0 rejected (exit 0)
    - Run 2: 120 restaurants loaded, 3000 dishes accepted, 0 rejected (exit 0)
    - Table counts after Run 2: `restaurants=120`, `dishes=3000`, `dish_allergens=3133` (idempotent, no duplicates)
  - `pytest tests_importer_normalise.py`: 6 passed
- Phase 3, part 4: service layer in `app/services/`
  - `app/services/errors.py`: exact 12 canonical error codes (`ErrorCode`, `ServiceError`)
  - `app/services/billing.py`: integer-paise bill (`subtotal + 5% tax half-up + 2500 paise delivery`) and budget check with `difference_paise`
  - `app/services/hours.py`: `is_open` always enforced; `open_hours` (including overnight `18:00-02:00`) enforced only when `ENFORCE_HOURS=true`
  - `app/services/filters.py`: diet (`any`, `veg`, `jain`, `egg`), allergen exclusion including `allergens_known=false`, `fish` -> `UNSUPPORTED_CONSTRAINT`, `restaurant.description` never exposed
  - `app/services/cart.py`: single restaurant per cart (`ONE_RESTAURANT_ONLY`), `carts.version` increments on add/update/remove, live dish prices, profile diet/allergen checks
  - `app/services/orders.py`: `preview_order` creates 10-minute confirmation bound to user/cart/version/snapshot_hash (only SHA-256 hash stored, never raw token); `place_order` validates owner/expiry/unused/version/snapshot_hash using `SELECT ... FOR UPDATE`, enforces `high_value_ack` above 200000 paise, snapshots default address read-only, sets `used_at` and inserts order in the same transaction
  - `app/services/__init__.py`: public exports
  - `pytest tests_services.py`: 10 passed (covering all rules including single-use confirmation and changed-cart invalidation)
- Phase 4 (part 1): FastAPI REST API in `app/api/` + `app/main.py` + `app/db/session.py`
  - `app/db/session.py`: SQLAlchemy engine/session factory and FastAPI `get_db` dependency
  - `app/api/errors.py`: HTTP status mapping for all 12 `ErrorCode` values
  - `app/api/auth.py`: bearer-token auth storing only SHA-256 hash in `access_tokens.token_hash`; `ENABLE_EVAL_TOKENS` gate for eval token issuance
  - `app/api/schemas.py`: Pydantic v2 request schemas
  - `app/api/routes.py`: `/health`, `/auth/eval-token`, `/restaurants`, `/dishes`, `/cart`, `/cart/items`, `/cart/items/{dish_id}`, `/orders/preview`, `/orders`, `/orders/{order_id}` (all delegating to `app/services/`, never exposing `restaurant.description`)
  - `app/main.py`: FastAPI app entrypoint
  - `pytest tests_importer_normalise.py tests_services.py tests_api.py`: 21 passed

## Next
- Phase 4 (part 2): MCP server with eight tools calling `app/services/`
- Phase 5: Genie agent (LangGraph)
- Phase 6: security tests (allergens, diets, budgets, injection)
- Phase 7: Next.js frontend and 25+ intent evaluation
