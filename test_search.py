"""Offline coverage for date-specific searches, scrapers and return fares."""
from datetime import date, datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from unittest import TestCase
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, urlsplit

import airlines
import feeds
import search
import skyscanner
from locations import resolve_location

TODAY = date.today()
OUT = (TODAY + timedelta(days=30)).isoformat()
BACK = (TODAY + timedelta(days=37)).isoformat()
CARD = dict(__typename="Fare", originAirportCode="LHR", destinationAirportCode="JFK",
            flightType="ROUND_TRIP", currencyCode="GBP", departureDate=OUT, returnDate=BACK,
            farenetTravelClass="PREMIUM_ECONOMY", redemption=dict(unit="MILES", amount=42500, taxAmount=93.55))
ROUTE = airlines.VIRGIN + "flights-from-london-to-new-york"


def markup(*cards):
    return ('<script id="__NEXT_DATA__">' + json.dumps(dict(cards=cards)) + '</script>'
            '<a href="flights-from-london-to-new-york?offer=yes">NY</a>'
            '<a href="https://example.com/flights-from-london-to-tokyo">Tokyo</a>').encode()


class AirlineTests(TestCase):
    def test_real_fields_and_only_published_host(self):
        rows, links = airlines.read_page(markup(CARD, dict(CARD, currencyCode=None)),
                                         "virgin", airlines.VIRGIN, TODAY)
        self.assertEqual(links, {ROUTE})
        row, = rows
        self.assertEqual((row["cabin"], row["fees"], row["points"], row["returnDate"]),
                         ("Premium Economy", 93.55, 42500, BACK))

    @patch("airlines.policy")
    @patch("airlines.download")
    def test_cash_same_trip_and_restricted_link(self, get, policy):
        policy.return_value.can_fetch.return_value = True
        fare = dict(CARD, redemption=None, totalPrice=425)
        get.return_value = markup(CARD, CARD, fare, dict(fare, totalPrice=222, formattedFlightType="Each way"),
                                  dict(fare, totalPrice=260, flightType="ONE_WAY"))
        data = airlines.collect("virgin", [ROUTE, "https://example.com/"])
        self.assertEqual(len(data["cash"]), 3)
        self.assertEqual(len(data["rows"]), 1)
        self.assertEqual(data["rows"][0]["cash"], 425)
        self.assertEqual(data["pages"][-1]["status"], "restricted")
        get.assert_called_once_with(ROUTE)

    def test_exact_route_links(self):
        links = [ROUTE, ROUTE + "-city", ROUTE.replace("london", "edinburgh")]
        self.assertEqual(list(search.route_pages(links, "London", "New York, NY")), [ROUTE])

    def test_import_return_date(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "awards.csv"
            csv = ("kind,program,origin,destination,date,cabin,points,checked,return_date\n"
                   f"flight,BA,LHR,JFK,{OUT},Economy,55000,{TODAY},")
            path.write_text(csv + BACK)
            self.assertEqual(feeds.read_csv(path)[0]["returnDate"], BACK)
            path.write_text(csv + OUT)
            with self.assertRaises(ValueError):
                feeds.read_csv(path)


class SearchTests(TestCase):
    def setUp(self):
        feeds_mock = Mock(offline=False, sources={"seats": ["qatar"]}, key="example")
        feeds_mock.snapshot.return_value = dict(feeds={
            "virgin": {"value": {"links": [ROUTE]}},
            "calendar": {"value": {"places": {
                "LON": {"name": "London", "country":"United Kingdom", "search": ["LHR", "LGW"]},
                "MAN": {"name": "Manchester", "country":"United Kingdom"},
                "PAR": {"name": "Paris", "country":"France", "search": ["CDG","ORY"]},
                "NYC": {"name": "New York", "country":"United States", "search": ["JFK"]},
                "BOS": {"name": "Boston", "country":"United States"}}}}})
        self.search = search.Search(feeds_mock)
        self.addCleanup(self.search.pool.shutdown)
        self.query = dict(origin="LHR", destination="JFK", date=OUT, back=BACK, cabin="Economy")

    @patch.dict(os.environ, SERPAPI_KEY="example", SKYSCANNER_API_KEY="")
    @patch("search.cash_search")
    def test_overlapping_queries_share_one_provider_request(self, cash):
        started, release = Event(), Event()
        def collect_once(*args):
            started.set()
            if not release.wait(5):
                raise TimeoutError("Test did not release the mock request")
            return {"rows":[], "cash":[]}
        cash.side_effect = collect_once
        query=dict(self.query,cash=True)
        with ThreadPoolExecutor(max_workers=2) as callers:
            first = callers.submit(self.search.run, query)
            try:
                self.assertTrue(started.wait(5))
                second = callers.submit(self.search.run, query)
            finally:
                release.set()
            self.assertEqual(first.result(), second.result())
        cash.assert_called_once()
        record = first.result()["results"]["Google Flights"]
        self.assertEqual(record["expires"] - record["fetched"], 1800)

    @patch.dict(os.environ, SERPAPI_KEY="example", SKYSCANNER_API_KEY="example")
    @patch("search.skyscanner_search", return_value=dict(rows=[], cash=[], partial=True))
    @patch("search.cash_search", return_value=dict(rows=[], cash=[]))
    def test_invokes_all_cash_providers_for_party_and_dates(self, google, sky):
        result = self.search.run(dict(self.query, travellers=3, flex=1, cash=True, strict=False))
        self.assertEqual(google.call_count, 3)
        self.assertEqual(sky.call_count, 3)
        self.assertTrue(all(call.args[-1] == 3 for call in google.call_args_list))
        self.assertEqual(sky.call_args_list[1].args[-2:], (3, True))
        self.assertTrue(result["results"]["Skyscanner · " + OUT]["value"]["partial"])

    @patch.dict(os.environ, SERPAPI_KEY="example", SKYSCANNER_API_KEY="")
    @patch("search.cash_search", return_value={"rows":[],"cash":[]})
    def test_country_and_city_searches_resolve_at_provider(self, cash):
        self.search.run(dict(self.query,origin="UK",destination="New York",cash=True))
        self.assertEqual(cash.call_args.args[:2], ("LHR,LGW,MAN","JFK"))
        self.assertEqual(resolve_location("USA",self.search.feeds.snapshot()["feeds"]["calendar"]["value"]["places"]),
                         (["NYC","BOS"],["JFK","BOS"]))
        self.search.run(dict(self.query,origin="London",destination="Europe",cash=True))
        self.assertEqual(cash.call_args.args[:2], ("LHR,LGW","MAN,CDG,ORY"))
        with self.assertRaises(ValueError):
            self.search.run(dict(self.query,origin="London",strict=True,cash=True))
        self.assertEqual(resolve_location("LHR", {}, True), (["LHR"],["LHR"]))

    @patch("skyscanner.time.sleep")
    @patch("skyscanner.request")
    def test_skyscanner_uses_final_party_quote_and_preserves_seller(self, request, _sleep):
        departure = date.fromisoformat(OUT)
        leg = dict(originPlaceId="A", destinationPlaceId="B", durationInMinutes=440, stopCount=0, segmentIds=["s"],
                   departureDateTime=dict(year=departure.year, month=departure.month, day=departure.day, hour=10))
        offer = dict(price=dict(amount="235600", unit="PRICE_UNIT_MILLI"),
                     items=[dict(agentId="C", deepLink="https://seller.example/flight")])
        result = dict(places={"A": {"iata": "LHR"}, "B": {"iata": "JFK"}}, legs={"1": leg},
                      agents={"C": {"name": "Example Seller"}},
                      segments={"s":{"marketingFlightNumber":"BA117"}},
                      itineraries={"id": dict(legIds=["1"], pricingOptions=[offer, dict(offer, items=offer["items"]*2)])})
        request.side_effect = [dict(sessionToken="abc", status="RESULT_STATUS_INCOMPLETE"),
                               dict(status="RESULT_STATUS_COMPLETE", content=dict(results=result))]
        fares = skyscanner.search("LHR", "JFK", OUT, None, "Economy", 3)
        row, = fares["cash"]
        self.assertEqual((row["cash"], row["travellers"], row["stops"], row["departHour"]), (235.60, 3, 0, 10))
        self.assertEqual(row["url"], "https://seller.example/flight")
        self.assertEqual(row["seller"], "Example Seller")
        self.assertEqual(row["flightNumbers"], ["BA117"])
        self.assertFalse(fares["partial"])
        self.assertEqual(request.call_args_list[0].args[1]["query"]["adults"], 3)
        self.assertEqual(request.call_args.args, ("poll/abc",))
        request.side_effect = None
        request.return_value = dict(status="RESULT_STATUS_INCOMPLETE", content=dict(results=result))
        self.assertEqual(skyscanner.search("LHR", "JFK", OUT, None, "Economy", 3)["cash"], [])

    @patch("search.fetch")
    def test_seats_request_and_date_filter(self, get):
        flight = dict(ID="availability", Route=dict(OriginAirport="LHR", DestinationAirport="JFK"), Source="qatar",
                      Date=OUT, YAvailable=True, YMileageCost=23000)
        trip = dict(Source="qatar", Cabin="economy", RemainingSeats=2, MileageCost=23000,
                    UpdatedAt=datetime.now(timezone.utc).isoformat(),
                    AvailabilitySegments=[dict(FlightNumber="BA117", OriginAirport="LHR", DestinationAirport="JFK",
                                               DepartsAt=OUT+"T08:00:00Z")])
        get.side_effect = [dict(data=[flight, dict(flight, Date=BACK)], hasMore=True),
                           dict(data=[trip,dict(trip,RemainingSeats=0),dict(trip,UpdatedAt="2020-01-01T00:00:00Z")])]
        result = search.seats_search("LHR", "JFK", OUT, ["qatar", "delta"], "example", "Economy", 2)
        self.assertEqual([r["date"] for r in result["rows"]], [OUT])
        self.assertTrue(result["partial"])
        self.assertEqual(result["rows"][0]["flightNumbers"], ["BA117"])
        url, key = get.call_args_list[0].args
        params = parse_qs(urlsplit(url).query)
        self.assertEqual((key, params["start_date"], params["end_date"], params["sources"]),
                         ("example", [OUT], [OUT], ["qatar,delta"]))

    @patch.dict(os.environ, SERPAPI_KEY="example")
    @patch("search.fetch")
    def test_cash_matching_and_cabin(self, get):
        leg = dict(departure_airport=dict(id="LHR", time=OUT+" 11:45"),
                   arrival_airport=dict(id="JFK"), travel_class="Business", airline="Carrier", flight_number="BA117")
        inbound=dict(leg,departure_airport=dict(id="JFK",time=BACK+" 08:00"),
                     arrival_airport=dict(id="LHR"),flight_number="BA178")
        link = "https://www.google.com/travel/flights?tfs=sample"
        get.side_effect = [dict(best_flights=[dict(price=450, flights=[leg], departure_token="selected")]),
                           dict(search_metadata={"google_flights_url": link},
                                best_flights=[dict(price=510, flights=[inbound], booking_token="book")],
                                other_flights=[dict(price=1, flights=[inbound])])]
        result = search.cash_search("LHR", "JFK", OUT, BACK, "Business")
        row, = result["cash"]
        self.assertEqual((row["cash"], row["returnDate"],row["returnFlightNumbers"]), (510, BACK, ["BA178"]))
        self.assertEqual(row["url"], link)
        params = parse_qs(urlsplit(get.call_args.args[0]).query)
        self.assertEqual((params["return_date"], params["travel_class"]), ([BACK], ["3"]))
        self.assertEqual(params["departure_token"], ["selected"])
        get.side_effect=None
        get.return_value=dict(best_flights=[dict(price=450, flights=[leg])])
        self.assertEqual(search.cash_search("LHR", "JFK", OUT, "", "Business")["cash"], [])
        params = parse_qs(urlsplit(get.call_args.args[0]).query)
        self.assertNotIn("return_date", params)
        self.assertEqual(params["type"], ["2"])

    @patch.dict(os.environ, SERPAPI_KEY="example", SKYSCANNER_API_KEY="")
    @patch("search.cash_search", side_effect=ValueError("unavailable"))
    @patch("search.seats_search", return_value=dict(rows=[], cash=[]))
    def test_does_not_list_route_only_public_data(self, seats, cash):
        self.assertEqual(self.search.run(self.query)["results"], {})
        seats.assert_not_called()
        cash.assert_not_called()
        result = self.search.run(dict(self.query, seats=True, cash=True))
        self.assertEqual(seats.call_count, 2)
        self.assertEqual(result["errors"], ["Google Flights"])
        self.assertIn("Seats.aero return", result["results"])

    def test_invalid_and_offline(self):
        with self.assertRaises(ValueError):
            self.search.run(dict(self.query, back=OUT))
        self.search.feeds.offline = True
        self.assertEqual(self.search.run(self.query)["results"], {})
        self.search.feeds.snapshot.assert_not_called()
