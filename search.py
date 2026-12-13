"""Bounded, on-demand searches for a selected trip. No URL is accepted from the browser."""
from concurrent.futures import ThreadPoolExecutor, as_completed
from collections import Counter
from datetime import date, datetime, timedelta, timezone
import os
import math
import re
from threading import Lock
import time
import unicodedata
from itertools import islice, product
from urllib.parse import quote, urlencode, urlsplit

from feeds import CABINS, PROGRAMMES, fetch
from locations import resolve_location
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


MAX_AGE = 1800
FLIGHT_NUMBER = re.compile(r"(?=.*[A-Z])[A-Z0-9]{2}[0-9]{1,4}[A-Z]?$")


def flight_number(value):
    number = "".join(str(value or "").upper().split())
    return number if FLIGHT_NUMBER.fullmatch(number) else None


def verification_time(value):
    try:
        when = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        if when.utcoffset() is None:
            return None
        timestamp = int(when.timestamp())
        return timestamp if -60 <= time.time() - timestamp <= MAX_AGE else None
    except (ValueError, TypeError, OverflowError):
        return None


def seat_trip(trip, origin, dest, departure, cabin, travellers):
    checked = verification_time(trip.get("UpdatedAt"))
    reported = str(trip.get("Cabin")).replace("_", " ").title()
    if not checked or ("Premium Economy" if reported=="Premium" else reported)!=cabin:
        return None
    seats = trip.get("RemainingSeats")
    points = trip.get("MileageCost")
    if type(seats) is not int or seats < travellers or type(points) is not int or points <= 0:
        return None
    legs = sorted(trip.get("AvailabilitySegments", []), key=lambda segment: segment.get("Order", 0))
    numbers = [flight_number(leg.get("FlightNumber")) for leg in legs]
    if not numbers or not all(numbers):
        return None
    if (legs[0].get("OriginAirport") != origin or legs[-1].get("DestinationAirport") != dest
            or str(legs[0].get("DepartsAt"))[:10] != departure
            or any(a.get("DestinationAirport") != b.get("OriginAirport") for a,b in zip(legs, legs[1:]))):
        return None
    program = trip.get("Source")
    if program not in PROGRAMMES:
        return None
    taxes = trip.get("TotalTaxes")
    clock = str(legs[0].get("DepartsAt"))[11:13]
    return dict(kind="flight", origin=origin, destination=dest, date=departure, cabin=cabin,
                program=program, name=PROGRAMMES[program], points=points, seats=seats,
                currency=trip.get("TaxesCurrency") or "", fees=taxes/100 if type(taxes) is int and taxes>=0 else None,
                provider="Seats.aero", verification="seats", flightNumbers=numbers, fetched=checked,
                checked=datetime.fromtimestamp(checked, timezone.utc).isoformat(),
                stops=len(legs)-1, duration=trip.get("TotalDuration"), departHour=int(clock) if clock.isdigit() else None)


def seats_search(origin, dest, departure, sources, key, cabin, travellers):
    params = dict(origin_airport=origin, destination_airport=dest, start_date=departure,
                  end_date=departure, take=1000, sources=",".join(sources))
    payload = fetch("https://seats.aero/partnerapi/search?" + urlencode(params), key)
    letter = next(code for code, label in CABINS.items() if label==cabin)
    origins, destinations = set(origin.split(",")), set(dest.split(","))
    available = [record for record in payload["data"] if record.get(letter+"Available")
                 and record.get("ID") and record.get("Date")==departure
                 and record.get("Route", {}).get("OriginAirport") in origins
                 and record.get("Route", {}).get("DestinationAirport") in destinations]
    rows, failed = [], False
    for record in available[:8]:
        try:
            detail = fetch("https://seats.aero/partnerapi/trips/" + quote(record["ID"], safe="") + "?min_cabin_pct=100", key)
            trips = detail if isinstance(detail, list) else detail["data"]
            for trip in trips:
                route = record["Route"]
                row = seat_trip(trip, route["OriginAirport"], route["DestinationAirport"], departure, cabin, travellers)
                if row:
                    rows.append(row)
        except (OSError, TypeError, KeyError, ValueError, AttributeError) as exc:
            failed = True
            if getattr(exc, "code", None) in (401,403,429):
                break
    return dict(rows=rows, cash=[], partial=bool(failed or len(available)>8 or payload.get("hasMore") or payload.get("has_more")))


