# PointPilot · Reward Point Deal Finder

PointPilot runs locally and opens on a list of reward flights. Leave every search field blank to browse. Prices are in pounds, point values in pence, and the transfer catalogue is for **UK American Express Membership Rewards and British Airways Avios**.

## Start on Windows

Double-click **start.cmd**, or use PowerShell.

```powershell
Set-Location 'C:\Programming\python\reward-point-deal-finder'
py app.py
```

The app opens at [http://127.0.0.1:8765](http://127.0.0.1:8765). Keep the terminal open. Press **Ctrl+C** there to stop the server. The app uses the Python 3.10+ standard library and a modern browser. No package installation or account is needed for the public feeds. The first run needs internet access.

- `py app.py --no-browser` starts the local server without opening a window.
- `py app.py --offline` uses the saved feed cache and local import file.
- `py app.py --port 8766` selects another port if 8765 is busy. Browser data is separate on each port.

## What the results cover

| Source | What you can see | Limit |
| --- | --- | --- |
| [RewardFlights](https://github.com/intUnderflow/rewardflights.lucy.sh-data) | All future route, date and cabin combinations in the public calendar. British Airways was present during testing. | Metro areas, often covering several airports. No confirmed individual flight numbers, point quotes or seat counts. |
| [Virgin Atlantic](https://flights.virginatlantic.com/en-gb/points-flight-deals) | Advertised UK return reward fares, both dates, cabin, Virgin Points and fees. Also scans the [UK deals](https://flights.virginatlantic.com/en-gb/), [Premium](https://flights.virginatlantic.com/en-gb/premium-flight-deals) and [Upper Class](https://flights.virginatlantic.com/en-gb/upper-class-flight-deals) pages. | Selected public offers. The airline can change the fares or page format. |
| [TAP Miles&Go](https://www.flytap.com/en_pt/miles-flights) | Selected return award deals from the Portuguese market. | Fees use the latest available [Frankfurter](https://frankfurter.dev/) exchange rate. A missing rate leaves GBP fees unknown. |
| [Award Travel Finder](https://awardtravelfinder.com/docs/api/offers) | Dated UK transfer bonuses from Amex and Avios. | Only reported promotions with an expiry date. Targeted or unlisted offers can be missing. |
| [Seats.aero](https://developers.seats.aero/reference/get-availability) and [Rooms.aero](https://developers.seats.aero/reference/rooms-get-availability) | Optional airline award summaries and hotel comparisons. | Your authorised API access, provider coverage and page budget apply. |
| Your quotes and CSV | Add any programme or route you have checked yourself. | Accuracy and refresh are up to the source you used. |

**Availability is a snapshot.** No connected source covers every organisation or every bookable flight. Dates may have sold out since observation. A transfer relationship does not imply a seat or hotel night is available. Confirm exact airports, flight times, taxes, cabin, passenger count, eligibility, transfer delays and final pricing with the programme. The app does not book anything or transfer points.

## Flights

1. Enter a city, country, or three-letter code in **From** or **To**. For example, use `Japan`, `Tokyo` or `HND`. When the feed groups airports, an airport search can return its wider metro area. The two-arrow button reverses a search.
2. **Travel dates** limits the outbound departure date, including both ends of the range. Either end may stay empty. **Cabin** restricts the actual dates and prices displayed.
3. **Filters** adds programme, one-way or return, points currency and maximum programme points. Amex UK includes Avios reached via BA. A points ceiling excludes unknown prices and uses the lowest band of a guide. Use **Clear** to see all results again.
4. Switch between cards and list view. Sort by featured destinations, earliest date, lowest points, most dates or destination. Lowest points compares nominal programme units. Choose a trip type and currency first for closer comparisons. **Show more routes** reveals the next set.
5. Open a card to browse months and select a highlighted date. Only the marked dates have a reported cabin. The first and last dates on a card describe the range, not continuous availability. Return offers show the inbound date beside each cabin. **Compare** opens a quote form. **Check programme** opens the source or programme website.

A route listing groups a directional airport or metro pair, programme and provider. The same journey can appear under multiple programmes. The count measures listings, not individual seats. Featured order is a curated mix of destinations, then routes with more reported dates.

**Guide from** means an estimated one-way London-origin price for selected BA routes. The [BA award chart](https://awardtravelfinder.com/award-charts/british-airways/) provides off-peak and peak bands. The displayed date may cost more, and other Avios and cash combinations may exist. Unpriced entries stay visible by default.

## Best value

- **Recent quotes** includes complete flight quotes and hotel comparisons checked within the last seven days, excluding past travel. Use the type menu for flights, hotels or route estimates.
- **Add quote** records a personal comparison. Enter a route or hotel, date, programme, cabin or room, cash cost, points required and award fees. Use the same passengers, fare conditions and trip length on both sides. Enter zero only when there really are no fees. The form previews the calculation. Choose **Remove** to delete a quote.
- **Pence per point** equals `100 × (cash fare in GBP − cash paid with the award in GBP) ÷ programme points`. For instance, £480 cash against 25,000 points plus £80 yields **1.60p**. Negative values mean the award charges exceed the cash price. Hotel comparisons with unknown award fees are explicitly marked gross. Values are per redeemed point. The Amex equivalent rounds up for transfer minimums and increments.
- **Estimated return values** are shown separately. Virgin pairs its advertised reward with the lowest observed return cash fare on the same route and cabin, showing the different dates. A same-date pair instead qualifies for Recent quotes. BA uses the first reported outbound and inbound dates seven days apart, doubles the one-way guide, and compares with [BA business](https://www.britishairways.com/travel/low-price-finder/public/en_gb?cabin=J) or [economy](https://www.britishairways.com/travel/low-price-finder/public/en_gb?numNights=1&region=EUK) route benchmarks observed 12 December 2026. These static benchmarks do not update on refresh. Ranges rank by their lower value. Use dates and fares you have verified to compare actual offers.

## Alerts, transfers and saved routes

**Track search** saves the current filters, even if there are no results yet. **Track route** follows a route and programme across cabins and dates. The Alerts badge counts searches with matches plus active UK bonuses. Select the match count to reopen a search, or use × to remove it. These are in-app alerts. Checks run while the page is open, with no emails, push notifications or background service after closing.

**Best conversions** lets you choose Amex UK or British Airways Avios, type a balance and filter by partner type. The calculator rounds down to a valid transfer block, shows points left over and applies the largest matching reported bonus. The value ranking uses the estimated value received divided by the source points actually transferred. Published promotions may have caps or eligibility rules that the model does not know. Read the linked terms before relying on a bonus.

**My points** stores optional balances and lets you change the assumed pence per partner point. The starting values are editable planning assumptions. A large number of hotel points can be worth less than a smaller number of miles. An affordability hint checks a single balance at the displayed price. It does not combine balances, apply vouchers or read accounts.

The base catalogue was reviewed on 12 December 2026 against [Amex UK](https://www.americanexpress.com/en-gb/rewards/membership-rewards/travel/all), [Points or Cash](https://pointsorcash.app/programs/amex-uk), [BA’s linked Avios programmes](https://www.britishairways.com/content/the-british-airways-club/avios/combine-avios) and [Nectar](https://www.britishairways.com/nectar/). Base rates and times are maintained in `web/catalog.js`. Bonus dates and percentages refresh separately.

| Source | Partners | Source → partner |
| --- | --- | --- |
| Amex UK | British Airways Club, Cathay Asia Miles, Delta SkyMiles, Flying Blue, Iberia Club, Qantas Frequent Flyer, Qatar Airways Privilege Club, SAS EuroBonus, Virgin Atlantic Flying Club | 1 → 1 |
| Amex UK | Emirates Skywards | 2 → 1 |
| Amex UK | Singapore KrisFlyer | 3 → 2 |
| Amex UK | ALL Accor | 3 → 1 |
| Amex UK | Hilton Honors | 1 → 2 |
| Amex UK | Marriott Bonvoy | 2 → 3 |
| Amex UK | Radisson Rewards | 1 → 3 |
| Amex UK | Club Eurostar, Nectar | 15 → 1 and 1 → 1 respectively |
| British Airways Avios | Aer Lingus AerClub, Finnair Plus, Iberia Club, Loganair Loyalty, Qatar Airways Privilege Club, Vueling Club | 1 → 1 between eligible linked accounts |
| British Airways Avios | Nectar | 400 → 400 |

The bookmark icon saves a route to **Saved**. Click it again to remove it. A temporarily unavailable bookmark stays in the list so you can remove it or wait for it to return.

## Refresh and privacy

The app binds only to the local computer. Click the timestamp or **Data sources** to see feed status and limits. Use the refresh arrow to retry. The page polls every 15 minutes. Calendar, published offers and bonuses normally refresh hourly, FX every 12 hours and optional inventory every six hours. Manual refresh waits at least 15 minutes between airline-page and optional inventory requests, and one minute for other sources. Offline mode never refreshes feeds.

A failed refresh preserves the last successful cache. Calendar snapshots over 48 hours old trigger a warning. A feed timestamp does not prove each individual seat was checked that recently. Advertised airline feeds cached for over 48 hours and bonus feeds over 24 hours are excluded. If an airline changes its page, its offers may disappear until the parser is updated.

Balances, quotes, tracked searches and saved routes use the browser’s local storage. Clear site data for the app to reset them. Expired quotes stop appearing in rankings. The server stores feeds in `.cache`, ignored by Git. Imported CSV data stays on this computer. API keys are read from environment variables. Do not put keys, account numbers or passenger data in the repository.

## Optional connections

### Airline and hotel inventory

Use your own eligible [Seats.aero partner key](https://developers.seats.aero/reference/getting-started-p) under the provider’s terms. The same key can access [Rooms.aero](https://developers.seats.aero/reference/rooms-getting-started). In PowerShell, set the variables for this session before starting the server. The example narrows the scan to conserve API quota.

```powershell
$env:SEATS_AERO_KEY = Read-Host 'Enter your personal provider key'
$env:FLIGHT_PROGRAMS = 'virginatlantic,flyingblue,qatar,finnair,delta,emirates,qantas,eurobonus,singapore'
$env:HOTEL_PROGRAMS = 'hilton,marriott'
$env:AWARD_PAGES = '1'
py app.py
```

If the lists are omitted, a configured key enables all 26 flight sources and five hotel sources in `feeds.py`. The default is one page per programme, up to 1,000 flight summaries or 500 one-night hotel entries each. This can use 31 requests per refresh. Increase `AWARD_PAGES` from 1 to 10 only within your quota. Pagination is bounded. Data sources shows truncated programmes. Neither a full worldwide scan nor a new live airline search runs when you filter.

Hotel rates with a cash comparison appear in Best value. Hilton and Marriott are the Amex UK hotel partners covered by this optional feed. For Accor and Radisson use a personal quote or CSV. Transfer comparisons for all four are available without a key.

### Optional same-date cash prices

After a public refresh, run this separate command to check cash prices for upcoming Virgin and TAP returns through [SerpApi Google Flights](https://serpapi.com/google-flights-api). It sends the published airports, cabin, airline and travel dates to SerpApi. Each query may use paid search credits. The command requires a limit and never runs automatically.

```powershell
$env:SERPAPI_KEY = Read-Host 'Enter your SerpApi key'
py cash_quotes.py --limit 5
```

Refresh PointPilot afterwards. Results last 24 hours. The lowest matching airline fare for one adult on those dates can differ in flight number, baggage, routing or ticket conditions. Verify it before acting.

### Add your own data

Create `awards.local.csv` beside `app.py` in UTF-8, using the header below. Refresh after editing. The following rows illustrate the format only. Replace all dates and numbers with your own observations.

```csv
kind,program,origin,destination,date,cabin,points,fees_gbp,cash_gbp,checked,operator,hotel,url
flight,BA,LHR,JFK,2027-04-15,Business,88000,249.50,1450,2026-12-12,BA,,https://www.britishairways.com/
hotel,marriott,,Paris,2027-04-15,Standard,45000,15,310,2026-12-12,,Example hotel,https://www.marriott.com/
```

Use ISO dates, three-letter airport codes, positive whole points, and decimal GBP prices without currency symbols. Flight cabin names are Economy, Premium Economy, Business or First. Use one row per award. Unknown cash and fees can be blank. Flight comparisons require both amounts. Use a partner ID from `web/catalog.js` or `feeds.py` for automatic conversion estimates. A custom programme name also works. Hotels require a hotel name. Keep external links on HTTPS.

## Tests and attribution

Run `py -m unittest -v` for the offline Python tests. The separate browser smoke test uses an existing Chrome installation, Playwright for Python and a downloaded calendar with a New York business-class award. Run `py -m pip install playwright` in a test environment and then `py browser_test.py`. It checks discovery, date and point filters, quotes, saved routes, alerts, conversions and mobile overflow in an isolated browser. Screenshots stay in `.cache`.

Contains data from [RewardFlights](https://github.com/intUnderflow/rewardflights), made available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Individual contents are under [DbCL 1.0](https://opendatacommons.org/licenses/dbcl/1-0/). The downloaded databases are separate from the source code. Respect provider terms and the share-alike requirements when redistributing adapted data. The [Inter font](https://fonts.google.com/specimen/Inter) uses the [SIL Open Font License](web/OFL.txt). [Destination photo credits](PHOTOS.md) list the original Unsplash pages.
