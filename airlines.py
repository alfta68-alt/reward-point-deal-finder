"""Collect publicly advertised airline prices, retaining the exact itinerary and source."""
import json
import math
from datetime import date, datetime
from html.parser import HTMLParser
from urllib.error import HTTPError
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen
from urllib.robotparser import RobotFileParser
import re

VIRGIN = "https://flights.virginatlantic.com/en-gb/"
TAP = "https://www.flytap.com/en_pt/miles-flights"
CASH_PAGES = [VIRGIN, VIRGIN + "upper-class-flight-deals", VIRGIN + "premium-flight-deals"]
AGENT = "PointPilot/1.0 (personal award explorer)"
AC = "https://www.aircanada.com/en-ca/"
# Only published landing pages and links on their own host are fetched.
PUBLISHERS = {
    "virgin": ("virginatlantic", "Virgin Atlantic", [
        VIRGIN + "points-flight-deals", *CASH_PAGES, VIRGIN + "flights-from-london",
        "https://flights.virginatlantic.com/en-us/points-flight-deals"]),
    "tap": ("tap", "TAP Air Portugal", [
        TAP, "https://www.flytap.com/en_us/miles-flights",
        "https://www.flytap.com/en_pt/", "https://www.flytap.com/en_gb/flights-from-london"]),
    "aircanada": ("aeroplan", "Air Canada", [
        AC + "flights-from-london-uk", AC + "flights-from-canada", AC + "flights-from-united-kingdom"]),
    "american": ("american", "American Airlines", ["https://www.aa.com/en-gb/flights-from-london"]),
    "aerlingus": ("EI", "Aer Lingus", ["https://www.aerlingus.com/en-gb/flights-from-london"]),
    "cathay": ("cathay", "Cathay Pacific", ["https://flights.cathaypacific.com/destinations/en_GB/flights-from-london"]),
    "airindia": ("airindia", "Air India", ["https://www.airindia.com/en-in/book-flights/flights-from-london"]),
    "ethiopian": ("ethiopian", "Ethiopian Airlines", ["https://www.ethiopianairlines.com/en-gb/"]),
    "airnz": ("airnz", "Air New Zealand", ["https://www.airnewzealand.co.uk/flights/en-gb/flights-from-london-to-auckland"]),
}
SOURCES = {name: pages[0] for name, (_, _, pages) in PUBLISHERS.items()}


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.skip = False

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.skip = True

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.skip = False

    def handle_data(self, data):
        if not self.skip and data.strip():
            self.parts.append(data.strip())


def page_text(raw):
    parser = Page()
    parser.feed(raw.decode("utf-8", "replace"))
    return " ".join(" ".join(parser.parts).split())


def download(url):
    request = Request(url, headers={"User-Agent": AGENT})
    with urlopen(request, timeout=12) as response:
        return response.read(5_000_000)


def policy(url):
    rules = RobotFileParser()
    try:
        rules.parse(download(urljoin(url, "/robots.txt")).decode("utf8", "replace").splitlines())
    except HTTPError as exc:
        if exc.code != 404:
            raise
        rules.allow_all = True
    return rules


ROUTE = r"\(([A-Z]{3})\) to (.{1,55}?) \(([A-Z]{3})\) "
V_DATE = r"(\d{1,2} [A-Za-z]{3}, \d{4})"
VIRGIN_FARE = re.compile(
    ROUTE + V_DATE + " - " + V_DATE +
    r" Starting from (?:([\d,]+) \+ )?£([\d,]+(?:\.\d+)?) \*? ?Seen: .{1,32}? Round trip / (Economy|Premium|Upper Class)"
)
TAP_FARE = re.compile(
    ROUTE + r"(\d{2}/\d{2}/\d{4}) - (\d{2}/\d{2}/\d{4}) From ([\d.]+) Miles\* \+ (\d+) EUR Viewed .{1,32}? Round trip \| (Economy|Business)"
)
CABINS = {"Upper Class": "Business", "Premium": "Premium Economy"}


def parse_fares(text, provider, url, today):
    virgin = provider == "virgin"
    pattern = VIRGIN_FARE if virgin else TAP_FARE
    for origin, city, dest, out, back, award, cost, cabin in pattern.findall(text):
        try:
            fmt = "%d %b, %Y" if virgin else "%d/%m/%Y"
            outbound, inbound = [datetime.strptime(d, fmt).date() for d in (out, back)]
            points = int(award.replace(",", "").replace(".", "")) if award else None
            total = float(cost.replace(",", ""))
        except ValueError:
            continue
        if outbound < today or inbound <= outbound or total <= 0:
            continue
        yield dict(kind="flight", program="virginatlantic" if virgin else "tap",
                   name="Virgin Atlantic" if virgin else "TAP Miles&Go",
                   provider="Virgin Atlantic" if virgin else "TAP Air Portugal",
                   origin=origin, destination=dest, city=city, date=outbound.isoformat(),
                   returnDate=inbound.isoformat(), cabin=CABINS.get(cabin, cabin),
                   currency="GBP" if virgin else "EUR", points=points, fees=total if points else None,
                   cash=None if points else total, url=url, checked=today.isoformat())


