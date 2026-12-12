"""Read the same dated return offers and cash fare cards shown on airline deal pages."""
from datetime import date, datetime
from html.parser import HTMLParser
from urllib.request import Request, urlopen
import re

VIRGIN = "https://flights.virginatlantic.com/en-gb/"
TAP = "https://www.flytap.com/en_pt/miles-flights"
SOURCES = {"virgin": VIRGIN + "points-flight-deals", "tap": TAP}
CASH_PAGES = [VIRGIN, VIRGIN + "upper-class-flight-deals", VIRGIN + "premium-flight-deals"]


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
    parser.feed(raw.decode("utf-8"))
    return " ".join(" ".join(parser.parts).split())


def download(url):
    request = Request(url, headers={"User-Agent": "PointPilot/1.0 (personal award explorer)"})
    with urlopen(request, timeout=12) as response:
        return page_text(response.read(4_000_000))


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
        key = row["program"], row["origin"], row["destination"], row["cabin"]
        if not row["points"]:
            prices.setdefault(key, []).append(row)
        else:
            awards[key, row["date"], row["returnDate"], row["points"], row["fees"]] = row
    result = []
    for (key, outbound, inbound, _, _), row in awards.items():
        benchmarks = prices.get(key, [])
        same = [p for p in benchmarks if p["date"] == outbound and p["returnDate"] == inbound]
        if benchmarks:
            fare = min(same or benchmarks, key=lambda p: p["cash"])
            row = {**row, "cash" if same else "benchmark": fare["cash"], "cashDate": fare["date"],
                   "cashReturn": fare["returnDate"], "cashUrl": fare["url"]}
        result.append(row)
    if not result:
        raise ValueError("No upcoming award cards found")
    return result


def airline_data(name):
    today = date.today()
    url = SOURCES[name]
    rows = list(parse_fares(download(url), name, url, today))
    if name == "virgin":
        for page in CASH_PAGES:
            try:
                rows.extend(parse_fares(download(page), name, page, today))
            except (OSError, ValueError):
                # A missing cash benchmark must not hide an award.
                continue
    return match_fares(rows)
