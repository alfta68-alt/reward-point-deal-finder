"""Local, timestamped award inventories. Network credentials never reach the UI."""
from __future__ import annotations

import csv
import json
import math
import os
import re
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime
from pathlib import Path
from threading import Lock
from urllib.parse import urlencode
from airlines import PUBLISHERS, SOURCES, airline_data

ROOT = Path(__file__).resolve().parent
CACHE = ROOT / ".cache"
PUBLIC = {
    **SOURCES,
    "calendar": "https://raw.githubusercontent.com/intUnderflow/rewardflights.lucy.sh-data/main/availability.json",
    "bonuses": "https://awardtravelfinder.com/api/v1/offers/transfer_bonuses",
    "rates": "https://api.frankfurter.dev/v1/latest?base=GBP",
}
PROGRAMMES = {
    "tap": "TAP Miles&Go",
    "eurobonus": "SAS EuroBonus", "virginatlantic": "Virgin Atlantic Flying Club",
    "aeromexico": "Aeromexico Rewards", "american": "American AAdvantage",
    "delta": "Delta SkyMiles", "etihad": "Etihad Guest", "united": "United MileagePlus",
    "emirates": "Emirates Skywards", "aeroplan": "Air Canada Aeroplan",
    "alaska": "Alaska Atmos Rewards", "velocity": "Virgin Australia Velocity",
    "qantas": "Qantas Frequent Flyer", "connectmiles": "Copa ConnectMiles",
    "azul": "Azul Fidelidade", "smiles": "GOL Smiles", "flyingblue": "Flying Blue",
    "jetblue": "JetBlue TrueBlue", "qatar": "Qatar Airways Privilege Club",
    "turkish": "Turkish Miles&Smiles", "singapore": "Singapore KrisFlyer",
    "ethiopian": "Ethiopian ShebaMiles", "saudia": "Saudia AlFursan",
    "finnair": "Finnair Plus", "lufthansa": "Miles & More", "frontier": "Frontier Miles",
    "spirit": "Free Spirit", "hilton": "Hilton Honors", "marriott": "Marriott Bonvoy",
    "hyatt": "World of Hyatt", "ihg": "IHG One Rewards", "choice": "Choice Privileges",
}
HOTELS = {"hilton", "marriott", "hyatt", "ihg", "choice"}
FLIGHTS = sorted(PROGRAMMES.keys() - HOTELS - {"tap"})
CABINS = {"Y": "Economy", "W": "Premium Economy", "J": "Business", "F": "First"}
PUBLIC_INTERVALS = {**dict.fromkeys(SOURCES, 600), "calendar": 300, "bonuses": 900, "rates": 43200}
INVENTORY_INTERVAL = 21600


def fetch(url, key=None):
    headers = {"User-Agent": "PointPilot/1.0 (personal award explorer)", "Accept": "application/json"}
    req = urllib.request.Request(url, headers=headers)
    if key:
        req.add_unredirected_header("Partner-Authorization", key)
    with urllib.request.urlopen(req, timeout=18) as response:
        raw = response.read(32_000_001)
        if len(raw) > 32_000_000:
            raise ValueError("Feed too large")
        return json.loads(raw)


def iso(value):
    value = str(value)[:10]
    return date.fromisoformat(value).isoformat()


def bonus_date(value):
    if not value:
        return None
    try:
        return iso(value)
    except ValueError:
        return datetime.strptime(value, "%B %d, %Y").date().isoformat()


def uk_bonuses(payload):
    if not payload.get("success"):
        raise ValueError("Invalid offers response")
    result = []
    for item in payload["data"]["bonuses"]:
        if item.get("country") not in ("GB", "UK"):
            continue
        source = item["from"].lower()
        if re.search("amex|american express", source):
            wallet = "amex"
        elif "avios" in source:
            wallet = "avios"
        else:
            continue
        end = bonus_date(item.get("end_date"))
        if end and 0 < float(item["bonus_percentage"]) <= 500:
            result.append(dict(wallet=wallet, to=item["to"], start=bonus_date(item.get("start_date")),
                               end=end, percent=float(item["bonus_percentage"]), url=item.get("info_url")))
    return result


def public_data(name):
    if name in SOURCES:
        return airline_data(name)
    raw = fetch(PUBLIC[name])
    if name == "bonuses":
        return uk_bonuses(raw)
    if name == "rates":
        if raw["base"] != "GBP" or not raw["rates"]["USD"] > 0:
            raise ValueError("Invalid currency base")
        return raw
    if raw["schema"] != 1 or not raw["routes"] or not raw["airlines"] or not raw["t"]:
        raise ValueError("Unknown calendar format")
    iso(raw["epoch"])
    for pair, route in raw["routes"].items():
        if not re.fullmatch("[A-Z]{3}-[A-Z]{3}", pair):
            raise ValueError("Invalid route")
        for key, mask in route["a"].items():
            if key not in raw["airlines"] or not re.fullmatch("[0-9a-fA-F]+", mask):
                raise ValueError("Invalid cabin data")
    return raw


