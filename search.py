"""Bounded, on-demand searches for a selected trip. No URL is accepted from the browser."""
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, timedelta
import os
import math
import re
from threading import Lock
import time
import unicodedata
from urllib.parse import urlencode, urlsplit

from airlines import PUBLISHERS, collect
from feeds import CABINS, fetch, flight_rows
from skyscanner import search as skyscanner_search


def slug(text):
    ascii_name = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub("[^a-z0-9]+", "-", ascii_name.lower()).strip("-")


def route_pages(links, origin, dest):
    """Only follow exact city-pair links found in the publisher's landing pages."""
    cities = lambda text: {slug(text), slug(text.split(",")[0])}
    origins, destinations = cities(origin), cities(dest)
    if "london" in origins:
        origins.add("london-uk")
    if "london" in destinations:
        destinations.add("london-uk")
    for url in links:
        path = urlsplit(url).path
        pair = path.rsplit("/", 1)[-1].removeprefix("flights-from-").partition("-to-")
        if pair[0] in origins and pair[2] in destinations:
            yield url


def seats_search(origin, dest, departure, sources, key):
    params = dict(origin_airport=origin, destination_airport=dest, start_date=departure,
                  end_date=departure, take=1000, sources=",".join(sources))
    payload = fetch("https://seats.aero/partnerapi/search?" + urlencode(params), key)
    rows = [row for record in payload["data"] for row in flight_rows(record)
            if row["date"] == departure and row["origin"] == origin and row["destination"] == dest]
    return dict(rows=rows, cash=[], partial=bool(payload.get("hasMore") or payload.get("has_more")))


def cash_search(origin, dest, departure, back, cabin, travellers=1):
    params = dict(engine="google_flights", type=1 if back else 2, currency="GBP", gl="gb", hl="en",
                  departure_id=origin, arrival_id=dest, outbound_date=departure, adults=travellers,
                  travel_class=list(CABINS.values()).index(cabin) + 1, api_key=os.environ["SERPAPI_KEY"])
    if back:
        params["return_date"] = back
    payload = fetch("https://serpapi.com/search.json?" + urlencode(params))
    if payload.get("error"):
        raise ValueError("Cash search failed")
    link = (payload.get("search_metadata") or {}).get("google_flights_url") or ""
    if not link.startswith("https://www.google.com/travel/flights"):
        link = "https://www.google.com/travel/flights"
    fares = []
    for result in payload.get("best_flights", []) + payload.get("other_flights", []):
        legs = result.get("flights") or []
        price = result.get("price")
        if not legs or type(price) not in (float, int) or not math.isfinite(price) or price <= 0:
            continue
        if any(leg.get("travel_class") != cabin for leg in legs):
            continue
        start = legs[0].get("departure_airport", {})
        end = legs[-1].get("arrival_airport", {})
        if start.get("time", "")[:10] != departure or not start.get("id") or not end.get("id"):
            continue
        clock = re.search(r"[ T](\d{2}):", start.get("time", ""))
        fares.append(dict(origin=start["id"], destination=end["id"], date=departure, returnDate=back or None,
                          cabin=cabin, currency="GBP", cash=price, provider="Google Flights via SerpApi",
                          name=" / ".join(dict.fromkeys(leg.get("airline","Airline") for leg in legs)),
                          url=link, checked=date.today().isoformat(), fetched=int(time.time()),
                          travellers=travellers, departHour=int(clock[1]) if clock else None,
                          stops=None if back else len(legs)-1,
                          duration=None if back else result.get("total_duration")))
    return dict(cash=fares, rows=[])


