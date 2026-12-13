import {CABINS, byId, partners} from './catalog.js'

export const day = 86400000
export const asDate = ms => new Date(ms).toISOString().slice(0,10)
export const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London'}).format(new Date())
export const norm = text => String(text??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim()
export const age = date => (Date.parse(today()) - Date.parse(date?.slice(0,10))) / day
export const freshSearch = entry => Date.now()/1000 < (entry.expires ?? entry.fetched + 1800)
export const keyFor = row => [row.origin,row.destination,row.program,row.provider].join('|')
const verificationSources={skyscanner:'Skyscanner','google-flights':'Google Flights via SerpApi',seats:'Seats.aero'}
const hasFlightNumbers=numbers=>Array.isArray(numbers) && numbers.length>0 &&
  numbers.every(number=>/^[A-Z0-9]{2}[0-9]{1,4}[A-Z]?$/.test(number) && /[A-Z]/.test(number))

export function verifiedFlight(row,now=Date.now()/1000){
  if(!Object.hasOwn(verificationSources,row.verification) || verificationSources[row.verification]!==row.provider ||
      !Number.isFinite(row.fetched) || row.fetched>now+60 || now-row.fetched>=1800 ||
      !hasFlightNumbers(row.flightNumbers) || row.eachWay || row.guide)return false
  if(row.returnDate && (row.returnDate<=row.date || !hasFlightNumbers(row.returnFlightNumbers)))return false
  if(row.verification==='seats')return Number.isSafeInteger(row.seats) && row.seats>0 &&
    Number.isSafeInteger(row.points) && row.points>0
  return Number.isSafeInteger(row.travellers) && row.travellers>0 && Number.isFinite(row.cash) && row.cash>0
}

export function publishedOffer(row,now=Date.now()/1000){
  return row.airlinePublished===true && Number.isFinite(row.fetched) &&
    row.fetched<=now+60 && now-row.fetched<1800 &&
    (row.points>0 || row.cash>0) && !row.eachWay
}

function airlineOffers(input,now){
  const offers=[]
  for(const [name,publisher] of Object.entries(input.publishers||{})){
    const feed=input.feeds[name]
    if(!feed || now-feed.fetched>=1800)continue
    const host=new URL(publisher.url).hostname
    for(const row of [...feed.value.rows,...feed.value.cash]){
      if(row.provider!==publisher.name || !CABINS.includes(row.cabin) ||
          !/^[A-Z]{3}$/.test(row.origin) || !/^[A-Z]{3}$/.test(row.destination) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || row.guide || row.eachWay)continue
      if(row.returnDate && (row.returnDate<=row.date || !/^\d{4}-\d{2}-\d{2}$/.test(row.returnDate)))continue
      try {
        const url=new URL(row.url)
        if(url.protocol!=='https:' || url.hostname!==host || url.username || url.password)continue
      }catch{continue}
      const fare={...row,fetched:feed.fetched,airlinePublished:true,cash:row.points>0?null:row.cash}
      if(publishedOffer(fare,now))offers.push(fare)
    }
  }
  return offers
}

export function cheapestCash(fares, total=o=>o.cash) {
  let cheapest=null
  for(const fare of fares){
    if(fare.eachWay || !(fare.cash>0))continue
    if(!cheapest || total(fare)<total(cheapest) ||
        (total(fare)===total(cheapest) && fare.sellerLink && !cheapest.sellerLink)) cheapest=fare
  }
  return cheapest
}

export function fareSortPrice(row, sort, cashOnly=false){
  if(sort==='cost')return !cashOnly && row.points>0?row.points:Infinity
  if(sort==='cash')return cashOnly && !row.eachWay && row.cash>0?row.cash:Infinity
  if(sort==='outlay'){
    if(cashOnly)return !row.eachWay && row.cash>0?row.cash:Infinity
    return row.points>0 && row.fees!=null?row.fees:Infinity
  }
  return Infinity
}
export function matcher(query, places) {
  const q = norm(query)
  if (!q) return () => true
  const countryMatches=Object.entries(places).filter(([,p])=>
    norm(p.country)===q || (p.countryAliases||[]).includes(q))
  if(countryMatches.length){
    const countryCodes=new Set(countryMatches.map(([code])=>code))
    return code=>countryCodes.has(code)
  }
  const continentCodes=new Set(Object.entries(places)
    .filter(([,p])=>norm(p.continent)===q).map(([code])=>code))
  if(continentCodes.size)return code=>continentCodes.has(code)
  const exact = q.length === 3 && (places[q.toUpperCase()] || Object.values(places).some(x=>x.search?.includes(q.toUpperCase())))
  const matching = new Set(Object.entries(places).filter(([code,p])=>{
    const aliases = [code,...(p.search || [])]
    if (exact) return aliases.some(x=>norm(x)===q)
    return [...aliases,p.name,p.country,...(p.countryAliases||[])].some(x=>norm(x).includes(q))
  }).map(([code])=>code))
  return code=>matching.has(code)
}

export function loadInventory(input, searches={}) {
  const {calendar, rates, rooms} = input.feeds
  const cal = calendar?.value
  const places=Object.fromEntries(Object.entries(cal?.places||{}).map(([code,place])=>[code,{
    ...place,continent:input.countryContinents?.[norm(place.country)],
    countryAliases:Object.entries(input.countryAliases||{})
      .filter(([,country])=>norm(country)===norm(place.country)).map(([alias])=>alias)
  }]))
  const routes = new Map(), cashRoutes=new Map(), hotels = [], cashFares=[]
  const start = today()
  // Link airport-level listings to metro names while retaining their actual airport codes.
  const aliases = {}
  for (const [metro,p] of Object.entries(places)) {
    for (const code of p.search||[]) if (/^[A-Z]{3}$/.test(code)) aliases[code]={...p,search:[metro],metro}
  }
  const now=Date.now()/1000
  const providerFlights=Object.values(searches).filter(freshSearch)
    .flatMap(f=>[...f.value.rows,...f.value.cash]).filter(row=>verifiedFlight(row,now))
  const published=airlineOffers(input,now)
  const rows=[...providerFlights,...published,...(rooms?.value.rows||[])]
  for (const row of rows) {
    if (row.date<start) continue
    const fx = row.currency==='GBP' ? 1 : rates?.value.rates[row.currency]
    const priced = {...row, cash:fx && row.cash!=null ? row.cash/fx : null, fees:fx && row.fees!=null ? row.fees/fx : null}
    if(row.kind!=='hotel'){
      places[row.origin] ||= aliases[row.origin] || {name:row.originCity||row.origin}
      places[row.destination] ||= aliases[row.destination] || {name:row.city||row.destination}
      if(!row.points && row.cash) {
        if(priced.cash){
          if(!row.airlinePublished)cashFares.push(priced)
          const id=keyFor(row)+'|cash'
          if(!cashRoutes.has(id))cashRoutes.set(id,{...row,id,cashOnly:true,options:[]})
          cashRoutes.get(id).options.push(priced)
        }
        continue
      }
    }
    if (row.kind==='hotel') {
      hotels.push(priced)
      continue
    }
    const key = keyFor(row)
    if (!routes.has(key)) routes.set(key,{...row,options:[]})
    routes.get(key).options.push(priced)
  }
  return {routes:[...routes].map(([id,r])=>({...r,id})), cashRoutes:[...cashRoutes.values()], hotels, places, cashFares,
    advertisedCount:published.length}
}

function combineLegs(out,back) {
  const points=out.points+back.points
  return {...out, returnDate:back.date, combined:true, points,
    fees:out.fees!=null && back.fees!=null ? out.fees+back.fees : null,
    cash:out.cash && back.cash ? out.cash+back.cash : null,
    seats:out.seats && back.seats ? Math.min(out.seats,back.seats) : null,
    operator:[out.operator,back.operator].filter(Boolean).join(' / '),
    returnFlightNumbers:back.flightNumbers,
    fetched:Math.min(out.fetched||Infinity,back.fetched||Infinity),
    stops:out.stops!=null && back.stops!=null ? Math.max(out.stops,back.stops) : null,
    duration:out.duration!=null && back.duration!=null ? Math.max(out.duration,back.duration) : null,
    checked:[out.checked,back.checked].filter(Boolean).sort()[0],
    backUrl:back.url}
}

// Index the return leg once per search. Match original codes, provider, programme
// and cabin before calculating the price or applying the user's points budget.
export function optionsForDates(routes,departures,returnDate) {
  if(!departures?.length) return r=>r.options
  const wanted=new Set(departures)
  const inbound=new Map()
  const key=(from,to,r,cabin)=>JSON.stringify([from,to,r.program,r.provider,cabin])
  if(returnDate){
    for(const r of routes){
      for(const o of r.options){
        if(o.date!==returnDate || o.returnDate)continue
        const id=key(r.destination,r.origin,r,o.cabin)
        if(!inbound.has(id))inbound.set(id,[])
        inbound.get(id).push(o)
      }
    }
  }
  return r=>{
    const options=[]
    for(const o of r.options){
      if(!wanted.has(o.date) || (returnDate && o.date>=returnDate))continue
      if(!returnDate || o.returnDate===returnDate)options.push(o)
      else if(!r.cashOnly && !o.returnDate && !o.airlinePublished){
        for(const back of inbound.get(key(r.origin,r.destination,r,o.cabin))||[]){
          options.push(combineLegs(o,back))
        }
      }
    }
    return options
  }
}

export function filterRoutes(inventory,filters,plan=null,sort='') {
  const {origin,destination,from,until,cabin,program,limit,wallet,trip,payment='points'} = filters
  const {places} = inventory
  const departs=matcher(origin,places), arrives=matcher(destination,places)
  const onDates=optionsForDates(inventory.routes,filters.departures,filters.returnDate)
  const result=[]
  const now=Date.now()/1000
  const availableCash=inventory.cashRoutes||[]
  // Cash-only browsing shows one source per airport pair, dates and cabin.
  const cashWinners=new Map()
  const itinerary=o=>JSON.stringify([o.origin,o.destination,o.date,o.returnDate||'',o.cabin,o.travellers||1,o.airlinePublished===true])
  const canDisplay=o=>verifiedFlight(o,now) || (!filters.verifiedOnly && publishedOffer(o,now))
  if(payment!=='points'){
    for(const r of availableCash){
      for(const o of r.options){
        if(!canDisplay(o))continue
        const key=itinerary(o)
        cashWinners.set(key,cheapestCash([cashWinners.get(key),o].filter(Boolean)))
      }
    }
  }
  const cashRoutes=payment!=='points'?availableCash.map(r=>({...r,options:r.options.filter(o=>cashWinners.get(itinerary(o))===o)})):availableCash
  const routes=payment==='cash'?cashRoutes:payment==='both'?[...inventory.routes,...cashRoutes]:inventory.routes
  for (const r of routes) {
    if (!departs(r.origin) || !arrives(r.destination)) continue
    const p=byId[r.program]
    if (!r.cashOnly && ((program && program!==r.program) ||
        (wallet==='avios' && !p?.avios) || (wallet==='amex' && !p?.direct && !p?.avios))) continue
    const options=onDates(r).filter(o=>{
      if (!canDisplay(o)) return false
      if ((from && o.date<from) || (until && o.date>until)) return false
      if ((trip && (trip==='return')!==!!o.returnDate) || (cabin && o.cabin!==cabin)) return false
      if (r.cashOnly) return true
      if (limit && (!o.points || (filters.exact ? o.guide || o.points!==+limit : o.points>+limit))) return false
      return !plan || plan(r.program,o.points)
    })
    if (!options.length) continue
    const days=[...new Set(options.map(o=>o.date))].sort()
    const cheaper=(a,b)=>{
      const bySort=fareSortPrice(a,sort,r.cashOnly)-fareSortPrice(b,sort,r.cashOnly)
      if(bySort)return bySort<0
      if(r.cashOnly)return (Number(!!a.eachWay)-Number(!!b.eachWay) || a.cash-b.cash)<0
      return a.points && (!b.points || a.points<b.points)
    }
    const cheapest=options.reduce((best,o)=>!best || cheaper(o,best) ? o : best,null)
    result.push({...r,options,days,cheapest,cabins:[...new Set(options.map(o=>o.cabin))].sort((a,b)=>CABINS.indexOf(a)-CABINS.indexOf(b))})
  }
  return result
}

export function favouriteDates(inventory,filters,rank,plan){
  const payment=rank==='cash'?'cash':'points'
  const routes=filterRoutes(inventory,{...filters,payment},plan)
  const byRoute=new Map(routes.map(r=>[r.id,r]))
  const deals=rank==='value'
    ? offers({...inventory,routes,hotels:[]}).filter(o=>o.value>0)
      .map(fare=>({route:byRoute.get(keyFor(fare)),fare,price:-fare.value}))
    : routes.flatMap(route=>route.options.map(fare=>({route,fare,
      price:fareSortPrice(fare,rank,route.cashOnly)/(route.cashOnly?(fare.travellers||1):1)
    }))).filter(deal=>Number.isFinite(deal.price))
  deals.sort((a,b)=>a.price-b.price ||
    Number(!!a.fare.airlinePublished)-Number(!!b.fare.airlinePublished) ||
    (a.fare.fees??Infinity)-(b.fare.fees??Infinity) ||
    a.fare.date.localeCompare(b.fare.date))
  const dates=new Set()
  return deals.filter(({fare})=>{
    const key=[fare.date,fare.returnDate||''].join('|')
    if(dates.has(key))return false
    dates.add(key)
    return true
  }).slice(0,4)
}

export function activeBonuses(feed) {
  if (!feed || Date.now()/1000-feed.fetched>86400) return []
  const now=today()
  return feed.value.filter(b=>(!b.start || b.start<=now) && b.end>=now)
}

export function conversions(wallet, amount, bonuses, values) {
  return partners.filter(p=>wallet==='amex' ? p.direct : (p.avios && p.id!=='BA') || p.id==='nectar').map(partner=>{
    const p={...partner}
    if (wallet==='avios') {
      p.speed=p.id==='nectar' ? 'Check Nectar' : 'Linked accounts'
      p.min=p.step=p.id==='nectar'?400:1
    }
    const bonus=bonuses.filter(b=>b.wallet===wallet && new RegExp(p.alias,'i').test(b.to))
      .sort((a,b)=>b.percent-a.percent)[0]
    const rate=p.to*(100+(bonus?.percent||0))/(100*p.from)
    const spend=amount<p.min ? 0 : Math.floor(amount/p.step)*p.step
    const receive=Math.floor(spend*rate+1e-8)
    const worth=values[p.id]??p.worth
    const value=spend?worth*receive/spend:0
    return {...p,spend,receive,bonus,worth,value,rate}
  }).sort((a,b)=>b.value-a.value || (b.bonus?.percent||0)-(a.bonus?.percent||0) || b.receive*b.worth-a.receive*a.worth)
}

export function amexCost(id,points,conversions) {
  const eligible = conversions.filter(c=>c.id===id || byId[id]?.avios && c.avios)
  if (!eligible.length || !points) return null
  return Math.min(...eligible.map(c=>Math.max(c.min, Math.ceil(points/c.rate/c.step-1e-9)*c.step)))
}

export function offers(inventory) {
  const result = []
  // Value rankings require a verified, same-date cash quote for one traveller.
  const key=o=>[o.origin,o.destination,o.date,o.returnDate||'',o.cabin].join('|')
  const fares=new Map()
  for(const o of inventory.cashFares||[]){
    if(o.travellers!==1 || !verifiedFlight(o))continue
    const id=key(o)
    if(!fares.has(id)||fares.get(id).cash>o.cash)fares.set(id,o)
  }
  const flights=[], seen=new Set()
  for(const r of inventory.routes){
    for(const o of r.options){
      if(!verifiedFlight(o) || o.fees==null)continue
      const fare=fares.get(key(o))
      if(!fare)continue
      const id=JSON.stringify([key(o),r.program,o.flightNumbers,o.points,o.fees,fare.cash])
      if(seen.has(id))continue
      seen.add(id)
      flights.push({...o,cash:fare.cash,cashQuote:fare})
    }
  }
  for (const o of [...flights,...inventory.hotels]) {
    if (o.date<today() || !(o.points>0 && o.cash>0) || !(age(o.checked)<=7)) continue
    result.push({...o,gross:o.fees==null,value:100*(o.cash-(o.fees??0))/o.points})
  }
  return result.sort((a,b)=>b.value-a.value)
}