def flight_rows(record):
    route = record["Route"]
    source = record.get("Source") or route["Source"]
    for letter, cabin in CABINS.items():
        if not record.get(letter + "Available"):
            continue
        # Summary fields are per cabin. Never mix a price with another cabin's tax.
        taxes = record.get(letter + "TotalTaxes")
        currency = record.get("TaxesCurrency") or "USD"
        yield dict(kind="flight", origin=route["OriginAirport"], destination=route["DestinationAirport"],
                   date=iso(record["Date"]), cabin=cabin, program=source,
                   name=PROGRAMMES.get(source, source), points=int(record.get(letter + "MileageCost") or 0) or None,
                   fees=taxes / 100 if taxes and taxes > 0 else None, currency=currency,
                   seats=record.get(letter + "RemainingSeats") or None,
                   operator=record.get(letter + "Airlines") or "", checked=record.get("UpdatedAt"),
                   provider="Seats.aero")


def room_rows(record):
    hotel = record["hotel"]
    for category in ("standard", "suite"):
        if not record.get(category + "_award_available"):
            continue
        cash = record.get(category + "_cash_cost") if record.get(category + "_cash_available") else None
        yield dict(kind="hotel", origin="", destination=hotel.get("city") or hotel.get("country") or "",
                   hotel=hotel["name"], date=iso(record["arrival_date"]), cabin=category.title(),
                   nights=record["num_nights"], program=record["source"],
                   name=PROGRAMMES.get(record["source"], record["source"]),
                   points=record[category + "_award_cost"], currency=record.get("cash_currency_code"),
                   cash=cash / 100 if cash else None, fees=None, checked=record.get("last_checked_at"),
                   url=(record.get("booking_link") or {}).get("url"), provider="Rooms.aero")


def premium_data(name, key, pages, sources):
    hotels = name == "rooms"
    endpoint = "https://rooms.aero/partnerapi/availability" if hotels else "https://seats.aero/partnerapi/availability"
    seen, rows, partial, failed = set(), [], [], []
    for source in sources:
        options = dict(source=source, take=500 if hotels else 1000, skip=0)
        if hotels:
            options.update(order_by="last_checked", nights=1)
        for page in range(pages):
            try:
                result = fetch(endpoint + "?" + urlencode(options), key)
                data = result["data"]
            except (OSError, KeyError, ValueError) as exc:
                if getattr(exc, "code", None) in (401, 403, 429) or not hasattr(exc, "code"):
                    raise
                failed.append(source)
                break
            for record in data:
                uid = (source, record["id" if hotels else "ID"])
                if uid not in seen:
                    seen.add(uid)
                    rows.extend(room_rows(record) if hotels else flight_rows(record))
            if not data or not (result.get("hasMore") or result.get("more_url") or result.get("has_more")):
                break
            if page == pages - 1:
                partial.append(source)
            options["skip"] += len(data)
            if not hotels and "cursor" in result:
                options.setdefault("cursor", result["cursor"])
    if len(failed) == len(sources):
        raise ValueError("No programmes responded")
    return {"rows": rows, "partial": partial, "failed": failed}


def money(value):
    if value in ("", None):
        return None
    amount = float(value)
    if not math.isfinite(amount) or amount < 0:
        raise ValueError("Use non-negative cash and fees")
    return amount


def read_csv(path):
    """User-authorised supplementary award data. Validate before publishing any row."""
    results = []
    with path.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        if not {"kind","destination","date","cabin","program","points","checked"} <= set(reader.fieldnames or []):
            raise ValueError("Missing award columns")
        for row in reader:
            kind = row["kind"].lower()
            checked = iso(row["checked"])
            origin, dest = row.get("origin", "").upper(), row["destination"]
            cabin, points = row["cabin"].title(), int(row["points"])
            if kind == "flight":
                dest = dest.upper()
                if not re.fullmatch("[A-Z]{6}", origin + dest) or len(origin) != 3 or cabin not in CABINS.values():
                    raise ValueError("Invalid route or cabin")
            elif kind != "hotel" or not row.get("hotel"):
                raise ValueError("Expected flight or hotel")
            if points <= 0 or not row["program"] or checked > date.today().isoformat():
                raise ValueError("Invalid award")
            outbound = iso(row["date"])
            inbound = iso(row["return_date"]) if kind == "flight" and row.get("return_date") else None
            if inbound and inbound <= outbound:
                raise ValueError("Return must follow departure")
            results.append(dict(kind=kind, origin=origin, destination=dest, date=outbound, returnDate=inbound,
                                cabin=cabin, program=row["program"], name=PROGRAMMES.get(row["program"], row["program"]),
                                points=points, cash=money(row.get("cash_gbp")), fees=money(row.get("fees_gbp")),
                                currency="GBP", operator=row.get("operator"), hotel=row.get("hotel"),
                                url=row.get("url"), checked=checked, provider="Local CSV"))
    return results


