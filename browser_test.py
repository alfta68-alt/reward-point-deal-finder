"""Optional real-browser smoke checks against a downloaded calendar. See README.md."""
from datetime import date, timedelta
from threading import Thread

from playwright.sync_api import sync_playwright, expect

from app import Handler, ThreadingHTTPServer
from feeds import CACHE, Feeds
from search import Search


class Quiet(Handler):
    def log_message(self, *args):
        pass


def verify_prices(page):
    """Exercise matching and funding independently of changing provider availability."""
    page.evaluate("""async () => {
        const {fundingPlan, makePlanner}=await import('/budget.js')
        const {compareTrips}=await import('/compare.js')
        const {filterRoutes, conversions, today, asDate, day, offers, fareSortPrice}=await import('/model.js')
        const check=(ok,msg)=>{if(!ok) throw new Error(msg)}
        const transfers=conversions('amex',10000,[],{})
        const w={amex:7500,avios:20000,mode:'mix'}
        const plan=(id,points,override={})=>fundingPlan(id,points,{...w,...override},transfers)
        const p=plan('BA',27500)
        check(p.amex===7500 && p.used===20000 && p.remaining===0 && p.via==='BA','mixed')
        check(!plan('BA',27501) && !plan('BA',27500,{amex:7499}),'caps')
        check(!plan('BA',27500,{mode:'amexOnly'}) && !plan('BA',27500,{mode:'aviosOnly'}),'single currency')
        check(plan('BA',10000).amex===0 && plan('BA',10000,{mode:'amexFirst'}).used===2500,'order')
        check(plan('BA',10000,{mode:'both'}).amex>0 && !plan('BA',400,{mode:'both'}),'require both')
        check(plan('finnair',20200).via==='qatar' && plan('finnair',20200).remaining===300,'linked')
        check(!plan('virginatlantic',12000) && !plan('tap',12000),'no Avios pooling')
        check(plan('virginatlantic',12000,{balances:{virginatlantic:4500}}).amex===7500,'partner balance')
        check(plan('tap',12000,{balances:{tap:12000}}).amex===0,'existing only')
        check(plan('hilton',1221).remaining===79 && plan('singapore',601).amex===1200,'steps')
        const bonus=conversions('amex',10000,[{to:'British Airways',wallet:'amex',percent:25}],{})
        check(fundingPlan('BA',27500,w,bonus).amex===6000,'bonus')
        const date=asDate(Date.now()+30*day),back=asDate(Date.now()+35*day)
        const query={origin:'LHR',destination:'JFK',date,back,cabin:'Economy',rank:'programme'}
        const base={...query,provider:'Example',program:'BA',checked:today(),points:15000,fees:55}
        const out={...base,options:[base,{...base,points:14000,guide:true}]}
        const inbound={...base,origin:'JFK',destination:'LHR',date:back,points:12500,fees:45}
        const full={...base,returnDate:back,program:'virginatlantic',points:20000,fees:80}
        const fare={...query,returnDate:back,checked:today(),cash:500}
        const inv={places:{LHR:{},JFK:{}},routes:[out,{...inbound,options:[inbound]},{...full,options:[full]}],
            cashFares:[fare,{...fare,cash:600},{...fare,cash:10,eachWay:true},{...fare,cash:30,returnDate:null},
                       {...fare,cash:35,cabin:'Business'},{...fare,cash:90,date:back}]}
        const group=compareTrips(inv,query,transfers)[0]
        check(group.reference===500 && group.cash.length===3 && group.best.pp[0]===2.1,'matching cash')
        const scoped=wallet=>compareTrips(inv,query,transfers,{}, {}, [],makePlanner(wallet,transfers))
        const funded=scoped(w)[0]
        check(funded.awards.length===2 && funded.best.points===27500 && funded.best.fees===100,'paired')
        const cashOnly=scoped({...w,amex:3000})[0]
        check(cashOnly.cash.length===3 && !cashOnly.awards.length,'budget applies to awards only')
        const cashRoute={...out,cashOnly:true,options:[{...fare,cash:10,eachWay:true},fare]}
        const pricedInventory={...inv,cashRoutes:[cashRoute]}
        const cashResults=filterRoutes(pricedInventory,
            {payment:'cash',departures:[date],returnDate:back,limit:1},()=>false)
        check(cashResults.length===1 && cashResults[0].cheapest.cash===500,'cash total and budget')
        const sortedAwards={...inv,routes:[{...out,options:[base,{...base,points:40000,fees:0}]}]}
        check(filterRoutes(sortedAwards,{},null,'cost')[0].cheapest===base,'lowest points')
        check(filterRoutes(sortedAwards,{},null,'outlay')[0].cheapest.fees===0,'lowest cash outlay')
        check(fareSortPrice(base,'cash')===Infinity && fareSortPrice(fare,'cash',true)===500,'cash only sort')
        check(!filterRoutes(pricedInventory,{payment:'cash',departures:[date],returnDate:date}).length,
            'cash requires a matching return date')
        const exact=limit=>filterRoutes(inv,{origin:'LHR',exact:'yes',limit})
        check(exact(15000).length===1 && !exact(14000).length && !exact(17000).length,'exact price')
        const later=asDate(Date.parse(date)+2*day)
        const only={origin:'LHR',departures:[date],returnDate:back}
        const returns=filterRoutes(inv,only)
        check(returns.length===2 && returns[0].options[0].points===27500 &&
            returns[0].options[0].fees===100 && returns[1].cheapest===full,'paired and published returns')
        check(!filterRoutes(inv,{...only,returnDate:later}).length,'wrong return day')
        check(!filterRoutes(inv,only,makePlanner({...w,amex:0},transfers)).length,'budget on both legs')
        const mixed={...inv,routes:[{...out,options:[base,{...base,date:later},{...base,date:back}]},
            {...inbound,options:[{...inbound,cabin:'Business'}]}]}
        check(!filterRoutes(mixed,only).length,'different cabins')
        const days=filterRoutes(mixed,{origin:'LHR',departures:[date,back]})[0].days
        check(days.length===2 && !days.includes(later),'skip intermediate dates')
        const ranked=offers({...inv,hotels:[],routes:[{...full,options:[{...full,benchmark:900}]}]},[])
        check(ranked.length===1 && ranked[0].value===2.1 && !ranked[0].guide,'same-date ranking')
    }""")