def match_fares(rows):
    """Only exact return-date pairs get a cash quote. Retain different dates as a separate benchmark."""
    awards, prices = {}, {}
    for row in rows:
        key = row["program"], row["origin"], row["destination"], row["cabin"], row["currency"]
        if row.get("eachWay"):
            continue
        if not row["points"]:
            prices.setdefault(key, []).append(row)
        else:
            awards[key, row["date"], row["returnDate"], row["points"], row["fees"]] = row
    result = []
    for (key, outbound, inbound, _, _), row in awards.items():
        benchmarks = [p for p in prices.get(key, []) if bool(p["returnDate"]) == bool(inbound)]
        same = [p for p in benchmarks if p["date"] == outbound and p["returnDate"] == inbound]
        if benchmarks:
            fare = min(same or benchmarks, key=lambda p: p["cash"])
            row = {**row, "cash" if same else "benchmark": fare["cash"], "cashDate": fare["date"],
                   "cashReturn": fare["returnDate"], "cashUrl": fare["url"]}
        result.append(row)
    if not result:
        raise ValueError("No upcoming award cards found")
    return result


class PublishedPage(HTMLParser):
    """Read public fare card data embedded in the page and its route links."""
    def __init__(self, url):
        super().__init__()
        self.url = url
        self.links = set()
        self.structured = False
        self.cards = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script":
            self.structured = attrs.get("id") == "__NEXT_DATA__"
        if tag == "a" and attrs.get("href"):
            link = urlsplit(urljoin(self.url, attrs["href"]))
            if (link.netloc == urlsplit(self.url).netloc and link.scheme == "https"
                    and re.fullmatch(r"/[a-zA-Z0-9_/-]*flights-from-[a-z0-9-]+-to-[a-z0-9-]+", link.path)):
                self.links.add("https://" + link.netloc + link.path)

    def handle_endtag(self, tag):
        if tag == "script":
            self.structured = False

    def handle_data(self, data):
        if self.structured:
            def visit(item):
                if item.get("__typename") == "Fare" and item.get("departureDate"):
                    self.cards.append(item)
                return item
            try:
                json.loads(data, object_hook=visit)
            except ValueError:
                self.cards.clear()


def normalise_card(card, name, url, today):
    program, provider, _ = PUBLISHERS[name]
    origin, destination = card["originAirportCode"], card["destinationAirportCode"]
    currency = card["currencyCode"]
    if not all(re.fullmatch("[A-Z]{3}", s) for s in (origin, destination, currency)):
        return None
    cabin = (card.get("farenetTravelClass") or card.get("formattedTravelClass") or
             card.get("travelClass") or "").replace("_", " ").title()
    cabin = CABINS.get(cabin, cabin)
    if cabin not in ("Economy", "Premium Economy", "Business", "First"):
        return None
    outbound = date.fromisoformat(card["departureDate"])
    trip = card["flightType"]
    inbound = date.fromisoformat(card["returnDate"]) if trip == "ROUND_TRIP" else None
    if trip not in ("ROUND_TRIP", "ONE_WAY") or outbound < today or (inbound and inbound <= outbound):
        return None
    each_way = (card.get("formattedFlightType") or "").lower().replace("-", " ") == "each way"
    redemption = card.get("redemption")
    if redemption:
        if each_way or redemption.get("unit") not in ("POINTS", "MILES"):
            return None
        points = int(redemption["amount"])
        tax = redemption.get("taxAmount")
        fees = None if tax is None else float(tax)
        if points <= 0 or fees is not None and (not math.isfinite(fees) or fees < 0):
            return None
        cash = None
    else:
        if "redemption" not in card:
            return None
        points = fees = None
        cash = float(card["totalPrice"])
        if cash <= 0 or not math.isfinite(cash):
            return None
    return dict(kind="flight", program=program, name=provider, provider=provider,
                origin=origin, destination=destination, city=card.get("destinationCity") or destination,
                originCity=card.get("originCity") or origin, date=outbound.isoformat(),
                returnDate=inbound.isoformat() if inbound else None, cabin=cabin, currency=currency,
                points=points, fees=fees, cash=cash, eachWay=each_way, url=url, checked=today.isoformat())


def read_page(raw, name, url, today):
    parser = PublishedPage(url)
    parser.feed(raw.decode("utf8", "replace"))
    rows = []
    for card in parser.cards:
        try:
            row = normalise_card(card, name, url, today)
        except (ValueError, KeyError, TypeError, AttributeError, OverflowError):
            continue
        if row:
            rows.append(row)
    if not rows and name in ("virgin","tap"):
        rows.extend(parse_fares(page_text(raw), name, url, today))
    return rows, parser.links


def collect(name, urls):
    today = date.today()
    rules = policy(SOURCES[name])
    pages, links, rows = [], set(), {}
    for url in urls:
        page = {"url": url, "status": "unavailable"}
        pages.append(page)
        if urlsplit(url).netloc != urlsplit(SOURCES[name]).netloc or not rules.can_fetch(AGENT, url):
            page["status"] = "restricted"
            continue
        try:
            results, discovered = read_page(download(url), name, url, today)
        except (OSError, ValueError) as exc:
            if getattr(exc, "code", None) in (403,429):
                page["status"] = "restricted"
                break
            continue
        links.update(discovered)
        page["status"] = "checked" if results else "no dated fares"
        for row in results:
            key = tuple(row[k] for k in ("origin","destination","date","returnDate","cabin","currency","points","fees","cash")) + (bool(row.get("eachWay")),)
            rows.setdefault(key, row)
    cash = [r for r in rows.values() if not r["points"]]
    awards = match_fares(rows.values()) if len(cash) < len(rows) else []
    return dict(rows=awards, cash=cash, pages=pages, links=sorted(links))


def airline_data(name):
    result = collect(name, PUBLISHERS[name][2])
    if not result["rows"] and not result["cash"]:
        raise ValueError("No dated fares")
    return result
