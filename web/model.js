import {CABINS, byId, partners, references, chart, FARES, fareDate} from './catalog.js'

export const day = 86400000
export const asDate = ms => new Date(ms).toISOString().slice(0,10)
export const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London'}).format(new Date())
export const norm = text => String(text??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim()
export const age = date => (Date.parse(today()) - Date.parse(date?.slice(0,10))) / day
export const freshSearch = entry => Date.now()/1000 < (entry.expires ?? entry.fetched + 1800)
export const keyFor = row => [row.origin,row.destination,row.program,row.provider].join('|')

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
  const exact = q.length === 3 && (places[q.toUpperCase()] || Object.values(places).some(x=>x.search?.includes(q.toUpperCase())))
  const matching = new Set(Object.entries(places).filter(([code,p])=>{
    const aliases = [code,...(p.search || [])]
    if (exact) return aliases.some(x=>norm(x)===q)
    return [...aliases,p.name,p.country].some(x=>norm(x).includes(q))
  }).map(([code])=>code))
  return code=>matching.has(code)
}

export function loadInventory(input, searches={}) {
  const {calendar, rates, seats, rooms} = input.feeds
  const cal = calendar?.value
  const places = {...cal?.places}
  const routes = new Map(), cashRoutes=new Map(), hotels = [], cashFares=[]
  const start = today()
  if (cal) {
    const epoch = Date.parse(cal.epoch)
    const first = Math.max(0, (Date.parse(start)-epoch)/day)
    const dates = Array.from({length:cal.days}, (_,i)=>asDate(epoch+i*day))
    for (const [pair,route] of Object.entries(cal.routes)) {
      const [origin,destination] = pair.split('-')
      for (const [program,digits] of Object.entries(route.a)) {
        const airline = cal.airlines[program]
        if (!airline || (airline.width || 1)!==1) continue
        const masks = Object.entries(airline.cabins)
        const options = []
        for (let i=first; i<digits.length; ++i) {
          const v = parseInt(digits[i],16)
          if (!v) continue
          for (const [bit,cabin] of masks) {
            if (!(v & bit)) continue
            const band = program==='BA' && origin==='LON' && chart[destination]?.[CABINS.indexOf(cabin)]
            options.push({date:dates[i],cabin,points:band?.[0],peak:band?.[1],fees:band?.[2],guide:!!band})
          }
        }
        const item = {origin,destination,program,name:airline.name,provider:'RewardFlights',options}
        if (options.length) routes.set(keyFor(item),item)
      }
    }
  }
  // Link airport-level listings to metro names while retaining their actual airport codes.
  const aliases = {}
  for (const [metro,p] of Object.entries(places)) {
    for (const code of p.search||[]) if (/^[A-Z]{3}$/.test(code)) aliases[code]={...p,search:[metro],metro}
  }
  const publisherFeeds=Object.keys(input.publishers||{}).map(k=>input.feeds[k])
    .filter(feed=>feed && Date.now()/1000-feed.fetched<=172800)
  const exactData=Object.values(searches).filter(freshSearch)
  const checkedPages=new Set(exactData.flatMap(f=>f.value.pages||[])
    .filter(p=>['checked','no dated fares'].includes(p.status)).map(p=>p.url))
  const rowsFrom=feed=>[...feed.value.rows,...feed.value.cash].map(row=>({...row,snapshotFetched:feed.fetched}))
  const published=[...publisherFeeds.flatMap(rowsFrom).filter(row=>!checkedPages.has(row.url)),
    ...exactData.flatMap(rowsFrom)]
  const currentSeats=seats?.value.rows.filter(row=>!row.checked || age(row.checked)<=7)||[]
  const rows = [...published,...currentSeats,...(rooms?.value.rows||[]),...(input.imports||[])]
  const cities={LHR:'London',MAN:'Manchester',GLA:'Glasgow',EDI:'Edinburgh',FNC:'Funchal',LIS:'Lisbon'}
  for(const r of published) {
    if(r.city && r.city!==r.destination) cities[r.destination]=r.city
    if(r.originCity && r.originCity!==r.origin) cities[r.origin]=r.originCity
  }
  for (const row of rows) {
    if (row.date<start) continue
    const fx = row.currency==='GBP' ? 1 : rates?.value.rates[row.currency]
    const priced = {...row, cash:fx && row.cash!=null ? row.cash/fx : null, fees:fx && row.fees!=null ? row.fees/fx : null,
      benchmark:fx && row.benchmark ? row.benchmark/fx : null}
    if(row.kind!=='hotel'){
      for (const c of [row.origin,row.destination]) places[c] ||= aliases[c] || {name:cities[c]||c}
      if(!row.points && row.cash) {
        if(priced.cash){
          cashFares.push(priced)
          const id=keyFor(row)+'|cash'
          if(!cashRoutes.has(id))cashRoutes.set(id,{...row,id,cashOnly:true,options:[]})
          cashRoutes.get(id).options.push(priced)
        }
        continue
      }
    }
    const quote = row.returnDate && input.cash?.[[row.program,row.origin,row.destination,row.date,row.returnDate,row.cabin].join('|')]
    if(quote){
      priced.cash=quote.price
      priced.benchmark=null
      priced.fareTime=quote.time
    }
    if (row.kind==='hotel') {
      hotels.push(priced)
      continue
    }
    const key = keyFor(row)
    if (!routes.has(key)) routes.set(key,{...row,options:[]})
    routes.get(key).options.push(priced)
  }
  return {routes:[...routes].map(([id,r])=>({...r,id})), cashRoutes:[...cashRoutes.values()], hotels, places, cashFares}
}