def verify_booking_links(page):
    page.evaluate("""async () => {
        const {flightLinks,secureUrl}=await import('/booking.js')
        const {loadInventory,filterRoutes}=await import('/model.js')
        const check=(ok,msg)=>{if(!ok)throw new Error(msg)}
        const input=await (await fetch('/api/data')).json()
        for(const id of Object.keys(input.programs)){
            if(['hilton','marriott','hyatt','ihg','choice'].includes(id))continue
            check(flightLinks({program:id,provider:'Seats.aero'}).length>0,'unknown programme '+id)
        }
        const inv=loadInventory(input)
        for(const r of filterRoutes(inv,{})){
            check(flightLinks({...r,...r.cheapest}).length>0,'missing route link '+r.id)
        }
        const src='https://flights.virginatlantic.com/en-gb/points-flight-deals'
        const virgin={program:'virginatlantic',origin:'LHR',destination:'JFK',date:'2027-12-14',
            returnDate:'2028-01-03',provider:'Virgin Atlantic',url:src}
        const [out,back,listing]=flightLinks(virgin)
        check(out.url.endsWith('origin=LHR&destination=JFK&month=12&year=2027'),'outbound month')
        check(back.url.endsWith('origin=JFK&destination=LHR&month=01&year=2028'),'return month')
        check(listing.url===src && flightLinks(virgin,true)[0].url===src,'retain source')
        const custom={...virgin,provider:'Local CSV',url:'https://example.org/out',
            combined:true,backUrl:'https://example.org/return'}
        check(flightLinks(custom).map(l=>l.url).join(',')===custom.url+','+custom.backUrl,'two offers')
        check(!secureUrl('javascript:alert(1)') && !secureUrl('https://user:pass@example.org/'),'unsafe URL')
        const google='https://www.google.com/travel/flights?tfs=sample'
        check(flightLinks({...virgin,provider:'Google Flights via SerpApi',url:google},true)[0].url===google,'cash search')
        check(flightLinks({...virgin,fareTime:1},true)[0].url.includes('2028-01-03'),'cash fallback dates')
    }""")
    card = page.locator('.card').filter(has=page.locator('[data-id="LON|NYC|BA|RewardFlights"]')).first
    booking = card.locator('.booking a').first
    assert booking.get_attribute('href').startswith('https://www.britishairways.com/travel/redeem/')
    expect(booking).to_have_attribute('target', '_blank')
    expect(booking).to_have_attribute('rel', 'noopener noreferrer')
    # Intercept the new tab so the UI test makes no external requests.
    pattern = 'https://www.britishairways.com/**'
    page.context.route(pattern, lambda route: route.fulfill(status=200, content_type='text/html', body='Booking'))
    try:
        with page.expect_popup() as popup:
            booking.click()
        expect(popup.value).to_have_url(booking.get_attribute('href'))
        popup.value.close()
        expect(page.locator('#dialog')).to_be_hidden()
    finally:
        page.context.unroute(pattern)


