"""Optional, explicitly budgeted cash searches for public award returns."""
import argparse
import json
import os
import time
from datetime import date
from urllib.parse import urlencode

from airlines import SOURCES
from feeds import CACHE, CABINS, Feeds, fetch


def signature(row):
    return "|".join(row[field] for field in ("program", "origin", "destination", "date", "returnDate", "cabin"))


def quote(row, key):
    carrier = {"virginatlantic": "VS", "tap": "TP", "aeroplan": "AC"}[row["program"]]
    params = dict(engine="google_flights", type=1, currency="GBP", gl="gb", hl="en",
                  departure_id=row["origin"], arrival_id=row["destination"], outbound_date=row["date"],
                  return_date=row["returnDate"], travel_class=list(CABINS.values()).index(row["cabin"]) + 1,
                  include_airlines=carrier, adults=1, api_key=key)
    response = fetch("https://serpapi.com/search.json?" + urlencode(params))
    if response.get("error"):
        raise ValueError("Provider rejected query")
    results = response.get("best_flights", []) + response.get("other_flights", [])
    prices = [r["price"] for r in results if isinstance(r.get("price"), (float, int)) and r["price"] > 0]
    return min(prices, default=None)


def main():
    args = argparse.ArgumentParser(description="Check matching return fares using SerpApi credits")
    args.add_argument("--limit", required=True, type=int, help="maximum number of searches this run (1–100)")
    budget = args.parse_args().limit
    key = os.getenv("SERPAPI_KEY")
    if not key or not 1 <= budget <= 100:
        args.error("Set SERPAPI_KEY and supply --limit between 1 and 100")
    feeds = Feeds(offline=True).snapshot()["feeds"]
    rows = [row for name in SOURCES if name in feeds and time.time() - feeds[name]["fetched"] < 172800
            for row in feeds[name]["value"]["rows"] if row["date"] > date.today().isoformat()
            and row.get("returnDate") and not row.get("cash") and row["program"] in ("virginatlantic","tap","aeroplan")]
    rows.sort(key=lambda r: (r.get("benchmark", 0) - (r["fees"] or 0)) / r["points"], reverse=True)
    path = CACHE / "cash.json"
    prices = json.loads(path.read_text()) if path.exists() else {}
    calls = found = 0
    for row in rows:
        code = signature(row)
        if time.time() - prices.get(code, {}).get("time", 0) < 86400:
            continue
        calls += 1
        try:
            price = quote(row, key)
        except (OSError, ValueError):
            print("Cash search failed. Check your connection, SerpApi key and quota.")
            break
        prices[code] = {"price": price, "time": int(time.time())}
        temp = path.with_suffix(".tmp")
        temp.write_text(json.dumps(prices))
        temp.replace(path)
        found += int(bool(price))
        if calls >= budget:
            break
    print(f"{calls} searches attempted, {found} new fares. Refresh PointPilot to compare.")


if __name__ == "__main__":
    main()
