import {amexCost, matcher, today, age, optionsForDates} from './model.js'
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
  return row=>start(row.origin)&&end(row.destination)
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
  const onDates=optionsForDates(routes,[query.date],back)
  const sameDates=o=>o.cabin===query.cabin && o.date===query.date && (o.returnDate||null)===back
  function add(o,kind){
    if(!sameDates(o)||!matches(o)) return
    const city=code=>query.strict?code:metro(places,code)
    const from=city(o.origin),to=city(o.destination)
    const id=key(from,to,query.date,back,query.cabin,!!query.strict)
    if(!groups.has(id)) groups.set(id,{id,origin:from,destination:to,awards:[],cash:[],seen:new Set()})
    const g=groups.get(id)
    const fingerprint=key(kind,o.origin,o.destination,o.provider,
      kind==='cash'?[o.cash,o.name,!!o.eachWay]:[o.program,o.points,o.fees,o.operator],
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
    g.own=manual[g.id]>0?manual[g.id]:null
    g.reference=g.own??g.cash.find(o=>!o.eachWay)?.cash??null
    if(plan) g.awards=g.awards.filter(o=>plan(o.program,o.points))
    g.awards=g.awards.map(o=>measurements(o,g.reference,transfers,values))
    const metric=query.rank==='amex'?'perAmex':'pp'
    g.awards.sort((a,b)=>{
      const av=a[metric]?.[0],bv=b[metric]?.[0]
      return Number(av==null)-Number(bv==null)||Number(!!a.guide)-Number(!!b.guide)||
        (bv??0)-(av??0)||(a.equivalent??Infinity)-(b.equivalent??Infinity)
    })
    g.best=g.awards.find(o=>!o.guide && o[metric]?.[0]>0)
    g.priority=Number(g.awards.length>0)*4 + Number(g.reference!=null)*2 + Number(g.awards.length>1)
  }
  const metric=query.rank==='amex'?'perAmex':'pp'
  return [...groups.values()].filter(g=>!plan || g.awards.length || g.cash.length).sort((a,b)=>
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
  for(const r of inventory.routes){
    if(r.provider==='RewardFlights'||!matches(r)) continue
    for(const o of r.options) consider(o)
  }
  for(const fare of inventory.cashFares) consider(fare)
  const dates=new Map()
  for(const o of list.sort((a,b)=>a.date.localeCompare(b.date))){
    const id=key(o.date,o.returnDate)
    if(!dates.has(id)) dates.set(id,o)
  }
  return [...dates.values()]
}