def verify_dates(page):
    # Use an actual calendar pair so the UI test stays independent of a fixed travel date.
    departure, other, back = page.evaluate("""async () => {
        const {loadInventory}=await import('/model.js')
        const {routes}=loadInventory(await (await fetch('/api/data')).json())
        const days=(a,b)=>routes.find(r=>r.origin===a && r.destination===b && r.program==='BA')
            .options.filter(o=>o.cabin==='Economy').map(o=>o.date)
        const out=days('LON','NYC'), inbound=days('NYC','LON')
        const second=out.find(d=>d.slice(0,7)!==out[0].slice(0,7))
        return [out[0],second,inbound.find(d=>d>second)]
    }""")
    page.fill('#origin', 'LON')
    page.fill('#destination', 'NYC')
    page.select_option('#cabin', 'Economy')
    page.click('[data-act="dates"]')
    page.fill('#dateForm [name="from"]',back)
    page.click('#specificMode')
    expect(page.locator('#dateForm .primary')).to_be_disabled()
    page.fill('#pickMonth',departure[:7])
    page.click(f'#pickDays [data-date="{departure}"]')
    page.click('#later')
    page.fill('#pickMonth',other[:7])
    page.click(f'#pickDays [data-date="{other}"]')
    expect(page.locator('#picked button')).to_have_count(2)
    page.fill('#dateForm [name="returnDate"]',other)
    page.click('#dateForm .primary')
    expect(page.locator('#dateForm')).to_be_visible()
    page.fill('#dateForm [name="returnDate"]',back)
    page.screenshot(path=str(CACHE / 'specific-dates.png'))
    page.click('#dateForm .primary')
    expect(page.locator('#dates')).to_contain_text('2 dates')
    page.locator('[data-act="detail"][data-id="LON|NYC|BA|RewardFlights"]').click()
    expect(page.locator('#daily')).to_contain_text('Two singles')
    expect(page.locator('.days button:enabled')).to_have_count(1)
    page.click('[data-act="next"]')
    expect(page.locator('.days button:enabled')).to_have_count(1)
    page.locator('[data-act="trip"]').first.click()
    expect(page.locator('#tripForm [name="date"]')).to_have_value(other)
    expect(page.locator('#tripForm [name="back"]')).to_have_value(back)
    page.click('nav a[href="#flights"]')
    page.click('[data-act="watch"]')
    page.click('nav a[href="#alerts"]')
    page.reload(wait_until='networkidle')
    expect(page.locator('.watch')).to_contain_text('return')
    page.click('[data-act="openWatch"]')
    page.click('[data-act="dates"]')
    expect(page.locator('#picked button')).to_have_count(2)
    expect(page.locator('#dateForm [name="returnDate"]')).to_have_value(back)
    page.set_viewport_size(dict(width=390,height=844))
    page.screenshot(path=str(CACHE / 'specific-phone.png'))
    assert page.locator('#dialog').evaluate('el=>el.scrollWidth<=el.clientWidth')
    page.click(f'[data-remove="{other}"]')
    page.fill('#dateForm [name="returnDate"]','')
    page.click('#dateForm .primary')
    page.click('[data-act="dates"]')
    expect(page.locator('#picked button')).to_have_count(1)
    expect(page.locator('#dateForm [name="returnDate"]')).to_have_value('')
    page.click('#rangeMode')
    page.fill('#dateForm [name="from"]',other)
    page.click('#dateForm .primary')
    expect(page.locator('#dates')).to_contain_text('From')
    page.click('[data-act="dates"]')
    page.click('[data-act="anytime"]')
    expect(page.locator('#dates')).to_have_text('Any dates')
    expect(page.locator('#destination')).to_have_value('NYC')
    page.click('nav a[href="#alerts"]')
    page.click('[data-act="deleteWatch"]')
    page.set_viewport_size(dict(width=1440,height=970))
    page.click('nav a[href="#flights"]')
    page.click('.heading [data-act="reset"]')


