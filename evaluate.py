"""Run the supplied benchmark against an explicitly selected seeded database."""
import json
import os
from collections import Counter

if __name__ == "__main__":
    if not os.environ.get("DATABASE_URL"):
        raise SystemExit("Set DATABASE_URL to the seeded test database.")
    from app.db.session import _session_factory
    from app.services.evaluation import run_all_intents_eval

    with _session_factory()() as db:
        report = run_all_intents_eval(db)
    rows = report.pop("results")
    report["outcomes"] = Counter(row["agent_status"] for row in rows)
    report["failures"] = [row for row in rows if not row["passed"]]
    print(json.dumps(report, indent=2))
    raise SystemExit(int(bool(report["failed"])))
