"""Read complete, single-seller cash quotes from the Skyscanner partner API."""
from datetime import date
from decimal import Decimal, InvalidOperation
import json
import os
import re
import time
from urllib.parse import quote, urlsplit
from urllib.request import Request, urlopen

API = "https://partners.api.skyscanner.net/apiservices/v3/flights/live/search/"
UNITS = {"PRICE_UNIT_WHOLE": 1, "PRICE_UNIT_CENTI": 100,
         "PRICE_UNIT_MILLI": 1000, "PRICE_UNIT_MICRO": 1000000}


def request(path, body=None):
    req = Request(API + path, method="POST", data=json.dumps(body or {}).encode(),
                  headers={"Content-Type": "application/json"})
    req.add_unredirected_header("x-api-key", os.environ["SKYSCANNER_API_KEY"])
    with urlopen(req, timeout=10) as response:
        body = response.read(8_000_001)
    if len(body) > 8_000_000:
        raise ValueError("Provider response too large")
    return json.loads(body)


def money(value):
    try:
        amount = Decimal(value["amount"]) / UNITS[value["unit"]]
        return float(amount) if amount.is_finite() and 0 <= amount < 100_000_000 else None
    except (KeyError, TypeError, InvalidOperation):
        return None


def assessment(data):
    return data.get("assessment", "").removeprefix("ASSESSMENT_")


def parse_fares(results, departure, back, cabin, travellers, origin, dest):
    places, flights = results.get("places", {}), results.get("legs", {})
    carriers, agents = results.get("carriers", {}), results.get("agents", {})
    segments = results.get("segments", {})

    def airport(leg, side):
        return places.get(leg.get(side + "PlaceId"), {}).get("iata")

    def flight_date(leg):
        fields = leg.get("departureDateTime") or {}
        try:
            return date(fields["year"], fields["month"], fields["day"]).isoformat()
        except (KeyError, TypeError, ValueError):
            return None

    for itinerary in results.get("itineraries", {}).values():
        legs = [flights.get(leg) for leg in itinerary.get("legIds", [])]
        if len(legs) != (2 if back else 1) or not all(legs):
            continue
        if flight_date(legs[0]) != departure or (back and flight_date(legs[1]) != back):
            continue
        start, end = airport(legs[0], "origin"), airport(legs[0], "destination")
        if not start or not end or (back and (airport(legs[1], "origin"), airport(legs[1], "destination"))!=(end,start)):
            continue
        numbers=[]
        for leg in legs:
            direction=[]
            for segment_id in leg.get("segmentIds", []):
                segment=segments.get(segment_id, {})
                carrier=carriers.get(segment.get("marketingCarrierId"), {}).get("iata") or ""
                flight=str(segment.get("marketingFlightNumber") or "").strip().upper()
                if re.fullmatch(r"[A-Z0-9]{2}[0-9]{1,4}[A-Z]?", flight) and not flight.isdigit():
                    direction.append(flight)
                elif re.fullmatch(r"[A-Z0-9]{2}", carrier) and re.fullmatch(r"[0-9]{1,4}[A-Z]?", flight):
                    direction.append(carrier+flight)
            if not direction or len(direction)!=len(leg.get("segmentIds", [])):
                break
            numbers.append(direction)
        if len(numbers)!=len(legs):
            continue
        durations = [leg.get("durationInMinutes") for leg in legs]
        stops = [leg.get("stopCount") for leg in legs]
        local_time = legs[0].get("departureDateTime") or {}
        hour = local_time.get("hour")
        names = dict.fromkeys(carriers.get(code, {}).get("name", "")
                              for leg in legs for code in leg.get("marketingCarrierIds", []))
        for offer in itinerary.get("pricingOptions", []):
            items = offer.get("items") or []
            if len(items) != 1 or offer.get("price", {}).get("updateStatus") in (
                    "PRICE_UPDATE_STATUS_UNAVAILABLE", "PRICE_UPDATE_STATUS_FAILED"):
                continue  # Each displayed price needs one link covering the full trip.
            price = money(offer.get("price"))
            url = items[0].get("deepLink") or ""
            link = urlsplit(url)
            if not price or link.scheme != "https" or not link.hostname or link.username or link.password:
                continue
            fare = offer.get("pricingOptionFare") or {}
            baggage = fare.get("checkedBaggage") or {}
            seat = fare.get("seatPreReservation") or {}
            baggage_status = assessment(baggage)
            yield dict(origin=start, destination=end, date=departure, returnDate=back or None,
                       cabin=cabin, currency="GBP", cash=price, travellers=travellers,
                       provider="Skyscanner", name=" / ".join(filter(None, names)) or "Flight",
                       seller=agents.get(items[0].get("agentId"), {}).get("name") or "Skyscanner seller",
                       sellerLink=True, url=url, checked=date.today().isoformat(),
                       fetched=int(time.time()), verification="skyscanner",
                       flightNumbers=numbers[0], returnFlightNumbers=numbers[1] if back else [],
                       stops=max(stops) if all(isinstance(n, int) for n in stops) else None,
                       duration=max(durations) if all(isinstance(n, int) for n in durations) else None,
                       departHour=hour, checkedBagIncluded=baggage_status in ("INCLUDED", "FREE"),
                       checkedBagFee=money(baggage.get("fee")),
                       seatIncluded=assessment(seat) in ("INCLUDED", "FREE"),
                       change=assessment(fare.get("advanceChange") or {}),
                       refund=assessment(fare.get("cancellation") or {}),
                       nearbyOrigin=origin, nearbyDestination=dest)


def search(origin, dest, departure, back, cabin, travellers=1, nearby=False):
    def leg(start, end, value):
        when = date.fromisoformat(value)
        return {"originPlaceId": {"iata": start}, "destinationPlaceId": {"iata": end},
                "date": {"year": when.year, "month": when.month, "day": when.day}}

    legs = [leg(origin, dest, departure)]
    if back:
        legs.append(leg(dest, origin, back))
    query = dict(market="UK", locale="en-GB", currency="GBP", queryLegs=legs, adults=travellers,
                 cabinClass="CABIN_CLASS_" + cabin.upper().replace(" ", "_"), nearbyAirports=nearby)
    response = request("create", {"query": query})
    token = response.get("sessionToken")
    results = {}
    for attempt in range(7):
        content = response.get("content") or {}
        action = response.get("action")
        if action == "RESULT_ACTION_REPLACED" or "results" in content and action != "RESULT_ACTION_NOT_MODIFIED":
            results = content.get("results") or {}
        status = response.get("status")
        if status == "RESULT_STATUS_FAILED":
            raise ValueError("Skyscanner search failed")
        if status == "RESULT_STATUS_COMPLETE":
            break
        if attempt == 6 or not token:
            break
        time.sleep(0.8)
        response = request("poll/" + quote(token, safe=""))
    partial = response.get("status") != "RESULT_STATUS_COMPLETE"
    fares = [] if partial else list(parse_fares(results, departure, back, cabin, travellers, origin, dest))
    return dict(rows=[], cash=fares, partial=partial)