class Search:
    def __init__(self, feeds):
        self.feeds = feeds
        self.cache = {}
        self.inflight = {}
        self.lock = Lock()
        self.pool = ThreadPoolExecutor(max_workers=5)

    def fetch_job(self, job):
        record, failed = None, False
        try:
            value = job[0](*job[1:])
            failed = any(page["status"] in ("restricted", "unavailable") for page in value.get("pages", []))
            fetched = int(time.time())
            record = {"value": value, "fetched": fetched,
                      "expires": fetched + (300 if job[0] is collect else 1800)}
        except (OSError, TypeError, ValueError, KeyError, AttributeError, OverflowError):
            failed = True
        finally:
            with self.lock:
                if record and not failed and not record["value"].get("partial"):
                    self.cache[job] = record
                self.inflight.pop(job, None)
        return record, failed

    def run(self, params):
        if self.feeds.offline:
            return {"results": {}, "errors": []}
        origin, dest = params["origin"], params["destination"]
        departure, back, cabin = params["date"], params.get("back"), params["cabin"]
        travellers, flex = params.get("travellers", 1), params.get("flex", 0)
        if (not all(isinstance(v,str) and 0<len(v)<=80 for v in (origin,dest))
                or date.fromisoformat(departure)<date.today()
                or back and date.fromisoformat(back)<=date.fromisoformat(departure)
                or cabin not in CABINS.values()
                or type(travellers) is not int or not 1 <= travellers <= 8
                or type(flex) is not int or not 0 <= flex <= 2):
            raise ValueError("Invalid trip")
        snapshot = self.feeds.snapshot()
        feeds = snapshot["feeds"]
        places = feeds.get("calendar",{}).get("value",{}).get("places",{})
        def city(query):
            for code,p in places.items():
                if query.upper() == code or query.upper() in p.get("search",[]):
                    return p["name"]
            return query
        jobs = {}
        coverage = {}
        for name, (_, label, _) in PUBLISHERS.items():
            feed = feeds.get(name, {})
            value = feed.get("value", {})
            links = value.get("links", [])
            fresh = time.time() - feed.get("fetched", 0) <= 172800
            issues = any(p.get("status") in ("restricted", "unavailable") for p in value.get("pages", []))
            if fresh:
                coverage[label] = "Some public pages unavailable" if issues or name in snapshot.get("errors", {}) else "Published fares checked"
            else:
                coverage[label] = "Public feed refreshing" if name in snapshot.get("pending", []) else "Public feed unavailable"
            outbound = list(route_pages(links,city(origin),city(dest)))
            inbound = list(route_pages(links,city(dest),city(origin))) if back else []
            urls = tuple(dict.fromkeys(outbound + inbound))
            if urls:
                jobs[label] = (collect, name, urls)
        codes = all(re.fullmatch("[A-Z]{3}", s) for s in (origin,dest))
        nearby = params.get("strict") is False
        def airport_list(code):
            if nearby:
                for metro, place in places.items():
                    aliases = [a for a in place.get("search", []) if re.fullmatch("[A-Z]{3}", a)]
                    if code == metro or code in aliases:
                        return ",".join(dict.fromkeys([code, *aliases[:7]]))
            return code

        for offset in range(-flex, flex + 1):
            out_date = date.fromisoformat(departure) + timedelta(days=offset)
            if out_date < date.today():
                continue
            outbound = out_date.isoformat()
            inbound = (date.fromisoformat(back) + timedelta(days=offset)).isoformat() if back else None
            suffix = "" if not flex else " · " + outbound
            if params.get("seats") is True and codes and self.feeds.sources.get("seats"):
                selected = tuple(self.feeds.sources["seats"])
                jobs["Seats.aero outbound"+suffix] = (seats_search,origin,dest,outbound,selected,self.feeds.key)
                if inbound:
                    jobs["Seats.aero return"+suffix] = (seats_search,dest,origin,inbound,selected,self.feeds.key)
            if params.get("cash") is True and codes:
                if os.getenv("SERPAPI_KEY"):
                    jobs["Google Flights"+suffix] = (cash_search,airport_list(origin),airport_list(dest),outbound,inbound,cabin,travellers)
                if os.getenv("SKYSCANNER_API_KEY"):
                    jobs["Skyscanner"+suffix] = (skyscanner_search,origin,dest,outbound,inbound,cabin,travellers,nearby)
        results, errors = {}, []
        pending = {}
        with self.lock:
            now = time.time()
            self.cache = {job: record for job, record in self.cache.items() if now < record["expires"]}
            for label, job in jobs.items():
                if job in self.cache:
                    results[label] = self.cache[job]
                    continue
                if job not in self.inflight:
                    self.inflight[job] = self.pool.submit(self.fetch_job, job)
                pending.setdefault(self.inflight[job], []).append(label)
        for task in as_completed(pending):
            record, failed = task.result()
            for label in pending[task]:
                if record:
                    results[label] = record
                if failed:
                    errors.append(label)
        return {"results":results, "errors":sorted(errors), "coverage":coverage}
