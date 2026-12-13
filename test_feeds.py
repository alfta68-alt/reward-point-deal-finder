"""Deterministic tests. No network access, browser or credentials required."""
import json
import os
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main
from unittest.mock import Mock, patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

import airlines
import cash_quotes
import feeds

TODAY = date(2026, 12, 12)
AWARD = """<h2>London (LHR)</h2>to <b>New York (JFK)</b> 23 Jan, 2027 - 09 Mar, 2027
Starting from <div>12,000</div> + &pound;326 Seen: 1 day ago Round trip / Economy"""
CASH = AWARD.replace("12,000</div> + &pound;326", "&pound;503 *")


def fares(text):
    return list(airlines.parse_fares(airlines.page_text(text.encode()), "virgin", "https://example.org", TODAY))


class PublicTests(TestCase):
    def test_date_match(self):
        rows = fares(AWARD + CASH + AWARD)
        result = airlines.match_fares(rows)
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["cash"], 503)
        self.assertEqual(result[0]["fees"], 326)
        self.assertEqual(result[0]["points"], 12000)

    def test_separate_reference(self):
        result = airlines.match_fares(fares(AWARD + CASH.replace("23 Jan", "24 Jan")))[0]
        self.assertIsNone(result["cash"])
        self.assertEqual(result["benchmark"], 503)
        self.assertEqual(result["cashDate"], "2027-01-24")
        other = airlines.match_fares(fares(AWARD + CASH.replace("Economy", "Upper Class")))[0]
        self.assertNotIn("benchmark", other)

    def test_expired_flights_scripts_and_bad_dates(self):
        self.assertEqual(fares(AWARD.replace("2027", "2025")), [])
        self.assertEqual(fares(AWARD.replace("2027", "2028", 1)), [])
        self.assertEqual(fares("<script>" + AWARD + "</script>"), [])

    def test_tap(self):
        text = ("Lisbon (LIS) to London (LHR) 23/12/2026 - 27/12/2026 From "
                "23.000 Miles* + 105 EUR Viewed 6 minutes ago Round trip | Economy")
        row, = airlines.parse_fares(text,"tap",airlines.TAP,TODAY)
        self.assertEqual((row["points"],row["currency"],row["returnDate"]),(23000,"EUR","2026-12-27"))

    def test_uk_offers(self):
        bonus = {"country":"GB","from":"Amex Membership Rewards","to":"Hilton Honors",
                 "bonus_percentage":20,"start_date":"December 01, 2026","end_date":"December 31, 2026"}
        payload = {"success":True,"data":{"bonuses":[bonus,dict(bonus,country="US"),
            {**bonus,"from":"Other bank"},dict(bonus,end_date=None)]}}
        result = feeds.uk_bonuses(payload)
        self.assertEqual(len(result),1)
        self.assertEqual(result[0]["end"],"2026-12-31")

    def test_calendar_validation(self):
        with patch("feeds.fetch", return_value={"schema":3}):
            with self.assertRaises(ValueError):
                feeds.public_data("calendar")


