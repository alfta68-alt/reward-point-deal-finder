"""Browser tests use intercepted fixtures. Production has no fixture fallback."""
from datetime import date, timedelta
from http.server import ThreadingHTTPServer
from threading import Thread
from time import time

from playwright.sync_api import expect, sync_playwright

from app import Handler
from feeds import Feeds
from search import Search


class Quiet(Handler):
    def log_message(self, *args):
        pass


def check_empty_production(page, url):
    def without_live_feed(route):
        data=route.fetch().json()
        data["feeds"]={key:value for key,value in data["feeds"].items() if key not in data["publishers"]}
        route.fulfill(json=data)

    page.route("**/api/data",without_live_feed)
    page.add_init_script("""(() => {
      localStorage.setItem('pointpilot-v1', JSON.stringify({
        quotes:[{kind:'flight', title:'Unverified personal quote'}],
        priceHistory:{old:[{total:1}]}
      }));
      sessionStorage.setItem('pointpilot-compare', JSON.stringify({
        trip:{origin:'LHR',destination:'JFK',date:new Date(Date.now()+2*86400000).toISOString().slice(0,10),
             back:'',cabin:'Economy',travellers:1,payment:'both',rank:'amex'},
        comparisonSubmitted:true
      }));
      sessionStorage.setItem('pointpilot-route-data', JSON.stringify({
        ads:{fetched:Date.now()/1000,value:{rows:[],cash:[{provider:'Virgin Atlantic',cash:1}]}}
      }));
    })()""")
    page.goto(url, wait_until="networkidle")
    expect(page.locator(".card")).to_have_count(0)
    expect(page.get_by_role("heading", name="No current flight offers")).to_be_visible()
    for tab in ("compare", "value", "saved"):
        page.click(f'nav a[href="#{tab}"]')
        expect(page.locator(".card,.deal,.matchup")).to_have_count(0)
    page.close()