def exercise(page, url):
    errors = []
    page.on("pageerror", lambda error: (print(error.stack),errors.append(str(error))))
    page.set_default_timeout(5000)
    page.goto(url, wait_until="networkidle")
    verify_prices(page)
    page.screenshot(path=str(CACHE / "desktop.png"))
    assert page.locator(".card").count() > 0, "Download a calendar with py app.py first"
    print("Routes", page.locator(".count").inner_text())
    verify_booking_links(page)
    page.select_option('#payment', 'cash')
    page.select_option('#sort', 'cash')
    expect(page.locator('.card .cost strong').first).to_contain_text('£')
    expect(page.locator('.card .booking a').first).to_contain_text('View fares')
    page.locator('.card [data-act="detail"]').first.click()
    expect(page.locator('#daily .booking a').first).to_be_visible()
    expect(page.locator('#daily [data-act="price"]')).to_have_count(0)
    page.click('[data-act="close"]')
    page.select_option('#payment', 'points')
    verify_dates(page)
    page.fill("#destination", "JFK")
    assert page.locator(".card").count()
    assert all("new york" in s.lower() for s in page.locator(".line h3").all_inner_texts())
    page.select_option("#cabin", "Business")
    assert set(page.locator(".chip").all_inner_texts()) == {"Business"}
    page.click('[data-act="watch"]')
    page.locator('[data-act="save"]').first.click()
    page.locator('[data-act="detail"]').first.click()
    expect(page.locator('#calendar')).to_be_visible()
    assert page.locator('#daily .dayrow').count() == page.locator('#daily .booking').count()
    page.screenshot(path=str(CACHE / "details.png"))
    page.locator('.days button:enabled').last.click()
    page.locator('[data-act="price"]').first.click()
    page.fill('[name="points"]', "25000")
    page.fill('[name="cash"]', "480")
    page.fill('[name="fees"]', "80")
    page.fill('#quoteForm [name="url"]', 'https://example.org/my-offer')
    expect(page.locator('#preview')).to_contain_text("1.60p")
    page.click("#quoteForm .primary")
    expect(page.locator(".deal .figure").first).to_contain_text("1.60p")
    expect(page.locator('.deal .booking a').first).to_have_attribute('href','https://example.org/my-offer')
    page.click('[data-act="deleteQuote"]')
    expect(page.locator("#bar")).to_be_hidden()
    print("Estimates",page.locator(".deal").count())
    page.screenshot(path=str(CACHE / "value.png"))
    if page.locator('[data-act="guide"]').count():
        page.locator('[data-act="guide"]').first.click()
        expect(page.locator('#daily')).to_be_visible()
        page.click('[data-act="close"]')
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
    expect(page.locator('.card .booking a').first).to_be_visible()
    page.click('nav a[href="#compare"]')
    expect(page.locator('#tripForm')).to_be_visible()
    expect(page.locator('.matchrow .booking a').first).to_be_visible()
    assert page.locator('.cashlist>div').count() == page.locator('.cashlist .booking').count()
    page.screenshot(path=str(CACHE / 'compare.png'))
    page.fill('#tripForm [name="back"]','')
    page.click('#tripForm button')
    expect(page.locator('#tools')).to_contain_text("One way")
    expect(page.locator('.matchup').first).to_be_visible()
    page.locator('.moneyform input').first.fill('500')
    page.locator('.moneyform button').first.click()
    expect(page.locator('.matchhead').first).to_contain_text("£500 entered by you")
    page.locator('[data-act="resetCash"]').first.click()
    page.select_option('#rankby','programme')
    page.fill('#tripForm [name="origin"]','XXX')
    page.click('#tripForm button')
    expect(page.locator('#results')).to_contain_text("No matching flights")
    page.fill('#tripForm [name="origin"]','LON')
    page.click('#tripForm button')
    page.fill('#budgetForm [name="maxAmex"]','7500')
    page.fill('#budgetForm [name="maxAvios"]','20000')
    page.select_option('#budgetForm select','both')
    page.click('#budgetForm .outline')
    expect(page.locator('.matchup .funding').first).to_contain_text('20,000 Avios + 7,500 Amex')
    expect(page.locator('.matchup .funding').first).to_contain_text('Low end only')
    page.screenshot(path=str(CACHE / 'mixed.png'),full_page=True)
    page.select_option('#budgetForm select','amexOnly')
    page.click('#budgetForm .primary')
    expect(page.locator('#results')).to_contain_text('No matching flights')
    page.select_option('#budgetForm select','mix')
    page.click('#budgetForm .primary')
    page.click('nav a[href="#flights"]')
    page.reload(wait_until='networkidle')
    expect(page.locator('#budgetForm [name="maxAvios"]')).to_have_value('20000')
    expect(page.locator('#filterCount')).to_have_text('2')
    page.click('.heading [data-act="reset"]')
    page.fill('#destination','JFK')
    page.select_option('#payment','points')
    expect(page.locator('.card .funding').first).to_contain_text('20,000 Avios + 7,500 Amex')
    page.locator('[data-act="detail"]').first.click()
    expect(page.locator('#daily')).to_contain_text('Transfer 7,500 Amex')
    page.click('[data-act="close"]')
    page.click('#budget [data-act="wallet"]')
    expect(page.locator('#walletForm details').first).to_have_attribute('open','')
    page.fill('[name="balance-virginatlantic"]','4500')
    page.click('#walletForm .primary')
    expect(page.locator('#budget')).to_contain_text('1 partner balance')
    page.click('[data-act="watch"]')
    page.click('nav a[href="#alerts"]')
    expect(page.locator('.watch').last).to_contain_text("My points budget")
    page.locator('[data-act="openWatch"]').last.click()
    expect(page.locator('#budgetForm')).to_have_class('applied')
    page.set_viewport_size(dict(width=390,height=844))
    page.screenshot(path=str(CACHE / "mixed-phone.png"))
    for name in ["flights","value","compare","alerts","saved"]:
        page.click(f'nav a[href="#{name}"]')
        expect(page.locator('nav a[aria-current="page"]')).to_have_attribute('href','#'+name)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), name
        if name == "compare":
            page.screenshot(path=str(CACHE / 'compare-phone.png'),full_page=True)
    page.click('nav a[href="#flights"]')
    page.click('#budget [data-act="clearBudget"]')
    page.click('.heading [data-act="reset"]')
    page.screenshot(path=str(CACHE / "phone.png"))
    page.select_option('#payment','points')
    page.click('[data-act="filters"]')
    page.select_option('[name="program"]','BA')
    page.select_option('[name="exact"]','yes')
    page.fill('[name="limit"]','27500')
    page.click('#filterForm .primary')
    expect(page.locator('.empty')).to_be_visible()
    assert not errors, errors
    print("Browser checks passed")


