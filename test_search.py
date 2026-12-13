"""Offline coverage for date-specific searches, scrapers and return fares."""
from datetime import date, timedelta
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, urlsplit

import airlines
import feeds
import search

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
                "LON": {"name": "London", "search": ["LHR"]},
                "NYC": {"name": "New York", "search": ["JFK"]}}}}})
        self.search = search.Search(feeds_mock)
        self.query = dict(origin="LHR", destination="JFK", date=OUT, back=BACK, cabin="Economy")

    @patch("search.fetch")
    def test_seats_request_and_date_filter(self, get):
        flight = dict(Route=dict(OriginAirport="LHR", DestinationAirport="JFK"), Source="qatar",
                      Date=OUT, YAvailable=True, YMileageCost=23000)
        get.return_value = dict(data=[flight, dict(flight, Date=BACK)], hasMore=True)
        result = search.seats_search("LHR", "JFK", OUT, ["qatar", "delta"], "example")
        self.assertEqual([r["date"] for r in result["rows"]], [OUT])
        self.assertTrue(result["partial"])
        url, key = get.call_args.args
        params = parse_qs(urlsplit(url).query)
        self.assertEqual((key, params["start_date"], params["end_date"], params["sources"]),
                         ("example", [OUT], [OUT], ["qatar,delta"]))

    @patch.dict(os.environ, SERPAPI_KEY="example")
    @patch("search.fetch")
    def test_cash_matching_and_cabin(self, get):
        leg = dict(departure_airport=dict(id="LHR", time=OUT+" 11:45"),
                   arrival_airport=dict(id="JFK"), travel_class="Business", airline="Carrier")
        link = "https://www.google.com/travel/flights?tfs=sample"
        get.return_value = dict(search_metadata={"google_flights_url": link}, best_flights=[dict(price=450, flights=[leg])],
                                other_flights=[dict(price=320, flights=[dict(leg, travel_class="Economy")]),
                                               dict(price=1, flights=[dict(leg, departure_airport=dict(id="LHR", time=BACK))])])
        result = search.cash_search("LHR", "JFK", OUT, BACK, "Business")
        row, = result["cash"]
        self.assertEqual((row["cash"], row["returnDate"]), (450, BACK))
        self.assertEqual(row["url"], link)
        params = parse_qs(urlsplit(get.call_args.args[0]).query)
        self.assertEqual((params["return_date"], params["travel_class"]), ([BACK], ["3"]))
        search.cash_search("LHR", "JFK", OUT, "", "Business")
        params = parse_qs(urlsplit(get.call_args.args[0]).query)
        self.assertNotIn("return_date", params)
        self.assertEqual(params["type"], ["2"])

    @patch.dict(os.environ, SERPAPI_KEY="example")
    @patch("search.cash_search", side_effect=ValueError("unavailable"))
    @patch("search.seats_search", return_value=dict(rows=[], cash=[]))
    @patch("search.collect", return_value=dict(rows=[], cash=[]))
    def test_public_only_by_default_and_cached_route(self, public, seats, cash):
        self.search.run(self.query)
        public.assert_called_once_with("virgin", (ROUTE,))
        seats.assert_not_called()
        cash.assert_not_called()
        result = self.search.run(dict(self.query, seats=True, cash=True))
        self.assertEqual(public.call_count, 1)
        self.assertEqual(seats.call_count, 2)
        self.assertEqual(result["errors"], ["Google Flights"])
        self.assertIn("Seats.aero return", result["results"])

    def test_invalid_and_offline(self):
        with self.assertRaises(ValueError):
            self.search.run(dict(self.query, back=OUT))
        self.search.feeds.offline = True
        self.assertEqual(self.search.run(self.query)["results"], {})
        self.search.feeds.snapshot.assert_not_called()