def check_airline_offers(page, url):
    page.clock.install()
    now=int(time())
    later=(date.today()+timedelta(days=16)).isoformat()
    later_price=195
    fare=dict(origin="LHR",destination="JFK",date=(date.today()+timedelta(days=12)).isoformat(),
              cabin="Economy",currency="GBP",cash=499,provider="Fixture airline",name="Fixture airline",
              url="https://airline.example/offers")

    def published_feed(route):
        data=route.fetch().json()
        data.update(offline=False,pending=[],publishers={"fixture":{"url":fare["url"],"name":fare["provider"]}})
        data["feeds"]["fixture"]=dict(fetched=now,value={"rows":[],"cash":[fare,dict(fare,origin="MAN"),dict(fare,origin="JFK",destination="LHR"),
                                                                         dict(fare,destination="CDG"),dict(fare,destination="MAD"),
                                                                         dict(fare,destination="MAD",date=later,cash=later_price),
                                                                         dict(fare,origin="MAN",destination="CDG"),
                                                                         dict(fare,cash=1,url="https://other.example/offers"),
                                                                         dict(fare,cash=2,eachWay=True)]})
        route.fulfill(json=data)

    page.route("**/api/data",published_feed)
    page.goto(url,wait_until="networkidle")
    expect(page.locator('#cities option[value="United Kingdom"]')).to_have_count(1)
    expect(page.locator('#cities option[value="Europe"]')).to_have_count(1)
    page.fill("#origin","UK")
    expect(page.locator(".card")).to_have_count(5)
    page.fill("#origin","United States")
    expect(page.locator(".card")).to_have_count(1)
    expect(page.locator(".card .pair")).to_contain_text("JFK")
    page.fill("#origin","London")
    page.fill("#destination","Europe")
    expect(page.locator(".card")).to_have_count(2)
    expect(page.locator(".card").filter(has_text="JFK")).to_have_count(0)
    expect(page.locator(".card").filter(has_text="MAN")).to_have_count(0)
    page.fill("#destination","Paris")
    expect(page.locator(".card")).to_have_count(1)
    expect(page.locator(".card .pair")).to_contain_text("CDG")
    page.fill("#destination","USA")
    expect(page.locator(".card")).to_have_count(1)
    expect(page.locator(".card")).to_contain_text("Airline-published offer")
    expect(page.locator(".card .cost")).to_contain_text("499")
    expect(page.locator(".card .booking a")).to_have_attribute("href",fare["url"])
    page.locator('.card [data-act="detail"]').click()
    expect(page.locator("#daily")).to_contain_text("Airline-published offer")
    page.click('[data-act="close"]')
    page.check("#verifiedOnly")
    expect(page.locator(".card")).to_have_count(0)
    page.reload(wait_until="networkidle")
    expect(page.locator("#verifiedOnly")).to_be_checked()
    page.uncheck("#verifiedOnly")
    expect(page.locator(".card")).to_have_count(1)

    page.fill("#destination","Europe")
    page.get_by_role("button",name="Save search",exact=True).click()
    page.fill('#favouriteForm [name="name"]',"Europe getaway")
    page.get_by_role("button",name="Save to Favourites").click()
    favourite=page.locator(".favourite")
    suggestions=favourite.locator(".favourite-dates li")
    expect(favourite.get_by_role("heading",name="Europe getaway")).to_be_visible()
    expect(suggestions).to_have_count(2)
    expect(suggestions.first).to_contain_text("£195")
    expect(suggestions.first).to_contain_text("MAD")
    expect(suggestions.first.locator(".booking a")).to_have_attribute("href",fare["url"])
    page.reload(wait_until="networkidle")
    expect(suggestions.first).to_contain_text("£195")
    later_price=595
    now+=1
    page.clock.fast_forward("01:01")
    expect(suggestions.first).to_contain_text("£499")
    expect(suggestions.last).to_contain_text("£595")
    favourite.get_by_role("button",name="Open search").click()
    expect(page.locator("#origin")).to_have_value("London")
    expect(page.locator("#destination")).to_have_value("Europe")
    page.get_by_role("button",name="Save search",exact=True).click()
    expect(favourite).to_have_count(1)
    favourite.get_by_role("button",name="Open search").click()
    page.click('#bar [data-act="dates"]')
    page.fill('#dateForm [name="from"]',later)
    page.fill('#dateForm [name="until"]',later)
    page.click("#dateForm .primary")
    page.get_by_role("button",name="Save search",exact=True).click()
    page.get_by_role("button",name="Save to Favourites").click()
    expect(favourite).to_have_count(2)
    exact=favourite.filter(has=page.get_by_role("heading",name="London → Europe",exact=True))
    expect(exact.locator(".favourite-dates li")).to_have_count(1)
    expect(exact.locator(".favourite-price")).to_contain_text("£595")
    page.set_viewport_size({"width":320,"height":844})
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    exact.get_by_role("button",name="Remove").click()
    expect(favourite).to_have_count(1)
    page.close()