def verify_booking_hub(page, url):
    from datetime import datetime, timezone

    departure = date.today() + timedelta(days=45)
    base = departure.isoformat()
    earlier = (departure - timedelta(days=1)).isoformat()
    offers = []
    for label, day, price, bag, stops in [
        ("Winner", base, 180, True, 0),
        ("LowSticker", base, 175, False, 0),
        ("Connecting", base, 125, True, 1),
        ("Earlier", earlier, 140, True, 0),
    ]:
        offers.append(dict(origin="LHR", destination="JFK", date=day, returnDate=None,
                           cabin="Economy", currency="GBP", cash=price, travellers=2,
                           name="Example airline", provider="Skyscanner", seller=label,
                           sellerLink=True, url="https://seller.example/" + label,
                           checked=date.today().isoformat(),
                           fetched=int(datetime.now(timezone.utc).timestamp()),
                           checkedBagIncluded=bag, stops=stops, duration=350, departHour=9, refund="ALLOWED"))

    def feeds(route):
        payload = route.fetch().json()
        payload.update(offline=False, searchCash=["Skyscanner", "Google Flights"])
        route.fulfill(json=payload)

    requests=[]
    def search_results(route):
        query = route.request.post_data_json
        assert query["travellers"] == 2
        requests.append(query)
        if not query["cash"]:
            route.fulfill(json={"coverage": {"Example airline": "Published fares checked"}, "errors": [], "results": {}})
            return
        route.fulfill(json={"coverage": {"Example airline": "Published fares checked"}, "errors": [],
                           "results": {"Skyscanner": {"value": {"rows": [], "cash": offers},
                                                     "fetched": offers[0]["fetched"]}}})

    page.clock.install()
    page.route("**/api/data", feeds)
    page.route("**/api/compare", search_results)
    page.goto(url + "#compare", wait_until="networkidle")
    page.fill('#tripForm [name="origin"]','LHR')
    page.fill('#tripForm [name="destination"]','JFK')
    page.fill('#tripForm [name="date"]',base)
    page.fill('#tripForm [name="back"]','')
    page.select_option('#tripForm [name="payment"]','cash')
    page.fill('#tripForm [name="travellers"]','2')
    page.select_option('#tripForm [name="flex"]','1')
    page.click('.trip-options-panel summary')
    page.select_option('#tripForm [name="stops"]','0')
    page.select_option('#tripForm [name="time"]','1')
    page.select_option('#tripForm [name="rules"]','refund')
    page.fill('#tripForm [name="bags"]','40')
    page.fill('#tripForm [name="seatCost"]','15')
    page.click('#tripForm button[type="submit"]')
    expect(page.locator('.cashlist')).to_have_count(1)
    expect(page.locator('.cashlist')).to_contain_text('£210')
    expect(page.locator('.cashlist a')).to_have_attribute('href','https://seller.example/Winner')
    expect(page.locator('.fare-calendar button')).to_have_count(3)
    expect(page.locator(f'.fare-calendar [data-id="{earlier}"]')).to_contain_text('Lowest')
    page.locator(f'.fare-calendar [data-id="{earlier}"]').click()
    expect(page.locator('.cashlist a')).to_have_attribute('href','https://seller.example/Earlier')
    page.reload(wait_until="networkidle")
    expect(page.locator('#tripForm [name="travellers"]')).to_have_value('2')
    expect(page.locator(f'.fare-calendar [data-id="{earlier}"]')).to_have_attribute('aria-pressed','true')
    expect(page.locator('.cashlist a')).to_have_attribute('href','https://seller.example/Earlier')
    assert len(requests)==1 and requests[0]["cash"], "Reload should reuse unexpired checked prices"
    page.click('[data-act="fareWatch"]')
    page.fill('#fareWatchForm [name="target"]','175')
    page.click('#fareWatchForm .primary')
    page.click('nav a[href="#alerts"]')
    expect(page.locator('.watch')).to_contain_text('Match found')
    page.click('[data-act="checkFareWatch"]')
    expect(page.locator('.price-history summary')).to_contain_text('observation')
    page.set_viewport_size({"width":320,"height":844})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.screenshot(path=str(CACHE/"hub-phone.png"),full_page=True)
    with page.expect_response("**/api/compare") as response:
        page.clock.fast_forward("31:00")
    assert response.value.ok and requests[-1]["cash"] is False, "Background refresh should check public sources only"
    expect(page.locator('.cashlist a[href*="seller.example"]')).to_have_count(0)
    print("Booking hub checks passed")


