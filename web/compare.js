import {amexCost, matcher, today, age, optionsForDates, cheapestCash, asDate, day, fareSortPrice} from './model.js'
import {byId} from './catalog.js'

const metro=(places,code)=>places[code]?.metro||code
const key=(...items)=>JSON.stringify(items)

function tripFilter(places,query) {
  const match=term=>{
    const code=term.trim().toUpperCase()
    if(/^[A-Z]{3}$/.test(code) && (query.strict || !places[code] && !Object.values(places).some(p=>p.search?.includes(code)))) return airport=>airport===code
    return matcher(term,places)
  }
  const start=match(query.origin),end=match(query.destination)
  return row=>(start(row.origin) || (!query.strict && row.nearbyOrigin && start(row.nearbyOrigin))) &&
    (end(row.destination) || (!query.strict && row.nearbyDestination && end(row.nearbyDestination)))
}

export function travelDates(query) {
  const dates=[]
  for(let offset=-(query.flex||0);offset<=(query.flex||0);offset++){
    const date=asDate(Date.parse(query.date)+offset*day)
    if(date>=today()){
      dates.push({date,back:query.back?asDate(Date.parse(query.back)+offset*day):'',offset})
    }
  }
  return dates
}

function eligible(o,query){
  if(query.stops!=='' && query.stops!=null && (o.stops==null || o.stops>+query.stops))return false
  if(query.duration && (o.duration==null || o.duration>60*query.duration))return false
  if(query.time && (o.departHour==null || Math.floor(o.departHour/6)!==+query.time))return false
  if(query.rules){
    const allowed=['ALLOWED','INCLUDED','FREE','PAID','CHARGEABLE','AVAILABLE','FEE_APPLIES']
    const rule=query.rules==='refund'?o.refund:o.change
    if(!allowed.includes(rule))return false
  }
  return true
}

export function cashTotal(row,query){
  const travellers=query.travellers||1
  const fare=row.travellers?row.cash:row.cash*travellers
  const bag=query.bags && !row.checkedBagIncluded?(row.checkedBagFee??query.bags):0
  const seat=row.seatIncluded?0:(query.seatCost||0)
  const extras=travellers*(bag+seat)
  return {fare,extras,total:fare+extras,estimated:!!extras || (!row.travellers && travellers>1)}
}

function measurements(row, reference, transfers, values) {
  const points=row.points
  const upperPoints=row.peak||points
  const amex=amexCost(row.program,points,transfers)
  const upperAmex=amexCost(row.program,upperPoints,transfers)
  const worth=values[row.program]??byId[row.program]?.worth
  const enough=points>0 && row.fees!=null
  const equivalent=enough && worth!=null ? row.fees+upperPoints*worth/100 : null
  const net=enough && reference!=null ? reference-row.fees : null
  function range(low,high){
    if(net==null || !low || !high) return null
    const a=100*net/low, b=100*net/high
    return [Math.min(a,b),Math.max(a,b)]
  }
  return {...row,amex,upperAmex,equivalent,net,pp:range(points,upperPoints),perAmex:range(amex,upperAmex)}
}