def check_verified_workflow(page, url):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.clock.install()
    date_out = (date.today() + timedelta(days=40)).isoformat()
    checked = int(time())
    base = dict(origin="LHR", destination="JFK", date=date_out, cabin="Economy",
                currency="GBP", checked=date.today().isoformat(), fetched=checked)
    cash = dict(base, provider="Skyscanner", verification="skyscanner", flightNumbers=["BA117"],
                cash=460, travellers=1, name="British Airways", seller="Fixture seller", sellerLink=True,
                url="https://seller.example/book", departHour=10, duration=440, stops=0)
    award = dict(base, kind="flight", provider="Seats.aero", verification="seats", flightNumbers=["VS3"],
                 program="virginatlantic", name="Virgin Atlantic", seats=2, points=20000, fees=90)
    responses = [
        cash, dict(cash,cash=600,url="https://seller.example/higher"),
        dict(cash,cash=1,flightNumbers=[]), dict(cash,cash=2,fetched=checked-3600),
        dict(cash,cash=3,verification=None), dict(cash,cash=4,returnDate=date_out)
    ]
    requests = []

    def feeds(route):
        data = route.fetch().json()
        data.update(offline=False,searchSeats=True,searchCash=["Skyscanner"],pending=[],publishers={})
        route.fulfill(json=data)

    def comparison(route):
        requests.append(route.request.post_data_json)
        route.fulfill(json=dict(errors=[], coverage={}, results={
            "Skyscanner":dict(value=dict(rows=[],cash=responses),fetched=checked),
            "Seats.aero":dict(value=dict(rows=[award,dict(award,points=1,seats=0)],cash=[]),fetched=checked)
        }))

    page.route("**/api/data",feeds)
    page.route("**/api/compare",comparison)
    page.goto(url+"#compare",wait_until="networkidle")
    page.fill('[name="origin"]',"London")
    page.fill('[name="destination"]',"USA")
    page.fill('[name="date"]',date_out)
    page.click('#tripForm button[type="submit"]')
    expect(page.locator(".cashlist")).to_contain_text("BA117")
    expect(page.locator(".cashlist")).to_contain_text("460")
    expect(page.locator(".cashlist a")).to_have_attribute("href","https://seller.example/book")
    expect(page.locator(".matchrow:not(.matchtitles)")).to_have_count(1)
    expect(page.locator(".matchrow:not(.matchtitles)")).to_contain_text("VS3")
    assert requests[0]["seats"] is True
    assert requests[0]["origin"]=="London" and requests[0]["destination"]=="USA"

    page.click('nav a[href="#flights"]')
    expect(page.locator(".card")).to_have_count(2)
    page.select_option("#sort","cash")
    expect(page.locator(".card").first).to_contain_text("BA117")
    page.select_option("#sort","outlay")
    expect(page.locator(".card").first).to_contain_text("VS3")
    page.locator('.card [data-act="detail"]').first.click()
    expect(page.locator("#daily")).to_contain_text("VS3")
    expect(page.locator('#daily [data-act="price"]')).to_have_count(0)
    page.click('[data-act="close"]')
    page.locator('.card [data-act="save"]').first.click()
    page.click('nav a[href="#saved"]')
    expect(page.locator(".card")).to_have_count(1)
    page.click('nav a[href="#value"]')
    expect(page.locator(".deal")).to_have_count(1)

    page.click('nav a[href="#flights"]')
    page.fill("#origin","London")
    page.fill("#destination","USA")
    page.get_by_role("button",name="Save search",exact=True).click()
    page.get_by_role("button",name="Save to Favourites").click()
    suggestions=page.locator(".favourite-dates li")
    rank=page.locator("[data-favourite-rank]")
    expect(suggestions).to_have_count(1)
    expect(suggestions).to_contain_text("VS3")
    rank.select_option("cost")
    expect(suggestions).to_contain_text("20,000")
    rank.select_option("value")
    expect(suggestions).to_contain_text("1.85p per point")

    page.click('nav a[href="#compare"]')
    page.click('[data-act="fareWatch"]')
    page.fill('[name="target"]',"490")
    page.click('#fareWatchForm .primary')
    page.click('nav a[href="#alerts"]')
    expect(page.locator(".watch")).to_contain_text("Match found")
    page.click('nav a[href="#compare"]')
    page.reload(wait_until="networkidle")
    expect(page.locator(".cashlist a")).to_have_attribute("href","https://seller.example/book")
    assert len(requests)==1, "Reload reused the fresh provider search"
    page.set_viewport_size({"width":320,"height":844})
    for tab in ("flights","compare","value","alerts","saved","favourites"):
        page.click(f'nav a[href="#{tab}"]')
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), tab
    page.clock.fast_forward("31:00")
    expect(page.locator(".favourite-empty")).to_be_visible()
    expect(suggestions).to_have_count(0)
    page.click('nav a[href="#compare"]')
    expect(page.get_by_role("heading",name="No verified flights found")).to_be_visible()
    expect(page.locator(".cashlist,.matchrow")).to_have_count(0)
    assert len(requests)==1, "Expired quotes do not trigger paid queries"
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1",0),Quiet) as server, sync_playwright() as playwright:
        server.feeds = Feeds(offline=True)
        server.search = Search(server.feeds)
        Thread(target=server.serve_forever,daemon=True).start()
        browser=playwright.chromium.launch(channel="chrome",headless=True)
        try:
            url=f"http://127.0.0.1:{server.server_port}/"
            check_empty_production(browser.new_page(),url)
            check_airline_offers(browser.new_page(),url)
            check_verified_workflow(browser.new_page(),url)
            print("Flight listings, prices, favourites, alerts, mobile and reload checks passed")
        finally:
            browser.close()
            server.shutdown()
            server.search.pool.shutdown()
