"""Bounded, on-demand searches for a selected trip. No URL is accepted from the browser."""
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date
import os
import re
from threading import Lock
import time
import unicodedata
from urllib.parse import urlencode, urlsplit

from airlines import PUBLISHERS, collect
from feeds import CABINS, fetch, flight_rows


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


def cash_search(origin, dest, departure, back, cabin):
    params = dict(engine="google_flights", type=1 if back else 2, currency="GBP", gl="gb", hl="en",
                  departure_id=origin, arrival_id=dest, outbound_date=departure, adults=1,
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
        if not legs or not isinstance(result.get("price"), (float,int)) or not result["price"] > 0:
            continue
        if any(leg.get("travel_class") != cabin for leg in legs):
            continue
        start = legs[0].get("departure_airport", {})
        end = legs[-1].get("arrival_airport", {})
        if start.get("time", "")[:10] != departure or not start.get("id") or not end.get("id"):
            continue
        fares.append(dict(origin=start["id"], destination=end["id"], date=departure, returnDate=back or None,
                          cabin=cabin, currency="GBP", cash=result["price"], provider="Google Flights via SerpApi",
                          name=" / ".join(dict.fromkeys(leg.get("airline","Airline") for leg in legs)),
                          url=link, checked=date.today().isoformat()))
    return dict(cash=fares, rows=[])


class Search:
    def __init__(self, feeds):
        self.feeds = feeds
        self.cache = {}
        self.lock = Lock()

    def run(self, params):
        if self.feeds.offline:
            return {"results": {}, "errors": []}
        origin, dest = params["origin"], params["destination"]
        departure, back, cabin = params["date"], params.get("back"), params["cabin"]
        if (not all(isinstance(v,str) and 0<len(v)<=80 for v in (origin,dest))
                or date.fromisoformat(departure)<date.today()
                or back and date.fromisoformat(back)<=date.fromisoformat(departure)
                or cabin not in CABINS.values()):
            raise ValueError("Invalid trip")
        feeds = self.feeds.snapshot()["feeds"]
        places = feeds.get("calendar",{}).get("value",{}).get("places",{})
        def city(query):
            for code,p in places.items():
                if query.upper() == code or query.upper() in p.get("search",[]):
                    return p["name"]
            return query
        jobs = {}
        for name, (_, label, _) in PUBLISHERS.items():
            links = feeds.get(name,{}).get("value",{}).get("links",[])
            outbound = list(route_pages(links,city(origin),city(dest)))
            inbound = list(route_pages(links,city(dest),city(origin))) if back else []
            urls = tuple(dict.fromkeys(outbound + inbound))
            if urls:
                jobs[label] = (collect, name, urls)
        codes = all(re.fullmatch("[A-Z]{3}", s) for s in (origin,dest))
        if params.get("seats") is True and codes and self.feeds.sources.get("seats"):
            selected = tuple(self.feeds.sources["seats"])
            jobs["Seats.aero outbound"] = (seats_search,origin,dest,departure,selected,self.feeds.key)
            if back:
                jobs["Seats.aero return"] = (seats_search,dest,origin,back,selected,self.feeds.key)
        if params.get("cash") is True and codes and os.getenv("SERPAPI_KEY"):
            jobs["Google Flights"] = (cash_search,origin,dest,departure,back,cabin)
        results, errors = {}, []
        if not self.lock.acquire(blocking=False):
            raise BlockingIOError("Already searching")
        try:
            now = time.time()
            self.cache = {k:v for k,v in self.cache.items() if now-v["fetched"]<1800}
            with ThreadPoolExecutor(max_workers=5) as pool:
                pending = {}
                for label, job in jobs.items():
                    if job in self.cache:
                        results[label] = self.cache[job]
                    else:
                        pending[pool.submit(*job)] = (label, job)
                for task in as_completed(pending):
                    label, job = pending[task]
                    try:
                        result = task.result()
                        if any(p["status"] in ("restricted","unavailable") for p in result.get("pages",[])):
                            errors.append(label)
                        results[label] = {"value":result,"fetched":int(time.time())}
                        if label not in errors:
                            self.cache[job] = results[label]
                    except (OSError, TypeError, ValueError, KeyError, AttributeError):
                        errors.append(label)
        finally:
            self.lock.release()
        return {"results":results, "errors":errors}
