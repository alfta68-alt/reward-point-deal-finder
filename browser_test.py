"""Optional real-browser smoke checks against a downloaded calendar. See README.md."""
from datetime import date, timedelta
from threading import Thread

from playwright.sync_api import sync_playwright, expect

from app import Handler, ThreadingHTTPServer
from feeds import CACHE, Feeds


class Quiet(Handler):
    def log_message(self, *args):
        pass


def exercise(page, url):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(5000)
    page.goto(url, wait_until="networkidle")
    page.screenshot(path=str(CACHE / "desktop.png"))
    assert page.locator(".card").count() > 0, "Download a calendar with py app.py first"
    print("Routes", page.locator(".count").inner_text())
    page.fill("#destination", "JFK")
    assert page.locator(".card").count()
    assert all("new york" in s.lower() for s in page.locator(".line h3").all_inner_texts())
    page.select_option("#cabin", "Business")
    assert set(page.locator(".chip").all_inner_texts()) == {"Business"}
    page.click('[data-act="watch"]')
    page.locator('[data-act="save"]').first.click()
    page.locator('[data-act="detail"]').first.click()
    expect(page.locator('#calendar')).to_be_visible()
    page.screenshot(path=str(CACHE / "details.png"))
    page.locator('.days button:enabled').last.click()
    page.locator('[data-act="price"]').first.click()
    page.fill('[name="points"]', "25000")
    page.fill('[name="cash"]', "480")
    page.fill('[name="fees"]', "80")
    expect(page.locator('#preview')).to_contain_text("1.60p")
    page.click("#quoteForm .primary")
    expect(page.locator(".deal .figure").first).to_contain_text("1.60p")
    page.click('[data-act="deleteQuote"]')
    expect(page.locator("#bar")).to_be_hidden()
    print("Estimates",page.locator(".deal").count())
    page.screenshot(path=str(CACHE / "value.png"))
    page.click('nav a[href="#alerts"]')
    expect(page.locator(".watch")).to_have_count(1)
    expect(page.locator(".transfer")).to_have_count(17)
    page.select_option("#category", "Hotel")
    expect(page.locator(".transfer")).to_have_count(4)
    page.fill("#amount", "1001")
    expect(page.locator("#convert")).to_contain_text("2,000 pts")
    page.select_option("#wallet", "avios")
    expect(page.locator(".transfer")).to_have_count(7)
    page.screenshot(path=str(CACHE / "alert.png"))
    page.click('[data-act="openWatch"]')
    expect(page.locator("#destination")).to_have_value("JFK")
    page.click('[data-act="reset"]')
    page.fill("#destination","Japan")
    assert page.locator(".card").count() and set(page.locator(".quiet").all_inner_texts()) == {"Japan"}
    page.click('[data-act="dates"]')
    page.fill('[name="from"]',str(date.today()+timedelta(days=500)))
    page.click("#dateForm .primary")
    expect(page.locator(".empty")).to_be_visible()
    page.click('.heading [data-act="reset"]')
    page.click('[data-act="filters"]')
    page.select_option('[name="program"]','BA')
    page.fill('[name="limit"]','11000')
    page.click('#filterForm .primary')
    expect(page.locator(".card").first).to_be_visible()
    page.click('[data-act="list"]')
    expect(page.locator(".cards.list")).to_be_visible()
    page.click('nav a[href="#saved"]')
    page.reload(wait_until="networkidle")
    expect(page.locator(".card")).to_have_count(1)
    page.click('nav a[href="#flights"]')
    page.set_viewport_size(dict(width=390,height=844))
    page.screenshot(path=str(CACHE / "phone.png"))
    for name in ["flights","value","alerts","saved"]:
        page.click(f'nav a[href="#{name}"]')
        expect(page.locator('nav a[aria-current="page"]')).to_have_attribute('href','#'+name)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), name
    assert not errors, errors
    print("Browser checks passed")


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1",0),Quiet) as server, sync_playwright() as playwright:
        server.feeds = Feeds(offline=True)
        Thread(target=server.serve_forever,daemon=True).start()
        browser=playwright.chromium.launch(channel="chrome",headless=True)
        try:
            exercise(browser.new_page(viewport=dict(width=1440,height=970)),f"http://127.0.0.1:{server.server_port}/")
        finally:
            browser.close()
            server.shutdown()