export function compareTrips(inventory,query,transfers,values={},manual={},quotes=[],plan=null) {
  const {places,routes,cashFares}=inventory
  const matches=tripFilter(places,query)
  const groups=new Map()
  const back=query.back||null
  const travellers=query.travellers||1
  const onDates=optionsForDates(routes,[query.date],back)
  const sameDates=o=>o.cabin===query.cabin && o.date===query.date && (o.returnDate||null)===back
  function add(o,kind){
    if(!sameDates(o)||!matches(o) || !eligible(o,query)) return
    if(kind==='cash' && o.travellers && o.travellers!==travellers)return
    if(kind==='awards' && o.seats!=null && +o.seats<travellers)return
    const city=code=>query.strict?code:metro(places,code)
    const from=city(!query.strict && o.nearbyOrigin || o.origin),to=city(!query.strict && o.nearbyDestination || o.destination)
    const id=key(from,to,query.date,back,query.cabin,!!query.strict,travellers,query.bags||0,query.seatCost||0)
    if(!groups.has(id)) groups.set(id,{id,origin:from,destination:to,awards:[],cash:[],seen:new Set()})
    const g=groups.get(id)
    const fingerprint=key(kind,o.origin,o.destination,o.provider,
      kind==='cash'?[o.cash,o.name,!!o.eachWay,o.url,o.seller]:[o.program,o.points,o.fees,o.operator],
      o.uid||null,o.provider==='Local CSV'?[o.url,o.backUrl]:null)
    if(!g.seen.has(fingerprint)){
      g.seen.add(fingerprint)
      g[kind].push(o)
    }
  }
  function award(o){
    add(o,'awards')
    if(o.cash>0 && !o.benchmark) add({...o, cash:o.cash, url:o.cashUrl||o.url,
      provider:o.fareTime?'Google Flights via SerpApi':o.provider,name:o.name||o.title||o.provider},'cash')
  }
  for(const r of routes){
    if(!matches(r))continue
    for(const o of onDates(r)){
      if(!sameDates(o)) continue
      const row={name:r.name,provider:r.provider,program:r.program,origin:r.origin,destination:r.destination,...o}
      if(row.checked && age(row.checked)>7) continue
      award(row)
    }
  }
  for(const row of quotes) {
    if(row.kind==='flight' && row.origin && row.destination && age(row.checked)<=7) award(row)
  }
  for(const fare of cashFares) if(fare.cash>0 && age(fare.checked)<=7) add(fare,'cash')
  for(const g of groups.values()){
    g.cash.sort((a,b)=>Number(!!a.eachWay)-Number(!!b.eachWay)||a.cash-b.cash)
    const quoted=g.cash.filter(o=>o.travellers===travellers && !o.eachWay)
    const lowest=cheapestCash(travellers>1 && quoted.length?quoted:g.cash,o=>cashTotal(o,query).total)
    g.lowest=lowest
    if(query.payment==='cash')g.cash=lowest?[lowest]:[]
    g.own=manual[g.id]>0?manual[g.id]:null
    g.reference=g.own??(lowest?cashTotal(lowest,query).total:null)
    if(query.payment==='cash')g.awards=[]
    if(plan) g.awards=g.awards.filter(o=>plan(o.program,o.points*travellers))
    g.awards=g.awards.map(o=>measurements({...o,points:o.points?o.points*travellers:null,
      peak:o.peak?o.peak*travellers:null, fees:o.fees!=null?cashTotal({...o,cash:o.fees,travellers:null},query).total:null},
      g.reference,transfers,values))
    const metric=query.rank==='amex'?'perAmex':'pp'
    g.awards.sort((a,b)=>{
      if(query.rank==='cost' || query.rank==='outlay'){
        return (fareSortPrice(a,query.rank)-fareSortPrice(b,query.rank)) ||
          (fareSortPrice(a,'cost')-fareSortPrice(b,'cost')) || 0
      }
      const av=a[metric]?.[0],bv=b[metric]?.[0]
      return Number(av==null)-Number(bv==null)||Number(!!a.guide)-Number(!!b.guide)||
        (bv??0)-(av??0)||(a.equivalent??Infinity)-(b.equivalent??Infinity)
    })
    g.best=g.awards.reduce((best,o)=>!o.guide && o[metric]?.[0]>(best?.[metric]?.[0]||0)?o:best,null)
    g.priority=Number(g.awards.length>0)*4 + Number(g.reference!=null)*2 + Number(g.awards.length>1)
  }
  const metric=query.rank==='amex'?'perAmex':'pp'
  const visible=[...groups.values()].filter(g=>(!plan && query.payment!=='cash') || g.awards.length || g.lowest)
  const cashPrice=g=>g.lowest?cashTotal(g.lowest,query).total:Infinity
  if(query.payment==='cash' || query.rank==='cash')return visible.sort((a,b)=>cashPrice(a)-cashPrice(b))
  if(query.rank==='cost' || query.rank==='outlay'){
    const cheapest=g=>Math.min(query.rank==='outlay'?cashPrice(g):Infinity,
      ...g.awards.map(o=>fareSortPrice(o,query.rank)))
    return visible.sort((a,b)=>cheapest(a)-cheapest(b))
  }
  return visible.sort((a,b)=>
    (b.best?.[metric]?.[0]??0)-(a.best?.[metric]?.[0]??0)||b.priority-a.priority||a.destination.localeCompare(b.destination))
}

// Suggestions always come from published dates, never by shifting the user's chosen dates.
export function suggestions(inventory,query,plan=null){
  const matches=tripFilter(inventory.places,query)
  const isReturn=!!query.back
  const list=[]
  function consider(o){
    if(!o.eachWay && o.date>=today() && o.cabin===query.cabin && !!o.returnDate===isReturn &&
       matches(o) && (!plan || plan(o.program,o.points))) list.push(o)
  }
  if(query.payment!=='cash'){
    for(const r of inventory.routes){
      if(r.provider==='RewardFlights'||!matches(r)) continue
      for(const o of r.options) consider(o)
    }
  }
  if(query.payment!=='points'){
    for(const fare of inventory.cashFares) consider(fare)
  }
  const dates=new Map()
  for(const o of list.sort((a,b)=>a.date.localeCompare(b.date))){
    const id=key(o.date,o.returnDate)
    if(!dates.has(id)) dates.set(id,o)
  }
  return [...dates.values()]
}