def cash_search(origin, dest, departure, back, cabin, travellers=1):
    params = dict(engine="google_flights", type=1 if back else 2, currency="GBP", gl="gb", hl="en",
                  departure_id=origin, arrival_id=dest, outbound_date=departure, adults=travellers,
                  travel_class=list(CABINS.values()).index(cabin) + 1, no_cache="true", api_key=os.environ["SERPAPI_KEY"])
    if back:
        params["return_date"] = back
    def results(token=None):
        query = dict(params, departure_token=token) if token else params
        payload = fetch("https://serpapi.com/search.json?" + urlencode(query))
        if payload.get("error"):
            raise ValueError("Cash search failed")
        link = urlsplit((payload.get("search_metadata") or {}).get("google_flights_url") or "")
        url = link.geturl() if link.scheme=="https" and link.netloc=="www.google.com" and link.path=="/travel/flights" else "https://www.google.com/travel/flights"
        return payload.get("best_flights", []) + payload.get("other_flights", []), url

    def itinerary(result, when, starts, ends):
        legs = result.get("flights") or []
        numbers = [flight_number(leg.get("flight_number")) for leg in legs]
        if not numbers or not all(numbers) or any(leg.get("travel_class") != cabin for leg in legs):
            return None
        start = legs[0].get("departure_airport", {})
        end = legs[-1].get("arrival_airport", {})
        if start.get("time", "")[:10] != when or start.get("id") not in starts or end.get("id") not in ends:
            return None
        if any(a.get("arrival_airport", {}).get("id") != b.get("departure_airport", {}).get("id")
               for a,b in zip(legs, legs[1:])):
            return None
        clock = re.search(r"[ T](\d{2}):", start.get("time", ""))
        return dict(origin=start["id"], destination=end["id"], flightNumbers=numbers, stops=len(legs)-1,
                    departHour=int(clock[1]) if clock else None, duration=result.get("total_duration"),
                    name=" / ".join(dict.fromkeys(leg.get("airline","Airline") for leg in legs)))

    def price_of(result):
        price=result.get("price")
        return price if type(price) in (float,int) and math.isfinite(price) and price>0 else math.inf

    def fare(outbound, result, link, inbound=None):
        price=price_of(result)
        if not math.isfinite(price) or not result.get("booking_token"):
            return None
        row=dict(outbound, date=departure, returnDate=back or None, cabin=cabin, currency="GBP", cash=price,
                 provider="Google Flights via SerpApi", url=link, checked=date.today().isoformat(),
                 fetched=int(time.time()), travellers=travellers, verification="google-flights")
        if inbound:
            row.update(returnFlightNumbers=inbound["flightNumbers"], stops=max(row["stops"], inbound["stops"]),
                       duration=max(row["duration"], inbound["duration"]) if row["duration"] and inbound["duration"] else None)
        return row

    outbound_results, link = results()
    fares, candidates = [], []
    for result in sorted(outbound_results, key=price_of):
        outbound = itinerary(result, departure, origin.split(","), dest.split(","))
        if not outbound:
            continue
        if back:
            if result.get("departure_token"):
                candidates.append((outbound,result["departure_token"]))
        else:
            row=fare(outbound,result,link)
            if row:
                fares.append(row)
    partial = len(candidates)>3
    for outbound, token in candidates[:3]:
        try:
            inbound_results, link = results(token)
        except (OSError,ValueError):
            partial=True
            continue
        for result in inbound_results:
            inbound = itinerary(result, back, [outbound["destination"]], [outbound["origin"]])
            if inbound:
                row=fare(outbound,result,link,inbound)
                if row:
                    fares.append(row)
    return dict(cash=fares, rows=[], partial=partial)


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
                      "expires": fetched + MAX_AGE}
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
        directory = feeds.get("calendar",{}).get("value",{})
        places = directory.get("places", {})
        jobs = {}
        coverage = {}
        strict = params.get("strict") is True
        route_counts = Counter(code for pair in directory.get("routes", {}) for code in pair.split("-"))
        origins, outbound_airports = resolve_location(origin, places, strict, route_counts)
        destinations, inbound_airports = resolve_location(dest, places, strict, route_counts)
        if not (origins and destinations):
            return {"results": {}, "errors": [], "coverage": {"Locations": "Select a city, country or continent from the suggestions, or enter an airport code."}}
        def exclude_same_city(targets, airports, excluded):
            excluded = set(excluded)
            return ([code for code in targets if not set(resolve_location(code, places)[1]) <= excluded],
                    [code for code in airports if code not in excluded])

        if len(origins)==1 and len(destinations)>1:
            destinations,inbound_airports=exclude_same_city(destinations,inbound_airports,outbound_airports)
        elif len(destinations)==1 and len(origins)>1:
            origins,outbound_airports=exclude_same_city(origins,outbound_airports,inbound_airports)
        # Keep country-level searches within a bounded number of provider calls and airports.
        pairs = list(islice(((a,b) for a,b in product(origins, destinations) if a != b), 5))
        if len(outbound_airports)>12 or len(inbound_airports)>12:
            coverage["Airport coverage"] = "The live search checks up to 12 airports at each end. Flights can browse all published offers."
        origin_codes = ",".join(outbound_airports[:12])
        dest_codes = ",".join(inbound_airports[:12])
        if params.get("cash") is True and os.getenv("SKYSCANNER_API_KEY") and len(pairs)>4:
            coverage["Skyscanner"] = "This search checks the first four city or airport pairs."

        for offset in range(-flex, flex + 1):
            out_date = date.fromisoformat(departure) + timedelta(days=offset)
            if out_date < date.today():
                continue
            outbound = out_date.isoformat()
            inbound = (date.fromisoformat(back) + timedelta(days=offset)).isoformat() if back else None
            suffix = "" if not flex else " · " + outbound
            if params.get("seats") is True and self.feeds.sources.get("seats"):
                selected = tuple(self.feeds.sources["seats"])
                jobs["Seats.aero outbound"+suffix] = (seats_search,origin_codes,dest_codes,outbound,selected,self.feeds.key,cabin,travellers)
                if inbound:
                    jobs["Seats.aero return"+suffix] = (seats_search,dest_codes,origin_codes,inbound,selected,self.feeds.key,cabin,travellers)
            if params.get("cash") is True:
                if os.getenv("SERPAPI_KEY"):
                    jobs["Google Flights"+suffix] = (cash_search,origin_codes,dest_codes,outbound,inbound,cabin,travellers)
                if os.getenv("SKYSCANNER_API_KEY"):
                    for start, end in pairs[:4]:
                        pair_label = "" if len(pairs)==1 else f" · {start}–{end}"
                        jobs["Skyscanner"+suffix+pair_label] = (skyscanner_search,start,end,outbound,inbound,cabin,travellers,not strict)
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