class Feeds:
    """Background refresh with per-feed last-good disk snapshots and bounded API calls."""
    def __init__(self, offline=False):
        self.offline = offline
        self.lock = Lock()
        self.pool = ThreadPoolExecutor(max_workers=6)
        self.pending, self.errors, self.attempts = set(), {}, {}
        self.data = {}
        self.key = os.getenv("SEATS_AERO_KEY")
        self.sources = {}
        if self.key:
            self.sources["seats"] = os.getenv("FLIGHT_PROGRAMS", ",".join(FLIGHTS)).split(",")
            self.sources["rooms"] = os.getenv("HOTEL_PROGRAMS", ",".join(sorted(HOTELS))).split(",")
            self.sources = {k: [s.strip() for s in v if s.strip()] for k, v in self.sources.items() if any(v)}
        CACHE.mkdir(exist_ok=True)
        for name in [*PUBLIC, *self.sources]:
            try:
                record = json.loads((CACHE / (name + ".json")).read_text(encoding="utf-8"))
                if name in SOURCES and not isinstance(record.get("value"), dict):
                    continue
                if record["sources"] == self.sources.get(name) and "value" in record and record.get("fetched"):
                    self.data[name] = record
            except (OSError, KeyError, ValueError):
                pass

    def load(self, name):
        try:
            sources = self.sources.get(name)
            if sources:
                pages = max(1, min(10, int(os.getenv("AWARD_PAGES", "1"))))
                result = premium_data(name, self.key, pages, sources)
            else:
                result = public_data(name)
            record = dict(fetched=int(time.time()), value=result, sources=sources)
            temp = CACHE / (name + ".tmp")
            temp.write_text(json.dumps(record, allow_nan=False), encoding="utf-8")
            temp.replace(CACHE / (name + ".json"))
            with self.lock:
                self.data[name] = record
                self.errors.pop(name, None)
        except Exception as exc:
            code = getattr(exc, "code", None)
            with self.lock:
                self.errors[name] = f"HTTP {code}" if code else "Could not read source"
        finally:
            with self.lock:
                self.pending.remove(name)

    def snapshot(self, force=False):
        now = time.time()
        with self.lock:
            for name in ["calendar", "rates", "bonuses", *SOURCES, *(["rooms"] if "rooms" in self.sources else [])]:
                cooldown = PUBLIC_INTERVALS.get(name, INVENTORY_INTERVAL)
                if force and name in PUBLIC_INTERVALS:
                    cooldown = min(cooldown, 300 if name in SOURCES else 60)
                if name in self.errors and name in PUBLIC_INTERVALS:
                    cooldown = 600 if self.errors[name] in ("HTTP 403", "HTTP 429") else min(cooldown, 120)
                last = self.data.get(name, {}).get("fetched", 0)
                if not self.offline and name not in self.pending and now - max(last, self.attempts.get(name, 0)) >= cooldown:
                    self.pending.add(name)
                    self.attempts[name] = now
                    self.pool.submit(self.load, name)
            output = dict(feeds=dict(self.data), pending=sorted(self.pending), offline=self.offline,
                          errors=dict(self.errors), premium=bool(self.key), programs=PROGRAMMES,
                          publishers={k: {"name": v[1], "url": SOURCES[k]} for k,v in PUBLISHERS.items()},
                          searchSeats=bool(self.sources.get("seats")) and not self.offline,
                          searchCash=[label for env,label in (("SERPAPI_KEY","Google Flights"),
                                      ("SKYSCANNER_API_KEY","Skyscanner")) if not self.offline and os.getenv(env)])
        local = ROOT / "awards.local.csv"
        cash = CACHE / "cash.json"
        if cash.exists():
            try:
                output["cash"] = {k: v for k, v in json.loads(cash.read_text()).items()
                                  if now - v["time"] < 86400 and v.get("price")}
            except (OSError, ValueError, TypeError, KeyError, AttributeError):
                output["errors"]["cash"] = "Unreadable cash cache"
        if local.exists():
            try:
                output["imports"] = read_csv(local)
            except (OSError, TypeError, ValueError, KeyError, AttributeError, csv.Error):
                output["errors"]["CSV"] = "Invalid awards.local.csv — check the guide"
        return output
