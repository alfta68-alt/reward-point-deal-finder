# PointPilot · Reward Point Deal Finder

PointPilot runs locally and opens on a list of reward flights. Leave every search field blank to browse. Prices are in pounds, point values in pence, and the transfer catalogue is for **UK American Express Membership Rewards and British Airways Avios**.

## Start on Windows

Double-click **start.cmd**, or use PowerShell.

```powershell
Set-Location 'C:\Programming\python\Vibecoded\reward-point-deal-finder'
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
| [Virgin Atlantic](https://flights.virginatlantic.com/en-gb/points-flight-deals), [TAP Miles&Go](https://www.flytap.com/en_pt/miles-flights), [Air Canada Aeroplan](https://www.aircanada.com/en-ca/flights-from-london-uk) | Publicly advertised award and cash offers with dates, route, cabin, points and any fees shown. | Selected markets and pages. Advertised prices and market eligibility can change. The app converts currencies through [Frankfurter](https://frankfurter.dev/). A missing rate leaves fees unknown and excludes that cash comparison. |
| [American](https://www.aa.com/en-gb/flights-from-london), [Aer Lingus](https://www.aerlingus.com/en-gb/flights-from-london), [Cathay](https://flights.cathaypacific.com/destinations/en_GB/flights-from-london), [Air India](https://www.airindia.com/en-in/book-flights/flights-from-london), [Ethiopian](https://www.ethiopianairlines.com/en-gb/), [Air New Zealand](https://www.airnewzealand.co.uk/flights/en-gb/flights-from-london-to-auckland) | Additional public fare pages for cash comparisons. | Availability varies by route and website. Air India was unavailable during the December 2026 test. Each-way prices shown on a return offer are excluded from value calculations. |
| [Award Travel Finder](https://awardtravelfinder.com/docs/api/offers) | Dated UK transfer bonuses from Amex and Avios. | Only reported promotions with an expiry date. Targeted or unlisted offers can be missing. |
| [Seats.aero](https://developers.seats.aero/reference/get-availability) and [Rooms.aero](https://developers.seats.aero/reference/rooms-get-availability) | Optional airline award summaries and hotel comparisons. | Your authorised API access, provider coverage and page budget apply. |
| Your quotes and CSV | Add any programme or route you have checked yourself. | Accuracy and refresh are up to the source you used. |

**Availability is a snapshot.** No connected source covers every organisation or every bookable flight. Dates may have sold out since observation. A transfer relationship does not imply a seat or hotel night is available. Confirm exact airports, flight times, taxes, cabin, passenger count, eligibility, transfer delays and final pricing with the programme. The app does not book anything or transfer points.

## Flights

Use the payment menu above the results to choose **Cash or points**, **Cash only** or **Points only**. Cash fares show the GBP price for a one-way or return ticket. For each airport pair, cabin and set of travel dates, Flights shows the cheapest complete fare in the downloaded feeds. Route, date, cabin and trip-type filters apply to both. Points limits and balances apply to reward fares.

Cash fares in Flights come from the public airline feeds. In **Cash only**, choose **Search cash by date** to carry your route filters into Compare and check exact dates across your configured cash providers. Click **View fares** to open the airline’s listing. Prices reflect the latest available snapshot. Check the current price and included baggage on the airline’s site.

The sort menu includes **Lowest cost (cash only)** for tickets paid entirely in cash, **Lowest points cost** for the nominal number of points required, and **Lowest cash incl. points bookings** for the actual cash component of cash and reward fares. With the last sort, an award for 20,000 points plus £40 ranks by £40, with the points still shown. Offers with a missing price in the chosen measure follow priced offers.

1. Enter a city, country, or three-letter code in **From** or **To**. For example, use `Japan`, `Tokyo` or `HND`. When the feed groups airports, an airport search can return its wider metro area. The two-arrow button reverses a search.
2. Open **Travel dates** and choose **Date range** or **Specific dates**. Choose **Any dates** to browse all departures. **Cabin** restricts the dates and prices displayed.
3. **Filters** adds programme, one-way or return, points currency and a price in the booking programme’s units. Choose **Up to** for a ceiling or **Exactly** for a fixed award price. A ceiling includes the lowest band of a guide. Exact matches require a quoted price. Entering an amount hides unpriced options. **Clear** resets the flight filters. The points budget has its own **Turn off** control.
4. Switch between cards and list view. Sort by featured destinations, earliest date, lowest points, most dates or destination. Lowest points compares nominal programme units. Choose a trip type and currency first for closer comparisons. **Show more routes** reveals the next set.
5. Open a card to browse months and select a highlighted date. Only the marked dates have a reported cabin. The first and last dates describe the range. Return offers show the inbound date beside each cabin. **Compare flights** opens that itinerary in Compare. **Add quote** opens a form for prices and an optional HTTPS offer link.

### Open the airline or ticket seller

Booking links open in a new tab so your filters and results stay in place. The link on a **Flights** or **Saved** card uses its displayed fare. Open the card and select a day for the links belonging to each cabin and itinerary. **Compare** and **Best value** also include links beside individual offers.

- **Book with** opens the airline or points programme that issues the ticket. You may need to sign in, choose points instead of cash, and re-enter the airports, dates and cabin. For British Airways you can also open its [Reward Flight Finder](https://www.britishairways.com/travel/flightfinderhome/public/en_gb).
- **Virgin reward seats** opens the [Virgin Atlantic calendar](https://www.virginatlantic.com/reward-flight-finder) for the advertised route and month. **Return seats** opens the reverse route in the return month. Select the exact day and check the price in the desired cabin.
- **View listing** or **View fares** opens the airline page where the fare was found. Some pages list several offers. Two singles can have separate links. **Search Google Flights** opens a cash search, where you can choose a seller.
- **Open offer** uses the link saved in your quote or the `url` column of `awards.local.csv`. Include that URL when adding a custom programme. If no award site is known, **Search cash fares** only checks cash options.

PointPilot cannot reserve seats. Confirm the route, final price, taxes and availability on the seller's site before transferring points or paying.

A route listing groups a directional airport or metro pair, programme and provider. The same journey can appear under multiple programmes. The count measures listings, not individual seats. Featured order is a curated mix of destinations, then routes with more reported dates.

**Guide from** means an estimated one-way London-origin price for selected BA routes. The [BA award chart](https://awardtravelfinder.com/award-charts/british-airways/) provides off-peak and peak bands. The displayed date may cost more, and other Avios and cash combinations may exist. Unpriced entries stay visible by default.

### Pick travel dates

- **Date range** includes both endpoints. Leave either date blank for an open-ended search.
- **Specific dates** opens a calendar. Select one departure or several alternatives, including days in different months. Use the arrows or month field to navigate. Tap a day again or remove its date below the calendar to deselect it. Only the days you pick are searched.
- **Return on** is optional. For example, pick 4 and 7 April and enter 14 April as the return. The app checks 4–14 April and 7–14 April. The return must follow every departure. Leave it empty to match any trip departing on your selected days. If you selected **One way** in **Filters**, change that setting to enable returns.
- Green dots mark departures matching the current filters and points budget. With a return date, the app looks for published returns or two matching one-way legs and checks the total points cost. It uses the same pairing rules as **Compare**. A date without a dot can still be selected for **Track search**.
- Choose **Apply** to update Flights. **Cancel** keeps your previous selection. **Any dates** removes only the date restrictions. **Track search** saves your exact selection in Alerts. Open a result and choose **Compare flights** to check prices for that itinerary.

## Find trips for your points

1. Enter your spending limits in **Points budget**. Compare applies the budget to the whole party. Flights and Best value show per-traveller prices. Blank amounts count as zero once you apply the budget. Leave cities blank on Flights for destination ideas.
2. Choose **Mix · Avios first** to spend existing programme points and transfer the smallest necessary Amex block. **Mix · Amex first** preserves existing programme points where possible. **Require Amex + Avios** only shows options using both currencies. **Amex only** and **Avios only** each restrict spending to one currency.
3. Choose **Add partner points** to enter other balances, such as Virgin Points, Aeroplan or Hilton Honors. A mix can use your existing points in the booking programme plus an eligible Amex top-up. Count Avios across linked clubs once. The calculator keeps unrelated currencies separate.
4. Select **Apply budget** or **Update budget**. Open a flight date for the transfer route, expected points received and remaining budget. **Best value** ranks the matching offers with a cash comparison. **Compare** checks the whole itinerary, including both legs of a return. Each suggestion uses the starting balances independently.
5. **Turn off** restores unpriced and over-budget options while keeping the amounts for next time. **Saved** always shows all bookmarks. Amounts and preferences persist in this browser.

For example, at a 1-to-1 transfer rate, a 27,500 Avios award can use **20,000 Avios and 7,500 Amex points**. If the price is 27,200 and the smallest suitable transfer is 7,500, you use 19,700 existing Avios and retain 300 Avios. An unrelated 12,000 Virgin Points award could instead use 4,500 existing Virgin Points and 7,500 Amex. Cash charges are always extra.

Guide ranges use the lowest price to filter. **Low end only** means the upper price exceeds the budget. Check the actual price before transferring. Plans include transfer minimums, increments and reported bonuses. An indirect Avios route assumes the required linked accounts and eligible transfers. Check any caps, transfer delays and terms. The app cannot see account restrictions, personalised promotions or vouchers.

## Compare flights for set dates

1. Select **Compare** or open **Compare flights** on a calendar day. The initial example looks for a London–New York economy return. Set departure, optional return and cabin. A blank return searches one way. You can leave either place blank to compare existing data across routes.
2. Set **Payment** and the number of **Travellers**. With three-letter airport or city codes, cash searches automatically check every configured cash API as well as the public airline pages. **Route search coverage** shows published results, provider results, missing sources and partial responses. Public route checks are cached for five minutes and successful paid API searches for 30 minutes. Coverage is limited to these sources.
3. The results group nearby airports by city where supported. Choose **Exact airports only** to require matching airport codes. Open **Stops, times, fare rules and extras** to filter by stops, duration per direction, local outbound time, or permitted changes or refunds. These filters rely on information supplied with each fare. Some advertised fares and award feeds only supply route-level availability.
4. Compare shows the cash fares and reward prices for the same travel dates, direction and cabin. It pairs two one-way rewards only when both directions are available on the specified dates with reversed airport codes, the same source and programme. A BA return guide doubles the London one-way estimates. A guide stays labelled and cannot win a best-value badge.
5. Only the cheapest eligible cash fare and its matching link are shown per route and date combination. Compare excludes advertised each-way prices and puts a quoted group price ahead of extrapolated prices for the same group. **Cash only** hides awards. Use **Flexible dates** to check up to two days either side, shifting the departure and return together. Select a day in the price calendar to see its results.
6. Cash, points and fees in Compare cover the whole party. If only an advertised per-person price is available, a multi-traveller cash total is estimated. Award availability can be limited by seat count. Enter per-traveller allowances for checked baggage and seat selection to estimate the full total. The calculator uses reported baggage amounts or inclusions when available. Confirm extras with the seller.
7. Sort by cash price, points, cash paid including award fees, or pence per programme or Amex point. To use a cash price you found yourself, enter the total for the party. The override lasts until you reload. The all-Amex cost assumes a full transfer from zero programme points. The budget breakdown shows the proposed mix.

## Best value

- **Recent quotes** includes complete flight quotes and hotel comparisons checked within the last seven days, excluding past travel. A published award can use a competing cash fare with identical airport codes, dates and cabin. The latest Compare scan contributes while its results are current. Use the type menu for flights, hotels or route estimates.
- **Add quote** records a personal comparison. Enter a route or hotel, date, programme, cabin or room, cash cost, points required and award fees. Use the same passengers, fare conditions and trip length on both sides. Enter zero only when there really are no fees. The form previews the calculation. Choose **Remove** to delete a quote.
- **Pence per point** equals `100 × (cash fare in GBP − cash paid with the award in GBP) ÷ programme points`. For instance, £480 cash against 25,000 points plus £80 yields **1.60p**. Negative values mean the award charges exceed the cash price. Hotel comparisons with unknown award fees are explicitly marked gross. Values are per redeemed point. The Amex equivalent rounds up for transfer minimums and increments.
- For personal flight quotes, enter the origin and destination codes and any return date to include them in **Compare**. A title alone is sufficient for **Best value**.
- **Estimated flight values** are separate. The public scrapers can pair an advertised reward with the lowest observed cash fare on different dates for the same programme, route, trip type and cabin. Both sets of dates are shown. BA uses reported outbound and inbound dates seven days apart, doubles the one-way guide and compares with [BA business](https://www.britishairways.com/travel/low-price-finder/public/en_gb?cabin=J) or [economy](https://www.britishairways.com/travel/low-price-finder/public/en_gb?numNights=1&region=EUK) route benchmarks observed 12 December 2026. These static benchmarks do not update on refresh. Ranges rank by their lower value. Use dates and fares you have verified to compare actual offers.

## Alerts, transfers and saved routes

Select **Track this trip** in Compare to set a target cash total or watch for available rewards. The Alerts tab shows the latest match and its time. Downloaded feeds are checked while the app is open. **Check trip** runs another search with the configured providers. Compare keeps a local price history of up to 20 observations for the same dates, party and filters.

**Track search** saves the current filters, even if there are no results yet. **Track route** follows a route and programme across cabins and dates. The Alerts badge counts searches with matches plus active UK bonuses. Select the match count to reopen a search, or use × to remove it. These are in-app alerts. Checks run while the page is open, with no emails, push notifications or background service after closing.

**Best conversions** lets you choose Amex UK or British Airways Avios, type a balance and filter by partner type. The calculator rounds down to a valid transfer block, shows points left over and applies the largest matching reported bonus. The value ranking uses the estimated value received divided by the source points actually transferred. Published promotions may have caps or eligibility rules that the model does not know. Read the linked terms before relying on a bonus.

**My points** stores optional balances and lets you change the assumed pence per partner point. The starting values are editable planning assumptions. A large number of hotel points can be worth less than a smaller number of miles. Searches tracked with a budget use your latest saved amounts and spending preference. Reopening a tracked search also restores whether it uses the budget.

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

The app binds only to the local computer. A page reload checks the server immediately and restores your Flights filters or last Compare search in the same browser tab. The open page checks for updates every minute and when you return to it after a minute away. The server checks the public calendar every five minutes, public airline feeds every ten minutes, transfer bonuses every 15 minutes, FX every 12 hours and optional bulk inventory every six hours. Click the timestamp or **Data sources** to see when each download succeeded. The refresh arrow requests an earlier public refresh, subject to a five-minute interval for airline feeds and one minute for the other public sources. Failed public checks retry after two minutes, or ten minutes for access and rate-limit responses. Offline mode uses local snapshots.

Open Compare searches recheck their public route pages every five minutes. Explicit Compare submissions and **Check trip** can use the configured paid APIs. Browser reloads reuse paid results for up to 30 minutes without making a new paid request. Expired search results drop out of the comparison.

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

The optional [Seats.aero cached search](https://developers.seats.aero/reference/cached-search) checkbox in **Compare** uses the configured flight programmes and requires airport codes. Each uncached query uses one request per leg, up to 1,000 results per direction. A truncated response is flagged. The normal flight filters only operate on downloaded data.

Hotel rates with a cash comparison appear in Best value. Hilton and Marriott are the Amex UK hotel partners covered by this optional feed. For Accor and Radisson use a personal quote or CSV. Transfer comparisons for all four are available without a key.

### Optional same-date cash prices

Set `SERPAPI_KEY` for [Google Flights via SerpApi](https://serpapi.com/google-flights-api) and `SKYSCANNER_API_KEY` for [Skyscanner Flights Live Prices](https://developers.skyscanner.net/docs/flights-live-prices/quick-start) if you have approved partner access. Compare uses every configured cash provider when you enter three-letter codes and choose a payment option that includes cash. Searches send the party size, dates, codes and cabin. Each uncached date uses one search per configured provider, up to five with flexible dates. Airline page scans work without API keys. Your points balances stay in the browser.

Skyscanner offers with a single seller link open the seller’s page for that itinerary. Google Flights results open its search page. Public fares usually link to an airline listing. Check the seller’s current price and booking conditions.

After a public refresh, the separate command below checks cash prices for a limited number of published Virgin, TAP and Air Canada returns. This command also uses search credits and never runs automatically.

```powershell
$env:SERPAPI_KEY = Read-Host 'Enter your SerpApi key'
py cash_quotes.py --limit 5
```

Refresh PointPilot afterwards. Results last 24 hours. The lowest matching airline fare for one adult on those dates can differ in flight number, baggage, routing or ticket conditions. Verify it before acting.

### Add your own data

Create `awards.local.csv` beside `app.py` in UTF-8, using the header below. Refresh after editing. The following rows illustrate the format only. Replace all dates and numbers with your own observations.

```csv
kind,program,origin,destination,date,cabin,points,fees_gbp,cash_gbp,checked,operator,hotel,url,return_date
flight,BA,LHR,JFK,2027-04-15,Business,88000,249.50,1450,2026-12-12,BA,,https://www.britishairways.com/,2027-04-22
hotel,marriott,,Paris,2027-04-15,Standard,45000,15,310,2026-12-12,,Example hotel,https://www.marriott.com/,
```

Use ISO dates, three-letter airport codes, positive whole points, and decimal GBP prices without currency symbols. Flight cabin names are Economy, Premium Economy, Business or First. Use one row per award. Omit `return_date` or leave it blank for one way. For returns supply the total points, cash and fees for the entire trip. Unknown cash and fees can be blank. Flight value calculations require both amounts. Use a partner ID from `web/catalog.js` or `feeds.py` for automatic conversion estimates. A custom programme name also works. Hotels require a hotel name. Keep external links on HTTPS.

## Tests and attribution

Run `py -m unittest -v` for the offline Python tests. The separate browser checks use Chrome, Playwright for Python and a downloaded calendar with London–New York economy and business awards. Run `py -m pip install playwright` in a test environment and then `py browser_test.py`. It checks discovery, fixed prices, mixed budgets, transfers, dated comparisons, personal quotes, saved routes, alerts and mobile layouts in an isolated browser. Screenshots stay in `.cache`.

Contains data from [RewardFlights](https://github.com/intUnderflow/rewardflights), made available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Individual contents are under [DbCL 1.0](https://opendatacommons.org/licenses/dbcl/1-0/). The downloaded databases are separate from the source code. Respect provider terms and the share-alike requirements when redistributing adapted data. The [Inter font](https://fonts.google.com/specimen/Inter) uses the [SIL Open Font License](web/OFL.txt). [Destination photo credits](PHOTOS.md) list the original Unsplash pages.
