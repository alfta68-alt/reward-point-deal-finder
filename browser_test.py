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
    expect(page.get_by_role("heading", name="No verified flights")).to_be_visible()
    for tab in ("compare", "value", "saved"):
        page.click(f'nav a[href="#{tab}"]')
        expect(page.locator(".card,.deal,.matchup")).to_have_count(0)
    assert page.request.get(url + "/api/data").json()["publishers"] == {}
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
        data.update(offline=False,searchSeats=True,searchCash=["Skyscanner"],pending=[])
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
    page.fill('[name="origin"]',"LHR")
    page.fill('[name="destination"]',"JFK")
    page.fill('[name="date"]',date_out)
    page.click('#tripForm button[type="submit"]')
    expect(page.locator(".cashlist")).to_contain_text("BA117")
    expect(page.locator(".cashlist")).to_contain_text("460")
    expect(page.locator(".cashlist a")).to_have_attribute("href","https://seller.example/book")
    expect(page.locator(".matchrow:not(.matchtitles)")).to_have_count(1)
    expect(page.locator(".matchrow:not(.matchtitles)")).to_contain_text("VS3")
    assert requests[0]["seats"] is True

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
    for tab in ("flights","compare","value","alerts","saved"):
        page.click(f'nav a[href="#{tab}"]')
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), tab
    page.clock.fast_forward("31:00")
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
            check_verified_workflow(browser.new_page(),url)
            print("Verified-only flight listings, prices, alerts, mobile and reload checks passed")
        finally:
            browser.close()
            server.shutdown()
            server.search.pool.shutdown()