function combineLegs(out,back,provider) {
  const second=out.guide && provider==='RewardFlights' && !back.points ? out : back
  const points=out.points && second.points ? out.points+second.points : null
  return {...out, returnDate:back.date, combined:true, guide:!!(out.guide||back.guide), points,
    peak:points && (out.peak || second.peak) ? (out.peak||out.points)+(second.peak||second.points) : null,
    fees:out.fees!=null && second.fees!=null ? out.fees+second.fees : null,
    cash:out.cash && back.cash ? out.cash+back.cash : null,
    seats:out.seats && back.seats ? Math.min(out.seats,back.seats) : null,
    operator:[out.operator,back.operator].filter(Boolean).join(' / '),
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
      else if(!r.cashOnly && !o.returnDate){
        for(const back of inbound.get(key(r.origin,r.destination,r,o.cabin))||[]){
          options.push(combineLegs(o,back,r.provider))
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
  const availableCash=inventory.cashRoutes||[]
  // Cash-only browsing shows one source per airport pair, dates and cabin.
  const cashWinners=new Map()
  const itinerary=o=>JSON.stringify([o.origin,o.destination,o.date,o.returnDate||'',o.cabin])
  if(payment!=='points'){
    for(const r of availableCash){
      for(const o of r.options){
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

export function offers(inventory,quotes) {
  const result = []
  // For ranked published offers require identical codes, dates, trip type and cabin.
  // Keep personal quotes intact. Compare also offers a wider metro-area match.
  const key=o=>[o.origin,o.destination,o.date,o.returnDate,o.cabin].join('|')
  const fares=new Map()
  for(const o of inventory.cashFares||[]){
    if(o.eachWay || !(o.cash>0) || !(age(o.checked)<=7))continue
    const id=key(o)
    if(!fares.has(id)||fares.get(id).cash>o.cash)fares.set(id,o)
  }
  const flights=[], seen=new Set()
  for(const r of inventory.routes){
    if(r.provider==='RewardFlights')continue
    for(const o of r.options){
      if(!(o.points>0))continue
      const fare=fares.get(key(o))
      const useFare=fare && (!o.cash || fare.cash<o.cash)
      if(!useFare&&!o.cash&&!o.benchmark)continue
      const id=JSON.stringify([key(o),r.provider,r.program,o.operator,o.points,o.fees,useFare?fare.cash:o.cash||o.benchmark,
        r.provider==='Local CSV'?o.url:null])
      if(seen.has(id))continue
      seen.add(id)
      flights.push(useFare?{...o,cash:fare.cash,cashUrl:fare.url,cashName:fare.name,benchmark:null,fareTime:null}:o)
    }
  }
  for (const o of [...quotes,...flights,...inventory.hotels]) {
    const cash=o.cash||o.benchmark
    if (o.date<today() || !(o.points>0 && cash>0) || age(o.checked)>7 || !o.checked) continue
    // Incomplete flight quotes are excluded. Hotel cash comparisons are gross.
    if (o.fees==null && o.kind!=='hotel' || o.eachWay) continue
    result.push({...o, cash, guide:!!o.benchmark, gross:o.fees==null, value:100*(cash-(o.fees??0))/o.points})
  }
  const ba=inventory.routes.filter(r=>r.program==='BA' && r.provider==='RewardFlights')
  for (const [cabin,fares] of Object.entries(references)) {
    for (const [destination,cash] of Object.entries(fares)) {
      const out=ba.find(r=>r.origin==='LON' && r.destination===destination)
      const back=ba.find(r=>r.destination==='LON' && r.origin===destination)
      if (!out || !back) continue
      const inbound=new Set(back.options.filter(o=>o.cabin===cabin).map(o=>o.date))
      const dates=out.options.filter(o=>o.cabin===cabin && inbound.has(asDate(Date.parse(o.date)+7*day)))
      if (!dates.length) continue
      const o=dates[0], points=o.points*2, fees=o.fees*2
      if (!points || !fees) continue
      result.push({kind:'flight',guide:true,program:'BA',name:'British Airways',origin:'LON',destination,
        date:o.date,returnDate:asDate(Date.parse(o.date)+7*day),cabin,cash,fees,points,peak:2*o.peak,
        value:100*(cash-fees)/(2*o.peak),upper:100*(cash-fees)/points,
        checked:fareDate,provider:'BA fare guide',url:FARES,routeId:out.id})
    }
  }
  return result.sort((a,b)=>b.value-a.value)
}
