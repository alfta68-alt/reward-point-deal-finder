# PointPilot · Reward Point Deal Finder

PointPilot runs locally and shows checked cash and reward flights from configured providers. Prices are in pounds, point values in pence, and the transfer catalogue is for **UK American Express Membership Rewards and British Airways Avios**.

## Start on Windows

Double-click **start.cmd** in the project folder. If PointPilot is already running, the launcher opens it in your browser. A Desktop shortcut can target the project’s **start.cmd** and use **web\pointpilot.ico** as its icon. You can also start it from PowerShell.

```powershell
Set-Location 'C:\Programming\python\Vibecoded\reward-point-deal-finder'
py app.py
```

The app opens at [http://127.0.0.1:8765](http://127.0.0.1:8765). Keep the terminal open. Press **Ctrl+C** there to stop the server. The app uses the Python 3.10+ standard library and a modern browser. Airline-published offers are available on startup. Connect a provider for live flight searches.

- `py app.py --no-browser` starts the local server without opening a window.
- `py app.py --offline` uses local reference data and any unexpired results already in the browser tab.
- `py app.py --port 8766` selects another port if 8765 is busy. Browser data is separate on each port.

## Flight listings

Flights displays current, dated cash and reward offers from airline websites and your latest provider search. Cards sourced from airlines show **Airline-published offer** and link to the original offer. They show a published price, with live availability checked on the airline’s site.

Select **Live verified only** to require flight numbers, a provider price, and a check within the last 30 minutes. Verified cash returns include flight numbers in both directions, and verified rewards require enough seats for the party. Compare and Best value use this verification standard. Route-only calendars, guide prices, personal quotes and local CSV entries do not feed flight listings.

On **Flights**, either location can be a city, country, continent or airport code. Enter **London** in From and **Europe** in To to browse London departures to European destinations. Enter **United Kingdom** or **UK** in From to include departures across the country. Use **Search by date** to carry both locations into Compare. Continental groupings use the general UN geographic regions. [UN M49 methodology](https://unstats.un.org/unsd/methodology/m49/overview/)

**Travel dates** supports a range or individual departure days across months. An optional return date limits the results to matching trips. Open a flight to see its flight numbers, check time and booking link. Booking links open in a new tab.

## Find trips for your points

1. Enter your spending limits in **Points budget**. Compare applies the budget to the whole party. Flights and Best value show per-traveller prices. Blank amounts count as zero once you apply the budget. Leave cities blank on Flights for destination ideas.
2. Choose **Mix · Avios first** to spend existing programme points and transfer the smallest necessary Amex block. **Mix · Amex first** preserves existing programme points where possible. **Require Amex + Avios** only shows options using both currencies. **Amex only** and **Avios only** each restrict spending to one currency.
3. Choose **Add partner points** to enter other balances, such as Virgin Points, Aeroplan or Hilton Honors. A mix can use your existing points in the booking programme plus an eligible Amex top-up. Count Avios across linked clubs once. The calculator keeps unrelated currencies separate.
4. Select **Apply budget** or **Update budget**. Open a flight date for the transfer route, expected points received and remaining budget. **Best value** ranks the matching offers with a cash comparison. **Compare** checks the whole itinerary, including both legs of a return. Each suggestion uses the starting balances independently.
5. **Turn off** restores unpriced and over-budget options while keeping the amounts for next time. **Saved** always shows all bookmarks. Amounts and preferences persist in this browser.

For example, at a 1-to-1 transfer rate, a 27,500 Avios award can use **20,000 Avios and 7,500 Amex points**. If the price is 27,200 and the smallest suitable transfer is 7,500, you use 19,700 existing Avios and retain 300 Avios. An unrelated 12,000 Virgin Points award could instead use 4,500 existing Virgin Points and 7,500 Amex. Cash charges are always extra.

Check the actual price before transferring. Plans include transfer minimums, increments and reported bonuses. An indirect Avios route assumes the required linked accounts and eligible transfers. Check any caps, transfer delays and terms. The app cannot see account restrictions, personalised promotions or vouchers.

## Compare flights for set dates

1. Enter a city, country, continent or airport code and choose travel dates, cabin and party size. Leave the return date blank for a one-way search. Select **Compare** to query the configured providers. Country and continent searches prioritise cities with the most routes in the airport directory. Google Flights and Seats.aero check up to 12 airports per side, and Skyscanner checks up to four city or airport pairs. **Route search coverage** reports these limits. Enter airport codes when using **Exact airports only**.
2. Choose **Cash only**, **Points only** or **Cash or points**. Cash listings show the cheapest qualifying checked price for each route and date combination. With **Flexible dates**, pick a day from the cards to see that day's results.
3. Use the additional filters for stops, journey duration, departure times and fare rules when the provider supplies those details. Optional bag and seat allowances affect the displayed trip estimate. The provider fare is also shown separately when allowances are added.
4. A paired award return can consist of two checked one-way tickets. Compare labels these as **Two singles**.
5. **Book with** opens the seller or airline. When a provider supplies a search link, confirm the flight numbers and booking details on that page.

## Favourite searches and suggested dates

1. Set your filters on **Flights**, then select **Save search**. For example, enter **London** and **Europe**, and leave **Travel dates** open to discover the cheapest days. Give the search a name and save it.
2. Open **Favourites** for up to four suggested date combinations per search. Each suggestion shows the route, dates, cabin, price, source and booking link. Saved date ranges, selected days, return dates and other filters apply to the suggestions.
3. Use **Rank by** to choose the cheapest cash fare per person, lowest points cost, lowest known fees on a reward booking, or best value per point. Points totals appear with their programme. Value per point requires a verified cash and reward fare for the same airport pair, dates and cabin.
4. Select **Open search** to restore the filters in Flights, or **Remove** to delete the favourite. A search saved with a points budget uses your latest balances and spending preference.

Favourites are stored in this browser. Suggested dates update with airline feeds and use recent Compare results from the same browser tab while those results are fresh. Use **Compare** for a new provider search when you need more options.

## Best value

The flight ranking compares checked reward fares against matching single-traveller cash fares for the same airport pair, dates and cabin. The value is the cash fare minus award charges, divided by the points required. Optional hotel comparisons appear with their provider and are marked gross if charges are unknown.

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

The local page checks for data changes every minute. Airline offers refresh every ten minutes and are displayed for up to 30 minutes after a successful download. Reload preserves your search and still-current results in the same browser tab. Verified results expire after 30 minutes or sooner if the provider's observation was already older. Reloads and periodic checks do not submit paid searches. Select **Compare** or **Check trip** for a new check. API keys stay on the server, while balances and alert settings stay in your browser.

Reference data supports airport search, exchange rates and transfer alerts. The RewardFlights calendar supplies airport names and aliases. It does not provide listed flights.

## Connect flight providers

Set the relevant environment variables before starting PointPilot. Each provider requires your own authorised credentials.

| Provider | Variable | Checks |
| --- | --- | --- |
| [Skyscanner Flights Live Prices](https://developers.skyscanner.net/docs/flights-live-prices/quick-start) | `SKYSCANNER_API_KEY` | Completed searches with a party price, flight numbers and a single seller link |
| [Google Flights via SerpApi](https://serpapi.com/google-flights-api) | `SERPAPI_KEY` | Complete itineraries with a booking reference. Round trips check return results for up to three outbound options per date. |
| [Seats.aero search and trip details](https://developers.seats.aero/reference/get-trips) | `SEATS_AERO_KEY` | Itineraries with a recent check, flight numbers, points and a seat count covering the party |

Searches can consume provider credits. **Route search coverage** reports failures and partial coverage. Seats.aero checks up to eight eligible trip records per direction and date. Set `FLIGHT_PROGRAMS` to a comma-separated list to focus the search. An authorised Seats.aero key can also provide hotel results through [Rooms.aero](https://developers.seats.aero/reference/rooms-getting-started). Use `HOTEL_PROGRAMS` to narrow hotel sources.

## Tests and attribution

Run `py -m unittest -v` for the offline Python tests. Run `py browser_test.py` with Playwright for Python and Chrome to check listings, sorting, booking links, favourites, date rankings, alerts, reloads and quote expiry. Test fixtures are intercepted inside the test browser. The running app has no fixture fallback.

Contains data from [RewardFlights](https://github.com/intUnderflow/rewardflights), made available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Individual contents are under [DbCL 1.0](https://opendatacommons.org/licenses/dbcl/1-0/). The downloaded databases are separate from the source code. Respect provider terms and the share-alike requirements when redistributing adapted data. The [Inter font](https://fonts.google.com/specimen/Inter) uses the [SIL Open Font License](web/OFL.txt). [Destination photo credits](PHOTOS.md) list the original Unsplash pages.