class ProviderTests(TestCase):
    flight = dict(Route=dict(OriginAirport="SIN",DestinationAirport="LHR"), Source="qatar",
                  ID="a", Date="2027-02-01", YAvailable=False, JAvailable=True, JMileageCost="70000")

    @patch("feeds.fetch")
    def test_pagination(self, get):
        get.side_effect=[dict(data=[self.flight],cursor=123,hasMore=True),
                         dict(data=[self.flight,dict(self.flight,ID="b",Date="2027-02-02")],hasMore=True)]
        result = feeds.premium_data("seats","test",2,["qatar"])
        self.assertEqual(result["partial"],["qatar"])
        self.assertEqual(len(result["rows"]),2)
        self.assertIn("skip=1&cursor=123",get.call_args.args[0])
        self.assertIsNone(result["rows"][0]["fees"])
        self.assertEqual(result["rows"][0]["cabin"],"Business")

    @patch("feeds.fetch")
    def test_partial_programs(self,get):
        get.side_effect=[HTTPError("",400,"bad source",{},None),dict(data=[self.flight])]
        result = feeds.premium_data("seats","test",1,["invalid","qatar"])
        self.assertEqual(result["failed"],["invalid"])
        self.assertEqual(len(result["rows"]),1)

    @patch("feeds.fetch")
    def test_rate_limit(self,get):
        get.side_effect=HTTPError("",429,"limit",{},None)
        with self.assertRaises(HTTPError):
            feeds.premium_data("seats","test",2,["qatar","finnair"])
        self.assertEqual(get.call_count,1)

    def test_hotel_minor_units(self):
        room=dict(hotel={"name":"Hotel","city":"Tokyo"},source="hilton",arrival_date="2027-05-01",
                  num_nights=1,standard_award_available=True,standard_cash_available=True,
                  standard_cash_cost=43550,cash_currency_code="GBP",standard_award_cost=50000)
        row, = feeds.room_rows(room)
        self.assertEqual(row["cash"],435.5)
        self.assertIsNone(row["fees"])

    @patch("cash_quotes.fetch")
    def test_cash_lookup(self,get):
        get.return_value=dict(best_flights=[{"price":550}],other_flights=[{"price":450}])
        self.assertEqual(cash_quotes.quote(fares(AWARD)[0],"test"),450)
        params=parse_qs(urlsplit(get.call_args.args[0]).query)
        self.assertEqual(params["return_date"],["2027-03-09"])
        self.assertEqual(params["include_airlines"],["VS"])


class LocalTests(TestCase):
    def test_refresh_schedule_and_rate_limit_backoff(self):
        with TemporaryDirectory() as folder, patch("feeds.CACHE", Path(folder)):
            provider = feeds.Feeds(offline=True)
            self.addCleanup(provider.pool.shutdown)
            provider.offline = False
            provider.sources = {"seats": ["example"]}
            now = 100000
            provider.data = {source: {"fetched": now - 240} for source in (*feeds.PUBLIC, "seats")}
            provider.errors["rates"] = "HTTP 429"
            provider.errors["bonuses"] = "Could not read source"
            with patch("feeds.time.time", return_value=now), patch.object(provider.pool, "submit", Mock()):
                self.assertEqual(provider.snapshot()["pending"], ["bonuses"])
            with patch("feeds.time.time", return_value=now + 61), patch.object(provider.pool, "submit", Mock()):
                expected = sorted(["bonuses","calendar",*feeds.SOURCES])
                self.assertEqual(provider.snapshot(force=True)["pending"],expected)

    def test_csv(self):
        with TemporaryDirectory() as folder:
            path=Path(folder)/"data.csv"
            body=("kind,origin,destination,cabin,program,date,checked,points,cash_gbp,fees_gbp\n"
                  "flight,del,lhr,Business,BA,2027-06-10,2025-01-01,80000,1210,0\n")
            path.write_text(body)
            row,=feeds.read_csv(path)
            self.assertEqual(row["destination"],"LHR")
            self.assertEqual(row["fees"],0)
            path.write_text(body.replace("1210","NaN"))
            with self.assertRaises(ValueError):
                feeds.read_csv(path)

    def test_failed_refresh_preserves_disk_cache(self):
        with TemporaryDirectory() as folder, patch("feeds.CACHE",Path(folder)), patch.dict(os.environ,SEATS_AERO_KEY=""):
            record=dict(value=[],sources=None,fetched=100)
            path=Path(folder)/"bonuses.json"
            path.write_text(json.dumps(record))
            provider=feeds.Feeds(offline=True)
            provider.pending.add("bonuses")
            with patch("feeds.public_data",side_effect=OSError("private credentials")):
                provider.load("bonuses")
            result=provider.snapshot()
            self.assertEqual(result["feeds"]["bonuses"],record)
            self.assertNotIn("private credentials",str(result))
            self.assertEqual(json.loads(path.read_text()),record)
            self.assertFalse(result["pending"])
            provider.pool.shutdown()


if __name__ == "__main__":
    main()
