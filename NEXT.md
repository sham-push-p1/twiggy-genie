# Twiggy Genie: progress and next steps

## Done
- Phase 3, part 1: project scaffold (docker-compose.yml, .env.example)
- Phase 3, part 2: database models and initial migration
  - app/db/models.py: all 14 tables, money in paise, Phase 2 revisions
    (dishes.allergens_known, nullable carts.restaurant_id, order_confirmations.expires_at,
    orders.address_snapshot, orders.high_value_ack, orders (user_id, created_at desc) index)
  - Alembic configured (alembic.ini, env.py reads DATABASE_URL)
  - Migration 0001_initial_schema
  - Not yet run against Postgres (needs `docker compose up -d` then `alembic upgrade head`)

## Verify locally
    docker compose up -d
    pip install -r requirements.txt
    export DATABASE_URL=postgresql+psycopg://genie:genie@localhost:5432/genie
    alembic upgrade head

## Next (Phase 3, part 3): dataset importer
- Load restaurants.json and dishes.json
- Convert rupees to paise, normalise allergen aliases (peanuts -> peanut)
- Reject dishes with a missing allergen list (set allergens_known=false is NOT allowed;
  reject at import, per Phase 1 decision)
- Set dishes.allergens_known from the dataset

## Blocker
- Dataset files (restaurants.json, dishes.json, intents.json) are not in
  /mnt/user-data/uploads. Upload them before part 3 can be verified.

## Later
- Phase 3, part 4: service layer (confirmation gate, cart versioning, budget checks,
  high-value acknowledgement)
- Phase 4: MCP server with eight tools (six names still provisional)
- Phase 5: Genie agent (LangGraph)
- Phase 6: security tests (allergens, diets, budgets, injection)
- Phase 7: Next.js frontend and 25+ intent evaluation