def verify_refresh(page, url):
    from datetime import datetime, timezone

    day = (date.today() + timedelta(days=45)).isoformat()
    initial=page.request.get(url+"/api/data")
    assert initial.ok and initial.headers["cache-control"]=="no-store"
    base=initial.json()
    requests=[]
    price=270

    def handle_feed(route):
        requests.append(route.request.headers)
        entry=dict(origin="LHR", destination="SIN", date=day, returnDate=None, cabin="Economy",
                   currency="GBP", cash=price, program="american", name="Test Airline",
                   provider="Test Airline", url="https://example.org/tickets",
                   checked=date.today().isoformat())
        value={"rows": [], "cash": [entry], "pages": [], "links": []}
        fresh=dict(base, feeds={**base["feeds"],"test": {"value":value,
                   "fetched":int(datetime.now(timezone.utc).timestamp())+len(requests)}},
                   publishers={**base["publishers"],"test":{"name":"Test Airline","url":entry["url"]}})
        route.fulfill(json=fresh)

    page.clock.install()
    page.route("**/api/data",handle_feed)
    page.goto(url,wait_until="networkidle")
    page.select_option('#payment','cash')
    page.fill('#destination','SIN')
    test_card=page.locator('.card').filter(has_text="Test Airline")
    expect(test_card.locator('.cost')).to_contain_text("270")
    price=215
    page.clock.fast_forward("01:01")
    expect(test_card.locator('.cost')).to_contain_text("215")
    price=192
    page.get_by_role("button",name="Refresh sources").click()
    expect(test_card.locator('.cost')).to_contain_text("192")
    assert requests[-1].get("x-refresh")=="yes"
    price=188
    page.reload(wait_until="networkidle")
    expect(test_card.locator('.cost')).to_contain_text("188")
    expect(page.locator('#destination')).to_have_value('SIN')
    expect(page.locator('#payment')).to_have_value('cash')
    print("Refresh and reload checks passed")


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1",0),Quiet) as server, sync_playwright() as playwright:
        server.feeds = Feeds(offline=True)
        server.search = Search(server.feeds)
        Thread(target=server.serve_forever,daemon=True).start()
        browser=playwright.chromium.launch(channel="chrome",headless=True)
        try:
            url=f"http://127.0.0.1:{server.server_port}/"
            exercise(browser.new_page(viewport=dict(width=1440,height=970)),url)
            verify_booking_hub(browser.new_page(viewport=dict(width=1440,height=970)),url)
            verify_refresh(browser.new_page(viewport=dict(width=1440,height=970)),url)
        finally:
            browser.close()
            server.shutdown()
            server.search.pool.shutdown()
