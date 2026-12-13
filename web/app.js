import {icon} from './icons.js'
import {compareTrips,suggestions,travelDates,cashTotal} from './compare.js'
import {makePlanner} from './budget.js'
import {flightLinks,secureUrl} from './booking.js'
import {partners, byId, CABINS, AMEX, COMBINE, REWARD, PROMOS} from './catalog.js'
import {asDate, today, day, norm, loadInventory, filterRoutes, conversions, activeBonuses, amexCost, offers, fareSortPrice, freshSearch, favouriteDates} from './model.js'

const photos = ["NYC","TYO","DXB","SIN","PAR","SYD","LAX","HKG","ROM","AMS","BCN","SFO","CPT","BKK","MAD","LIS","YTO","ATH","PRG","WAS","BER","LON"]
const $=id=>document.getElementById(id)
const esc=s=>String(s??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]))
const num=n=>Number(n).toLocaleString('en-GB',{maximumFractionDigits:2})
const gbp=n=>Number(n).toLocaleString('en-GB',{style:'currency',currency:'GBP',minimumFractionDigits:Number.isInteger(n)?0:2})
const when=(date,long=false)=>new Date(date.slice(0,10)+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:long?'numeric':undefined,timeZone:'UTC'})
const stamp=t=>new Date(t*1000).toLocaleString('en-GB',{timeZone:'Europe/London',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
const link=(url,label)=>secureUrl(url)?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ${icon('link',14)}</a>`:''
function booking(o,route=null,cash=false,compact=false){
  const row=route?{origin:route.origin,destination:route.destination,program:route.program,provider:route.provider,...o}:o
  const destinations=flightLinks(row,cash)
  if(!destinations.length)return '<small>No booking link supplied</small>'
  const itinerary=[row.origin&&row.destination?row.origin+' → '+row.destination:row.title,
    when(row.date,true),row.returnDate&&when(row.returnDate,true),row.cabin].filter(Boolean).join(' · ')
  const anchors=(compact?destinations.slice(0,1):destinations).map(({url,label})=>{
    const title=label+' · '+itinerary+' · Opens '+new URL(url).hostname+' in a new tab'
    return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${esc(title)}" aria-label="${esc(title)}">${esc(label)} ${icon('link',14)}</a>`
  })
  return `<span class="booking">${anchors.join('')}</span>`
}
const button=(act,label,symbol='',style='outline',id='')=>`<button type="button" class="${style}" data-act="${act}" data-id="${esc(id)}" aria-label="${esc(label)}" title="${esc(label)}">${symbol?icon(symbol):''}${style.includes('only')?'':esc(label)}</button>`
const opt=(v,label,current)=>`<option value="${esc(v)}" ${v===current?'selected':''}>${esc(label)}</option>`
const empty=(heading,text,button='')=>`<div class="empty"><h3>${esc(heading)}</h3><p>${esc(text)}</p>${button}</div>`
const pref='pointpilot-v1'
let saved={bookmarks:[],watches:[],values:{},amex:0,avios:0,balances:{},budget:false,mode:'mix',
  favourites:[],fareAlerts:[],priceHistory:{}}
try { Object.assign(saved,JSON.parse(localStorage.getItem(pref))) } catch {}
if(!saved.verifiedHistory){
  saved.priceHistory={}
  for(const watch of saved.fareAlerts){
    Object.assign(watch,{hit:false,status:'Waiting for a verified search',at:null,checkedLive:false})
  }
  saved.verifiedHistory=true
}
let toastTimer
function toast(s){
  $('toast').textContent=s
  $('toast').classList.add('show')
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>$('toast').classList.remove('show'),3000)
}
function persist(){
  try {localStorage.setItem(pref,JSON.stringify(saved))} catch {toast('Browser storage unavailable. Changes are temporary.')}
}
let input, inventory={routes:[],places:{},hotels:[]}, bonus=[], visible=[], page=12, tab='flights'
let filters={payment:'both'}, sort='popular', layout='grid', valueType='', amount=10000, wallet='amex', category=''
let busy=false, offlineError=false, modalRoute, month, selectedDate
const REFRESH_MS=60000
let queuedRefresh=false, lastRefresh=0, renderedSnapshot=''
function sessionValue(key){
  try{return JSON.parse(sessionStorage.getItem(key))}catch{return null}
}
function saveSession(key,value){
  try{sessionStorage.setItem(key,JSON.stringify(value))}catch{}
}
function saveFlightView(){
  saveSession('pointpilot-flights',{filters,sort,layout})
}
function fillLocationSuggestions(places){
  const names=new Map()
  for(const place of Object.values(places)){
    if(place.name && !names.has(place.name))names.set(place.name,place.country?'City · '+place.country:'City')
    if(place.country)names.set(place.country,'Country')
    if(place.continent)names.set(place.continent,'Continent')
  }
  $('cities').innerHTML=[...names].sort(([a],[b])=>a.localeCompare(b))
    .map(([name,label])=>opt(name,label)).join('')
}
const city=code=>inventory.places[code]?.name || code
const country=code=>inventory.places[code]?.country || ''
const name=id=>byId[id]?.name || input?.programs[id] || id
const units=id=>byId[id]?.avios?'Avios':'pts'
const pictureCode=r=>inventory.places[r.destination]?.metro||r.destination
const stored=id=>saved.bookmarks.includes(id)
const routeName=r=>city(r.origin)+' → '+city(r.destination)
const todayISO=()=>today()
function dateLabel(f,full=false){
  if(f.departures?.length){
    const days=full || f.departures.length===1 ? f.departures.map(d=>when(d,full)).join(', ') : f.departures.length+' dates'
    return days+(f.returnDate?(full?' · return ':' ↩ ')+when(f.returnDate,full):'')
  }
  if(f.from && f.until)return when(f.from,full)+' – '+when(f.until,full)
  if(f.from)return 'From '+when(f.from,full)
  if(f.until)return 'Until '+when(f.until,full)
  return full?'':'Any dates'
}
const watchName=f=>[f.origin||'Anywhere','→',f.destination||'Anywhere',f.cabin,f.payment==='cash'?'Cash only':f.payment==='both'?'Cash or points':'',f.program&&name(f.program),dateLabel(f,true),f.limit&&(f.exact?'= ':'≤ ')+num(f.limit)+' pts',f.wallet,f.trip,f.budget&&'· My points budget'].filter(Boolean).join(' ')
const rates=()=>conversions('amex',10000,bonus,saved.values)
let plan=makePlanner(saved,rates())
const modes=[['mix','Mix · Avios first'],['amexFirst','Mix · Amex first'],['both','Require Amex + Avios'],['amexOnly','Amex only'],['aviosOnly','Avios only']]
function drawBudget(){
  const active=saved.budget
  const extra=Object.values(saved.balances).filter(Boolean).length
  $('budget').innerHTML=`<form id="budgetForm" class="${active?'applied':''}">
    <div><b>${icon('wallet',18)} Points budget</b>${button('wallet',extra?extra+' partner balance'+(extra===1?'':'s'):'Add partner points','','text','budget')}</div>
    <label>Amex UK<input name="maxAmex" type="number" inputmode="numeric" min="0" max="999999999" placeholder="0" value="${saved.amex||''}"></label>
    <label>Avios<input name="maxAvios" type="number" inputmode="numeric" min="0" max="999999999" placeholder="0" value="${saved.avios||''}"></label>
    <label>How to spend<select name="mode">${modes.map(([k,v])=>opt(k,v,saved.mode)).join('')}</select></label>
    <div class="budgetactions"><button class="${active?'primary':'outline'}">${active?'Update budget':'Apply budget'}</button>${active?button('clearBudget','Turn off','','text'):''}</div>
    ${active?`<p>Showing trips within ${num(saved.amex)} Amex and ${num(saved.avios)} Avios${extra&&['mix','amexFirst'].includes(saved.mode)?' plus eligible partner balances':''} · ${esc(modes.find(([id])=>id===saved.mode)?.[1])}. Cash fees are extra.</p>`:''}
  </form>`
  $('budgetForm').onsubmit=e=>{
    e.preventDefault()
    const f=e.target.elements
    saved.amex=+f.maxAmex.value
    saved.avios=+f.maxAvios.value
    saved.mode=f.mode.value
    setBudget(true)
  }
}
function setBudget(enabled){
  saved.budget=enabled
  amount=saved[wallet]||10000
  page=12
  persist()
  updateAlerts()
  drawBudget()
  render()
}
function funding(id,o,short=false,budget=saved.budget){
  if(!budget||!o.points||tab==='saved')return ''
  const p=plan(id,o.points)
  if(!p)return ''
  const unit=p.avios?'Avios':name(id)+' pts'
  const split=[p.used&&num(p.used)+' '+unit,p.amex&&num(p.amex)+' Amex'].filter(Boolean).join(' + ')
  const peak=o.peak && o.peak!==o.points?plan(id,o.peak):null
  const band=o.peak && o.peak!==o.points?(peak?'At low end':'Low end only'):'Use'
  const notes=[]
  if(p.amex) notes.push('Transfer '+num(p.amex)+' Amex to '+name(p.via)+' for '+num(p.received)+' '+units(id)+
    (p.via!==id?', then move Avios to '+name(id)+' via linked accounts':'')+
    (p.bonus?' (includes '+num(p.bonus.percent)+'% bonus, check eligibility)':''))
  notes.push('Left in budget · '+num(p.amexLeft)+' Amex and '+num(p.remaining)+' '+unit)
  if(peak)notes.push('At peak · '+[peak.used&&num(peak.used)+' '+unit,peak.amex&&num(peak.amex)+' Amex'].filter(Boolean).join(' + '))
  return `<div class="funding"><b>${esc(band+' · '+split)}</b>${short?'':notes.map(s=>`<small>${esc(s)}</small>`).join('')}</div>`
}
const cal=()=>input?.feeds.calendar?.value
let watchMatches=[]
function updateAlerts(){
  plan=makePlanner(saved,rates())
  watchMatches=saved.watches.map(w=>filterRoutes(inventory,w,w.budget?plan:null).length)
  const n=bonus.length+watchMatches.filter(Boolean).length+saved.fareAlerts.filter(w=>w.hit).length
  $('indicator').textContent=n||''
}
async function refresh(force=false){
  if (busy){queuedRefresh ||= force;return}
  busy=true
  const refreshButton=document.querySelector('[data-act=refresh]')
  refreshButton.classList.add('spin')
  refreshButton.setAttribute('aria-busy','true')
  try {
    do {
      const response=await fetch('/api/data',{cache:'no-store',signal:AbortSignal.timeout(12000),
        headers:force?{'X-Refresh':'yes'}:{}})
      if (!response.ok) throw new Error(response.status)
      const payload=await response.json()
      const now=Date.now()/1000
      const feedDates=Object.entries(payload.feeds).map(([name,value])=>[name,value.fetched,
        now-value.fetched<(payload.publishers?.[name]?1800:name==='bonuses'?86400:172800)])
      const snapshot=JSON.stringify([today(),payload.pending,payload.errors,
        feedDates,
        Object.entries(routeData).filter(([,entry])=>freshSearch(entry)).map(([key,entry])=>[
          key,entry.fetched,[...entry.value.rows,...entry.value.cash].filter(row=>now-row.fetched<1800).length]),
        payload.offline,payload.searchCash])
      const changed=offlineError || snapshot!==renderedSnapshot
      lastRefresh=Date.now()
      input=payload
      offlineError=false
      if(changed){
        renderedSnapshot=snapshot
        inventory=loadInventory(input,routeData)
        bonus=activeBonuses(input.feeds.bonuses)
        fillLocationSuggestions(inventory.places)
      }
      updateAlerts()
      updateTravelAlerts()
      if(changed || tab==='alerts' || tab==='favourites')render()
      if (!input.pending.length) break
      force=false
      await new Promise(r=>setTimeout(r,1300))
    } while (true)
  } catch(e) {
    console.error(e)
    offlineError=true
    render()
  } finally {
    busy=false
    refreshButton.classList.remove('spin')
    refreshButton.removeAttribute('aria-busy')
    if(queuedRefresh){queuedRefresh=false;refresh(true)}
  }
}

function render(){
  const views={
    compare:['Compare flights','Search for recently verified cash and reward flights.'],
    flights:['Find flights','Browse dated airline offers and fares verified by connected providers.'],
    favourites:['Favourites','Save a search and see the best dates from current fares.'],
    value:['Best value per point','Compare cash savings in pence per point, after known fees.'],
    alerts:['Alerts & transfers','Find transfer bonuses and keep an eye on the routes you want.'],
    saved:['Saved routes','Your bookmarked routes, with their latest reported cabin availability.']
  }
  tab=location.hash.slice(1)
  if (!Object.hasOwn(views,tab)) tab='flights'
  for(const el of document.querySelectorAll('nav a')) {
    if(el.hash==='#'+tab) el.setAttribute('aria-current','page')
    else el.removeAttribute('aria-current')
  }
  const [title,caption]=views[tab]
  document.title='PointPilot · '+title
  $('title').textContent=title
  $('caption').textContent=caption
  $('hero').classList.toggle('compact',tab!=='flights')
  $('bar').hidden=tab!=='flights'
  const outdated=cal() && Date.now()/1000-cal().t>172800
  const newest=Math.max(0,...Object.entries(input?.feeds||{}).filter(([k])=>k==='calendar'||input.publishers?.[k])
    .map(([,v])=>v.fetched))
  const label=input?.pending.length?'Refreshing sources…':input?.offline?'Offline mode':
    newest?'Reference data updated · '+stamp(newest):'Data sources'
  $('status').innerHTML=`<i class="${outdated||!cal()?'warn':''}"></i>${esc(label)} ${icon('info',14)}`
  const failures=Object.keys(input?.errors||{})
  const errors=failures.filter(k=>!input?.publishers[k])
  const airlineErrors=failures.length-errors.length
  const warnings=[
    offlineError?'Local server unavailable. Restart PointPilot to reconnect.':'',
    errors.length?'Could not refresh '+errors.join(', ')+'. Showing any saved data.':'',
    airlineErrors && tab!=='compare'?airlineErrors+' airline feed'+(airlineErrors===1?' could':'s could')+' not refresh.':'',
    outdated?'The airport directory snapshot is over 48 hours old.':''
  ].filter(Boolean)
  $('banner').innerHTML=warnings.length?`<div class="notice warnbox">${esc(warnings.join(' '))} ${button('sources','Details','','text')}</div>`:''
  $('tools').replaceChildren()
  $('compareSearch').hidden=tab!=='compare'
  $('budget').hidden=!['flights','compare','value'].includes(tab)
  if(!input && !offlineError){
    $('results').innerHTML=empty('Loading flight data…','Checking saved fares and available sources.')
    return
  }
  if (tab==='compare') return renderCompare()
  if (tab==='alerts') return renderAlerts()
  if (tab==='value') return renderValue()
  if (tab==='favourites') return renderFavourites()
  renderFlights()
}

let trip, routeData={}, isScanning=false, searchIssue='', listSize=10, scanId=0, coverage={}
let recentChecks=sessionValue('pointpilot-favourite-checks')||{}
let tripGroups=[], otherDates=[], calendarDays=[], activeDeparture
let comparisonSubmitted=false
function saveComparison(){
  saveSession('pointpilot-compare',{trip,activeDeparture,comparisonSubmitted,coverage,searchIssue})
  saveSession('pointpilot-route-data',Object.fromEntries(Object.entries(routeData).filter(([,entry])=>freshSearch(entry))))
}
function travelKey(q){
  return JSON.stringify([q.origin.toUpperCase(),q.destination.toUpperCase(),q.date,q.back,q.cabin,
    q.travellers,q.flex,q.strict,q.stops,q.duration,q.time,q.rules,q.bags,q.seatCost])
}
function rememberCheck(query,results){
  recentChecks[JSON.stringify([travelKey(query),query.seats,query.payment])]=results
  recentChecks=Object.fromEntries(Object.entries(recentChecks).map(([key,entries])=>
    [key,Object.fromEntries(Object.entries(entries).filter(([,entry])=>freshSearch(entry)))])
    .filter(([,entries])=>Object.keys(entries).length))
  saveSession('pointpilot-favourite-checks',recentChecks)
}
function bestCash(groups,q){
  return groups.filter(g=>g.lowest).map(({lowest})=>({...cashTotal(lowest,q),row:lowest}))
    .sort((a,b)=>a.total-b.total)[0]
}
function summarizeTrip(q,inv){
  let best=null, award=false
  for(const dates of travelDates(q)){
    const groups=compareTrips(inv,{...q,...dates,payment:'both'},rates(),saved.values)
    const candidate=bestCash(groups,q)
    if(candidate && (!best || candidate.total<best.total))best=candidate
    if(groups.some(g=>g.awards.some(o=>o.seats>=q.travellers || (q.travellers===1 && o.seats==null))))award=true
  }
  return {best,award}
}
function updateTravelAlerts(checked=false){
  if(!input)return
  const key=checked&&trip?travelKey(trip):null
  const current=key?summarizeTrip(trip,Object.keys(routeData).length?loadInventory(input,routeData):inventory):null
  if(current?.best && trip.origin && trip.destination && trip.payment!=='points'){
    const {row,total,estimated}=current.best
    const at=row.fetched||row.snapshotFetched||Math.round(Date.now()/1000)
    const latest=saved.priceHistory[key]||[]
    if(!latest.length || latest[0].total!==total || latest[0].provider!==row.provider || at-latest[0].at>=1800){
      saved.priceHistory[key]=[{date:row.date,at,total,estimated,provider:row.provider},...latest].slice(0,20)
      const older=Object.keys(saved.priceHistory).sort((a,b)=>saved.priceHistory[b][0].at-saved.priceHistory[a][0].at)
      for(const id of older.slice(50))delete saved.priceHistory[id]
    }
  }
  for(const watch of saved.fareAlerts){
    if(!travelDates(watch.query).length){
      watch.hit=false
      watch.status='Travel dates passed'
      continue
    }
    const same=key===travelKey(watch.query)
    const {best,award}=same?current:summarizeTrip(watch.query,inventory)
    const cashHit=watch.target>0 && best && best.total<=watch.target
    const awardHit=watch.award && award
    if(same || cashHit || awardHit || !watch.at || !watch.checkedLive || Date.now()/1000-watch.at>=1800){
      watch.hit=!!(cashHit||awardHit)
      watch.status=[best?(best.estimated?'Est. ':'')+gbp(best.total)+' cash':'No matching cash quote',
        watch.award?(award?'Reward option found':'No matching award'):''].filter(Boolean).join(' · ')
      watch.at=Math.round(Date.now()/1000)
      watch.checkedLive=same && Object.entries(routeData)
        .some(([label,record])=>/^(Google Flights|Seats\.aero|Skyscanner)/.test(label) && freshSearch(record))
    }
  }
  if(key || saved.fareAlerts.length)persist()
  $('indicator').textContent=(bonus.length+watchMatches.filter(Boolean).length+saved.fareAlerts.filter(w=>w.hit).length)||''
}
function fareWatch(){
  const q=trip
  modal('Track this trip',`<p>${esc(q.origin)} → ${esc(q.destination)} · ${when(q.date,true)} · ${q.travellers} traveller(s)</p>
    <div class="formgrid"><label class="wide">Target cash total (£)<input name="target" type="number" min="1" max="99999999" step=".01"></label>
    <label class="wide budget-toggle"><input type="checkbox" name="award"> Alert when reward seats appear</label></div>
    <p>PointPilot checks downloaded feeds while open. Reopen the alert to check all configured sources.</p>`,'fareWatchForm','Save alert')
}
function setTrip(o){
  trip={origin:o.origin,destination:o.destination,date:o.date,back:o.returnDate||'',cabin:o.cabin,rank:'amex',
    strict:false,payment:o.payment||'both',travellers:o.travellers||1,flex:0,stops:'',duration:0,time:'',rules:'',bags:0,seatCost:0,
    seats:o.payment!=='cash' && Boolean(input?.searchSeats)}
  activeDeparture=trip.date
  routeData={}
  coverage={}
  comparisonSubmitted=false
  searchIssue=''
  listSize=10
  $('compareSearch').replaceChildren()
  saveComparison()
}
function drawCompareForm(){
  const form=$('compareSearch')
  const q=trip
  const live=input.searchCash||[]
  const menu=(values,current)=>values.map(([key,label])=>opt(key,label,String(current))).join('')
  form.innerHTML=`<form id="tripForm" class="panel compare-form">
    <label>From<input name="origin" value="${esc(q.origin)}" placeholder="e.g. London or UK" list="cities" maxlength="60" required></label>
    <label>To<input name="destination" value="${esc(q.destination)}" placeholder="e.g. Europe or Paris" list="cities" maxlength="60" required></label>
    <label>Departure<input type="date" required name="date" min="${today()}" value="${q.date}"></label>
    <label>Return (optional)<input type="date" name="back" min="${asDate(Date.parse(q.date)+day)}" value="${q.back}"></label>
    <label>Cabin<select name="cabin">${CABINS.map(c=>opt(c,c,q.cabin)).join('')}</select></label>
    <button class="primary" type="submit">${icon('swap')} Compare</button>
    <div class="trip-options">
      <label>Payment<select name="payment">${menu([['both','Cash or points'],['cash','Cash only'],['points','Points only']],q.payment)}</select></label>
      <label>Travellers<input type="number" name="travellers" min="1" max="8" value="${q.travellers}" required></label>
      <label>Flexible dates<select name="flex">${menu([['0','Exact dates'],['1','± 1 day'],['2','± 2 days']],q.flex)}</select></label>
    </div>
    <details class="trip-options-panel" ${q.stops!==''||q.duration||q.time||q.rules||q.bags||q.seatCost?'open':''}>
      <summary>Stops, times, fare rules and extras</summary>
      <div class="trip-options extra-options">
        <label>Stops per direction<select name="stops">${menu([['','Any'],['0','Direct only'],['1','Up to 1 stop'],['2','Up to 2 stops']],q.stops)}</select></label>
        <label>Max hours per direction<input type="number" name="duration" min="0" max="72" step="0.5" value="${q.duration||''}"></label>
        <label>Outbound departure (local)<select name="time">${menu([['','Any time'],['0','00:00–05:59'],['1','06:00–11:59'],['2','12:00–17:59'],['3','18:00–23:59']],q.time)}</select></label>
        <label>Fare rules<select name="rules">${menu([['','Any'],['change','Changes allowed'],['refund','Refundable']],q.rules)}</select></label>
        <label>Checked bag allowance to budget (£)<input type="number" name="bags" min="0" max="9999" step=".01" value="${q.bags||''}"></label>
        <label>Seat selection allowance to budget (£)<input type="number" name="seatCost" min="0" max="9999" step=".01" value="${q.seatCost||''}"></label>
      </div>
      <p class="compare-note">Enter extras per traveller for the whole trip. Filters require the source to report the relevant details. A permitted change or refund can still carry a fee.</p>
    </details>
    <div class="compare-checks">
      <label><input type="checkbox" name="strict" ${q.strict?'checked':''}> Exact airports only</label>
      ${input.searchSeats?`<label><input type="checkbox" name="seats" ${q.seats?'checked':''}> Verify reward seats with Seats.aero</label>`:''}
      <span>${live.length?'Cash searches check '+esc(live.join(' and '))+'. Country and continent searches check multiple airports and use API quota.':'Search by city, country, continent or airport code. See README.md to connect a verified provider.'}</span>
    </div>
  </form>`
  const controls=$('tripForm').elements
  controls.date.oninput=()=>{controls.back.min=controls.date.value?asDate(Date.parse(controls.date.value)+day):today()}
  $('tripForm').onsubmit=e=>{
    e.preventDefault()
    const f=Object.fromEntries(new FormData(e.target))
    const origin=f.origin.trim(), destination=f.destination.trim()
    if(!origin || !destination){
      toast('Enter a city, country, continent or airport in both fields.')
      return
    }
    if(f.strict && ![origin,destination].every(s=>/^[A-Z]{3}$/i.test(s))){
      toast('Enter airport codes or turn off Exact airports only.')
      return
    }
    trip={...trip,origin,destination,date:f.date,back:f.back,cabin:f.cabin,strict:!!f.strict,
      payment:f.payment,travellers:+f.travellers,flex:+f.flex,seats:!!f.seats,stops:f.stops,
      duration:+f.duration,time:f.time,rules:f.rules,bags:+f.bags,seatCost:+f.seatCost}
    if(trip.payment==='points' && trip.rank==='cash')trip.rank='amex'
    activeDeparture=trip.date
    controls.origin.value=origin
    controls.destination.value=destination
    runSearch()
  }
}
async function runSearch(){
  const id=++scanId
  const q=trip
  comparisonSubmitted=true
  searchIssue=''
  coverage={}
  listSize=10
  routeData={}
  if(input)inventory=loadInventory(input)
  saveComparison()
  isScanning=!!(input&&!input.offline&&q.origin&&q.destination)
  if(tab==='compare')renderCompare()
  if(!isScanning){updateTravelAlerts(true);return}
  try{
    const payload={...q,seats:!!q.seats && q.payment!=='cash',cash:q.payment!=='points'}
    const res=await fetch('/api/compare',{method:'POST',headers:{'Content-Type':'application/json','X-PointPilot':'compare'},body:JSON.stringify(payload)})
    if(!res.ok)throw new Error(res.status)
    const result=await res.json()
    if(id!==scanId)return
    routeData=result.results
    if(Object.keys(routeData).length)rememberCheck(q,routeData)
    inventory=loadInventory(input,routeData)
    coverage=result.coverage||{}
    searchIssue=result.errors.length?'Could not check '+result.errors.join(', ')+'. Other results are still shown.':''
  }catch{
    if(id===scanId)searchIssue='Could not finish the route scan. Showing the downloaded feeds.'
  }finally{
    if(id===scanId){
      isScanning=false
      updateAlerts()
      updateTravelAlerts(true)
      saveComparison()
      if(tab==='compare')renderCompare()
      if(tab==='favourites')renderFavourites()
    }
  }
}
function renderCompare(){
  if(!input){
    $('results').innerHTML=empty('Waiting for sources','The comparison will appear when the local server responds.')
    return
  }
  if(!trip)setTrip({origin:'',destination:'',date:today(),cabin:'Economy'})
  if(!$('tripForm'))drawCompareForm()
  const submit=$('tripForm').querySelector('button')
  submit.disabled=isScanning
  submit.innerHTML=isScanning?'Checking…':icon('swap')+' Compare'
  const inv=Object.keys(routeData).length?loadInventory(input,routeData):inventory
  const q=trip
  $('budget').hidden=q.payment==='cash'
  if(isScanning){
    $('tools').textContent=''
    $('results').innerHTML=empty('Checking configured sources…','Results will appear once the fare checks finish.')
    return
  }
  calendarDays=travelDates(q).map(d=>{
    const groups=q.origin&&q.destination?compareTrips(inv,{...q,...d},rates(),saved.values,saved.budget?plan:null):[]
    return {...d,groups,best:bestCash(groups,q),awards:groups.reduce((n,g)=>n+g.awards.length,0)}
  })
  const dayChoice=calendarDays.find(d=>d.date===activeDeparture)||calendarDays[0]
  tripGroups=dayChoice?.groups||[]
  const count=tripGroups.reduce((n,g)=>n+g.awards.length,0)
  const cashCount=q.payment==='points'?0:tripGroups.filter(g=>g.lowest).length
  const dateLabel=when(dayChoice?.date||q.date,true)+(dayChoice?.back?' – '+when(dayChoice.back,true):' · One way')
  otherDates=suggestions(inv,q,saved.budget&&q.payment!=='cash'?plan:null)
    .filter(o=>o.date!==q.date||(o.returnDate||'')!==q.back)
    .sort((a,b)=>Math.abs(Date.parse(a.date)-Date.parse(q.date))-Math.abs(Date.parse(b.date)-Date.parse(q.date))).slice(0,5)
  const src=Object.keys(input.publishers)
  const unavailable=src.filter(k=>input.errors[k]).map(k=>input.publishers[k].name)
  const scan=Object.entries(routeData).filter(([,f])=>freshSearch(f))
  const extra=scan.flatMap(([,f])=>f.value.pages||[])
  const status=[
    isScanning?'Checking configured sources…':input.pending.length?'Updating feeds…':'',
    cal()?'Airport directory available':'Airport directory unavailable',
    extra.length?extra.length+' route pages checked':'',
    input.searchSeats?'Seats.aero configured':''
  ].filter(Boolean)
  const prices=saved.priceHistory[travelKey(q)]||[]
  const lowestDay=calendarDays.filter(d=>d.best).sort((a,b)=>a.best.total-b.best.total)[0]
  const coverageRows=Object.entries(coverage).map(([label,state])=>`<p>${esc(label)} · ${esc(state)}</p>`)
  for(const provider of input.searchCash||[]){
    if(q.payment!=='points' && !scan.some(([label])=>label.startsWith(provider)) && !searchIssue){
      coverageRows.push(`<p>${esc(provider)} · ${isScanning?'Checking':'Select Compare to check this provider'}</p>`)
    }
  }
  $('tools').innerHTML=`<div class="compare-meta">${esc(status.join(' · '))} ${button('sources','Sources','info','text')}</div>
    ${unavailable.length||searchIssue?`<p class="partial">${unavailable.length?'Unavailable or cached · '+esc(unavailable.join(', '))+'  ':''}${esc(searchIssue)}</p>`:''}
    ${scan.length||coverageRows.length?`<details class="scan"><summary>Route search coverage</summary>${coverageRows.join('')}${scan.map(([label,f])=>`<p>${esc(label)} · ${f.value.rows.length} award offers · ${f.value.cash.length} cash offers before filtering ${f.value.partial?' · partial results':''}${(f.value.pages||[]).map(p=>' '+link(p.url,p.status)).join('')}</p>`).join('')}</details>`:''}
    ${calendarDays.length>1?`<div class="fare-calendar" role="group" aria-label="Flexible date prices">${calendarDays.map(d=>`<button type="button" class="outline" data-act="fareDay" data-id="${d.date}" aria-pressed="${d===dayChoice}">
      <b>${when(d.date)}${d.back?' – '+when(d.back):''}</b>
      ${q.payment==='points'?'':`<span>${d.best?(d.best.estimated?'Est. ':'')+gbp(d.best.total):'No cash quote'}${d===lowestDay?' · Lowest':''}</span>`}
      ${q.payment==='cash'?'':`<small>${d.awards} reward options</small>`}</button>`).join('')}</div>`:''}
    <div class="toolbar"><div><h2>${esc(q.origin||'Anywhere')} → ${esc(q.destination||'Anywhere')}</h2>
    <p>${dateLabel} · ${esc(q.cabin)} · ${q.travellers} traveller${q.travellers===1?'':'s'}${q.payment==='cash'?'':' · '+count+' reward option'+(count===1?'':'s')}${q.payment==='points'?'':' · '+cashCount+' cash fare'+(cashCount===1?'':'s')}</p></div>
    <div class="options">${q.origin&&q.destination?button('fareWatch','Track this trip','bell'):''}
    ${q.payment==='cash'?'':`<label class="sort">${icon('sort',16)}<select id="rankby" aria-label="Sort comparison">${opt('amex','Value per Amex point',q.rank)}${opt('programme','Value per programme point',q.rank)}${opt('cost','Lowest points cost',q.rank)}${q.payment==='points'?'':opt('cash','Lowest cost (cash only)',q.rank)}${opt('outlay','Lowest cash incl. points bookings',q.rank)}</select></label>`}</div></div>
    <p class="compare-note">${q.strict?'Airport codes must match.':'Nearby airports are grouped by city where supported.'} Prices cover the party. Estimates use advertised per-person prices or your extras allowance. Missing baggage, seat or fare conditions can affect the final price.</p>
    ${prices.length?`<details class="scan price-history"><summary>Price history · ${prices.length} observation${prices.length===1?'':'s'}</summary>
      <ul>${prices.map(p=>`<li>${stamp(p.at)} · ${p.estimated?'Est. ':''}${gbp(p.total)} · ${esc(p.provider)} · ${when(p.date)}</li>`).join('')}</ul></details>`:''}`
  if($('rankby'))$('rankby').onchange=e=>{trip.rank=e.target.value;saveComparison();renderCompare()}
  $('results').innerHTML=`${tripGroups.slice(0,listSize).map(compareGroup).join('')||
    empty(comparisonSubmitted?'No verified flights found':'Search for a flight',
      input.offline?'Offline mode shows only recent verified results from this tab.':
      !(input.searchCash?.length||input.searchSeats)?'Browse offers published by airlines, or connect a provider for live verification.':
      'Choose your locations and travel dates. Verified results require a current quote with flight numbers.',
      inventory.advertisedCount?button('browseOffers','Browse airline offers','plane','primary'):'')}
    ${listSize<tripGroups.length?button('moreTrips','Show more routes','plus'):''}
    ${otherDates.length?`<div class="nearby"><h3>Other published dates</h3><p>Choose a different trip to run a new comparison.</p><div>
      ${otherDates.map((o,i)=>button('alternate',o.origin+' → '+o.destination+' · '+when(o.date)+(o.returnDate?' – '+when(o.returnDate):'')+(o.points?' · Points':' · Cash'),'','outline',i)).join('')}
    </div>`:''}`
}
function compareGroup(g){
  const d=code=>inventory.places[code]?.name||code
  const range=(v,upper=v)=>v==null?'—':num(v)+(upper&&upper!==v?'–'+num(upper):'')
  const pence=pair=>pair?pair[0].toFixed(2)+(pair[0]!==pair[1]?'–'+pair[1].toFixed(2):'')+'p':'—'
  const winner=trip.rank==='amex'?'perAmex':'pp'
  const fare=trip.payment==='points'?null:g.lowest
  const total=fare?cashTotal(fare,trip):null
  const cashMarkup=fare?`<div class="cashlist"><div><b>${total.estimated?'Est. ':''}${gbp(total.total)}</b>
    <span>${esc(fare.name)}${fare.seller?' · '+esc(fare.seller):''}</span>
    <small>${flightNumbers(fare)}</small>
    <small>${esc([fare.origin+' → '+fare.destination,fare.stops===0?'Direct':fare.stops>0?fare.stops+' stop(s) max':null,
      fare.duration?Math.floor(fare.duration/60)+'h '+fare.duration%60+'m max':null,fare.provider,
      fare.fetched||fare.snapshotFetched?'Checked '+stamp(fare.fetched||fare.snapshotFetched):fare.checked?'Observed '+when(fare.checked):null].filter(Boolean).join(' · '))}</small>
    ${total.extras?`<small>${gbp(total.fare)} fare + ${gbp(total.extras)} estimated extras</small>`:''}
    <small>Checked bag ${fare.checkedBagIncluded?'included':fare.checkedBagFee!=null?gbp(fare.checkedBagFee)+' quoted':'details at seller'} · ${fare.refund&&fare.refund!=='UNKNOWN'?'Refund '+esc(fare.refund.toLowerCase().replaceAll('_',' ')):'Refund terms at seller'}</small>
    ${booking(fare,null,true)}</div></div>`:''
  let cashPosition=0
  if(trip.rank==='cost') cashPosition=g.awards.length
  if(trip.rank==='outlay' && fare){
    const position=g.awards.findIndex(o=>fareSortPrice(o,'outlay')>=total.total)
    cashPosition=position<0?g.awards.length:position
  }
  return `<section class="panel matchup">
    <div class="matchhead"><div><h3>${esc(d(g.origin))} → ${esc(d(g.destination))}</h3>
      <p>${trip.payment==='cash'?'Lowest verified cash fare found':g.reference?'Comparing against '+gbp(g.reference)+' · lowest verified cash fare':'No verified cash fare for this trip.'}</p></div>
    </div>
    ${cashPosition===0?cashMarkup:''}
    ${g.awards.length?`<div class="matchrow matchtitles"><span>Programme & source</span><span>Points + fees</span><span>All-Amex cost</span><span>Per point</span><span>Per Amex point</span></div>
      ${g.awards.map((o,index)=>`${index>0&&cashPosition===index?cashMarkup:''}<div class="matchrow">
        <div><b>${esc(name(o.program))}</b> ${o.guide?'<span class="chip c3">Guide</span>':(trip.rank==='amex'||trip.rank==='programme')&&o===g.best&&g.awards.filter(a=>!a.guide&&a[winner]).length>1?'<span class="chip c0">Best value</span>':''}
        <small>${esc(o.origin+' → '+o.destination)} · ${o.combined?'Two singles':'Provider-checked fare'}</small>
        <small>${flightNumbers(o)}</small>
        <small>${esc(o.provider)}${o.checked?' · '+when(o.checked):''}${o.operator?' · '+esc(o.operator):''}</small>
        ${booking(o)}</div>
        <div data-field="Points + fees"><b>${range(o.points,o.peak)} ${o.points?units(o.program):''}</b><small>${o.fees==null?'Fees unknown':'+ '+gbp(o.fees)}${trip.travellers>1&&o.seats==null?' · Confirm seats':''}</small></div>
        <div data-field="All-Amex cost">${range(o.amex,o.upperAmex)}<small>${o.amex?'UK points':'No known transfer'}</small></div>
        <div data-field="Per point" class="${winner==='pp'?'keyvalue':''}">${pence(o.pp)}</div>
        <div data-field="Per Amex point" class="${winner==='perAmex'?'keyvalue':''}">${pence(o.perAmex)}</div>
        ${funding(o.program,o)}
        ${o.equivalent!=null||o.net!=null?`<p class="matchdetail">${o.net!=null?'Cash saved after fees '+gbp(o.net):''}
          ${o.equivalent!=null?(o.net!=null?' · ':'')+'Cost using My points values '+gbp(o.equivalent)+(o.peak?' at peak':''):''}</p>`:''}
      </div>`).join('')}`:trip.payment==='cash'?'':`<p class="matchfoot">${saved.budget?'No reward fares fit your points budget for this trip.':'No reward availability reported for this trip.'}</p>`}
    ${cashPosition>0&&cashPosition===g.awards.length?cashMarkup:''}
  </section>`
}
function flightNumbers(row){
  return esc(row.flightNumbers.join(', ')+(row.returnFlightNumbers?.length?' · Return '+row.returnFlightNumbers.join(', '):''))
}
function fareSource(row){
  const source=row.airlinePublished?'Airline-published offer':flightNumbers(row)
  return source+' · Checked '+stamp(row.fetched)
}

function renderFlights(){
  const isSaved=tab==='saved'
  const f=isSaved?{payment:'both'}:filters
  const order=r=>{
    const code=pictureCode(r)
    if(r.origin==='LHR' && r.program==='virginatlantic' && code==='LAX') return 1.5
    if(r.origin==='LHR' && r.program==='virginatlantic' && code==='CPT') return 4.5
    if(r.program==='tap' && code==='BER') return 7.5
    return r.origin==='LON' && photos.includes(code)?photos.indexOf(code):-1
  }
  visible=filterRoutes(inventory,f,saved.budget&&!isSaved?plan:null,sort).filter(r=>!isSaved || stored(r.id))
  visible.sort((a,b)=>{
    const alpha=city(a.destination).localeCompare(city(b.destination))
    if (sort==='name') return alpha
    if (sort==='availability') return b.days.length-a.days.length || alpha
    if (['cash','cost','outlay'].includes(sort)){
      return fareSortPrice(a.cheapest,sort,a.cashOnly)-fareSortPrice(b.cheapest,sort,b.cashOnly) || alpha
    }
    if (sort==='soon') return a.days[0].localeCompare(b.days[0]) || alpha
    const x=order(a),y=order(b)
    return (x===-1?999:x)-(y===-1?999:y) || b.days.length-a.days.length || alpha
  })
  if(!isSaved && f.payment==='both' && sort==='popular'){
    const cash=visible.filter(r=>r.cashOnly)
    const awards=visible.filter(r=>!r.cashOnly)
    visible=[]
    for(let i=0;i<awards.length || i<cash.length*2;i+=2){
      visible.push(...awards.slice(i,i+2))
      if(cash[i/2])visible.push(cash[i/2])
    }
  }
  const n=visible.length
  const active=!isSaved && Object.entries(f).some(([key,value])=>key!=='payment' && value)
  const extra=['program','limit','wallet','trip'].filter(k=>f[k]).length
  $('filterCount').textContent=extra||''
  $('dates').textContent=dateLabel(filters)
  $('dates').closest('button').title=dateLabel(filters,true)
  const unavailable=isSaved?saved.bookmarks.filter(id=>!visible.some(r=>r.id===id)):[]
  $('tools').innerHTML=`<div class="toolbar">
    <div class="heading"><h2>${isSaved?'Saved routes':'Available routes'}</h2><span class="count">${num(n)}</span>
    ${active?button('reset','Clear','','text'):''}</div>
    <div class="options">${!isSaved?button('saveFavourite','Save search','star','outline track')+button('watch','Track search','bell','outline track'):''}
    ${!isSaved?`<select id="payment" aria-label="Payment type">${[['both','Cash or points'],['cash','Cash only'],['points','Points only']].map(([k,v])=>opt(k,v,f.payment)).join('')}</select>`:''}
    ${!isSaved?`<label class="verified-filter"><input id="verifiedOnly" type="checkbox" ${f.verifiedOnly?'checked':''}> Live verified only</label>`:''}
    ${!isSaved?button('compareCash','Search by date','date'):''}
    <label class="sort">${icon('sort',16)}<select aria-label="Sort routes" id="sort">${[['popular','Featured'],['soon','Soonest'],...(f.payment!=='cash'?[['cost','Lowest points cost'],['outlay','Lowest cash incl. points bookings']]:[]),...(f.payment!=='points'?[['cash','Lowest cost (cash only)']]:[]),['availability','Most dates'],['name','Destination A–Z']].map(([k,v])=>opt(k,v,sort)).join('')}</select></label>
    <div class="toggle">${['grid','list'].map(k=>button(k,k+' view',k,'only '+(layout===k?'chosen':''))).join('')}</div></div>
    </div>${unavailable.map(id=>`<div class="notice">${esc(id.split('|').slice(0,3).join(' · '))} · No recent availability ${button('save','Remove','','text',id)}</div>`).join('')}`
  if (!n) {
    $('results').innerHTML=input?.pending.length&&!inventory.routes.length?empty('Checking airline offers…','Available offers will appear as each airline responds.'):
      isSaved?empty('No available saved routes','Use the bookmark on any route to save it here.',button('home','Explore flights','plane','primary')):
      f.verifiedOnly?empty('No verified flights','Run an exact-date search with a connected provider or browse published offers.',button('browseOffers','Browse airline offers','plane','primary')):
      f.payment==='cash'?empty('No matching cash fares','Try other dates, airports or cabins.',button('compareCash','Search by date','date','primary')):
      saved.budget?empty('No priced routes fit this budget','Adjust your points or filters. Unpriced routes are hidden.',button('clearBudget','Turn off budget','','primary')):
      active?empty('No matching routes','Try a wider date range or a different cabin.',button('reset','Clear filters','','primary')):
      empty('No current flight offers','Refresh airline sources or search for specific dates.',button('refresh','Refresh sources','refresh','primary'))
    return
  }
  $('results').innerHTML=`${visible.some(r=>r.cheapest.airlinePublished)?'<p class="browse-note">Airline-published offers show the advertised fare. Check availability and the final price on the airline’s site.</p>':''}
    <div class="cards ${layout}">${visible.slice(0,page).map(card).join('')}</div>
    ${page<n?`<div class="more">${button('more','Show more routes','plus')}<span>Showing ${num(page)} of ${num(n)}</span></div>`:''}`
}
function photo(r){
  const img=photos.includes(pictureCode(r))?`<img src="photos/${pictureCode(r)}.webp" alt="" loading="lazy">`:''
  return `<div class="photo region${r.destination.charCodeAt(0)%4}">${img||`<span class="fallback">${esc(r.destination)}</span>`}
   <span class="pair">${esc(r.origin)} ${icon('plane',15)} ${esc(r.destination)}</span>
   ${button('save',stored(r.id)?'Remove bookmark':'Save route','bookmark','only mark '+(stored(r.id)?'on':''),r.id)}</div>`
}
function cost(r,o){
  if(r.cashOnly)return `<small>${o.returnDate?'Return':'One way'}${o.travellers>1?' for '+o.travellers:''} </small><strong>${gbp(o.cash)}</strong>`
  if (!o.points) return 'Check programme'
  return `<small>${o.returnDate?'Return from':'From'} </small><strong>${num(o.points)}</strong> ${units(r.program)}${o.fees!=null?' <small>+ '+gbp(o.fees)+'</small>':''}`
}
function card(r){
  const specific=tab==='flights' && filters.departures?.length
  const dates=specific?r.days.slice(0,2).map(d=>when(d)).join(', ')+(r.days.length>2?'…':''):
    when(r.days[0])+(r.days.length>1?' – '+when(r.days.at(-1)):'')
  return `<article class="card">
    ${photo(r)}
    <div class="body">
      <div class="line"><h3>${esc(city(r.destination))}</h3><span class="quiet">${esc(country(r.destination))}</span></div>
      <div class="origin">From ${esc(city(r.origin))} <span>·</span> ${esc(r.name)}${r.cashOnly?' · Cash fare':''}</div>
      <div class="chips">${r.cabins.map(c=>`<span class="chip c${CABINS.indexOf(c)}">${esc(c)}</span>`).join('')}</div>
      <div class="availability">${icon('date',16)} ${dates}<i></i>${specific&&filters.returnDate?'Back '+when(filters.returnDate):num(r.days.length)+' date'+(r.days.length===1?'':'s')}</div>
      <div class="origin">${fareSource(r.cheapest)}</div>
      ${funding(r.program,r.cheapest,true)}
      ${booking(r.cheapest,r,r.cashOnly,true)}
    </div>
    <div class="cost"><span>${cost(r,r.cheapest)}</span>
    <button type="button" aria-label="View ${esc(routeName(r))} dates" data-act="detail" data-id="${esc(r.id)}">${icon('arrow',21)}</button></div>
  </article>`
}
const favouriteRanks=[
  ['cash','Cheapest cash fares'],
  ['cost','Lowest points cost'],
  ['outlay','Lowest fees on rewards'],
  ['value','Best value per point']
]
function ranksFor(payment){
  return favouriteRanks.filter(([rank])=>payment==='cash'?rank==='cash':payment==='points'?rank!=='cash':true)
}
const favouriteRoute=f=>[f.origin||'Anywhere',f.destination||'Anywhere'].join(' → ')
const favouriteKey=f=>JSON.stringify(Object.entries(f).map(([key,value])=>[key,
  key==='departures'?[...value].sort():typeof value==='string'?norm(value):value]).sort(([a],[b])=>a.localeCompare(b)))
function favouriteSummary(f){
  return [dateLabel(f,true)||'Any dates',f.cabin||'All cabins',
    f.trip==='return'?'Return only':f.trip==='one-way'?'One way only':'',
    f.payment==='cash'?'Cash only':f.payment==='points'?'Points only':'Cash or points',
    f.program&&name(f.program),f.wallet==='amex'?'Amex UK':f.wallet==='avios'?'Avios':'',
    f.limit&&(f.exact?'Exactly ':'Up to ')+num(f.limit)+' pts',f.budget&&'My points budget',
    f.verifiedOnly&&'Live verified only'].filter(Boolean).join(' · ')
}
function saveFavourite(){
  const query=Object.fromEntries(Object.entries({...filters,budget:saved.budget})
    .filter(([,value])=>Array.isArray(value)?value.length:value))
  const key=favouriteKey(query)
  if(saved.favourites.some(f=>favouriteKey(f.query)===key)){
    location.hash='favourites'
    toast('This search is already in Favourites')
    return
  }
  modal('Save search',`<p>${esc(favouriteRoute(query))}</p><p class="browse-note">${esc(favouriteSummary(query))}</p>
    <div class="formgrid"><label class="wide">Name<input name="name" required maxlength="130" value="${esc(favouriteRoute(query))}"></label></div>`,
    'favouriteForm','Save to Favourites')
  $('favouriteForm').onsubmit=e=>{
    e.preventDefault()
    e.stopPropagation()
    const title=e.target.elements.name.value.trim()||favouriteRoute(query)
    const options=ranksFor(query.payment)
    const rank=options.some(([key])=>key===sort)?sort:options[0][0]
    saved.favourites.push({id:crypto.randomUUID(),title,query,rank})
    persist()
    dialog.close()
    location.hash='favourites'
    toast('Search saved in Favourites')
  }
}
function favouriteFare({route,fare},budget){
  const travellers=fare.travellers||1
  const price=route.cashOnly
    ? `<strong>${gbp(fare.cash/travellers)}</strong> <small>per person${travellers>1?' · '+gbp(fare.cash)+' for '+travellers:''}</small>`
    : cost(route,fare)
  return `<li>
    <div><b>${when(fare.date,true)}${fare.returnDate?' – '+when(fare.returnDate,true):''}</b>
    <p>${esc(routeName(route))} (${esc(route.origin)} → ${esc(route.destination)})</p>
    <p>${esc(fare.cabin)} · ${fare.returnDate?'Return':'One way'} · ${esc(fare.name||fare.provider)}</p>
    <small>${fareSource(fare)}${!fare.airlinePublished&&fare.name!==fare.provider?' · '+esc(fare.provider):''}</small></div>
    <div class="favourite-price">${price}
    ${fare.cashQuote?`<p class="figure">${fare.value.toFixed(2)}p per point</p><small>Compared with ${gbp(fare.cash)} cash</small>`:''}
    ${funding(route.program,fare,true,budget)}</div>
    <div>${booking(fare,route,route.cashOnly)}${fare.cashQuote?booking(fare.cashQuote,null,true,true):''}</div>
  </li>`
}
function renderFavourites(){
  if(!saved.favourites.length){
    $('results').innerHTML=empty('No favourite searches','Set your filters on Flights and select Save search.',
      button('home','Explore flights','plane','primary'))
    return
  }
  const checked=Object.fromEntries(Object.values(recentChecks).flatMap((entries,index)=>
    Object.entries(entries).map(([key,entry])=>[index+'|'+key,entry])))
  const current=input?loadInventory(input,{...checked,...routeData}):inventory
  const focusedRank=document.activeElement?.dataset.favouriteRank
  $('results').innerHTML=saved.favourites.map(({id,title,query,rank})=>{
    const dates=favouriteDates(current,query,rank,query.budget?plan:null)
    const ranks=ranksFor(query.payment)
    return `<section class="panel favourite" aria-labelledby="favourite-${esc(id)}">
      <div class="favourite-header">
        <div><h2 id="favourite-${esc(id)}">${esc(title)}</h2>${title!==favouriteRoute(query)?`<p>${esc(favouriteRoute(query))}</p>`:''}
        <p>${esc(favouriteSummary(query))}</p></div>
        <div class="options">${button('openFavourite','Open search','arrow','outline',id)}
        ${button('removeFavourite','Remove','','text',id)}</div>
      </div>
      <div class="favourite-controls">
        <h3>Suggested dates</h3>
        ${ranks.length>1?`<label>Rank by <select data-favourite-rank="${esc(id)}" aria-label="Rank deals for ${esc(title)}">
          ${ranks.map(([key,label])=>opt(key,label,rank)).join('')}
        </select></label>`:''}
      </div>
      ${dates.length?`<ol class="favourite-dates">${dates.map(deal=>favouriteFare(deal,!!query.budget)).join('')}</ol>`:`<p class="favourite-empty">${input?.pending.length?'Checking flight sources…':
        rank==='value'?'Compare cash and reward fares for the same route, dates and cabin to find the value per point.':
        'No current fares match this search and ranking. Check again after the next refresh, or use another ranking.'}</p>`}
    </section>`
  }).join('')
  if(focusedRank)document.querySelector(`[data-favourite-rank="${CSS.escape(focusedRank)}"]`)?.focus()
}
function renderValue(){
  const inv=Object.keys(routeData).length?loadInventory(input,routeData):inventory
  const all=offers(inv).filter(o=>!saved.budget||plan(o.program,o.points))
  const data=all.filter(o=>!valueType || o.kind===valueType)
  const amex=rates()
  function row(o,idx){
    const need=amexCost(o.program,o.peak||o.points,amex)
    return `<article class="deal">
      <span class="rank">${idx+1}</span>
      <div class="grow"><h3>${esc(o.hotel||o.title||routeName(o))}</h3>
       <p>${esc(o.name||name(o.program))} · ${esc(o.cabin)} · ${when(o.date,true)}${o.returnDate?' – '+when(o.returnDate,true):''}</p>
       <p>${esc(o.provider)} · ${when(o.checked,true)}${o.gross?' · Gross, fees unknown':''}</p>
       ${o.cashQuote?`<p>${flightNumbers(o)} · Checked ${stamp(o.fetched)}</p><p>${booking(o.cashQuote,null,true)} · same dates and cabin</p>`:''}
       ${o.kind==='flight'?booking(o):''}
       ${funding(o.program,o)}
      </div>
      <div><b>${gbp(o.cash)} cash</b><p>${num(o.points)}${o.peak?'–'+num(o.peak):''} ${units(o.program)} ${o.fees!=null?'+ '+gbp(o.fees):''}</p>
         ${need?`<p>${o.peak?'Up to ':''}${num(need)} Amex pts</p>`:''}</div>
      <div class="figure">${o.value.toFixed(2)}${o.upper?'–'+o.upper.toFixed(2):''}p<small>per ${units(o.program)==='Avios'?'Avios':'point'}</small></div>
      <div>${o.kind==='hotel'?link(o.url||byId[o.program]?.url,'Check'):''}</div>
     </article>`
  }
  $('tools').innerHTML=`<div class="toolbar"><h2>Value rankings</h2><div class="options"><select id="type" aria-label="Offer type">${[['','All comparisons'],['flight','Flight quotes'],['hotel','Hotel quotes']].map(([k,l])=>opt(k,l,valueType)).join('')}</select></div></div>`
  $('results').innerHTML=data.length?`<div class="panel">${data.slice(0,page).map(row).join('')}</div>${page<data.length?button('more','More quotes','plus'):''}`:
    empty('No matching comparisons','Search for a verified cash and reward fare for the same dates and cabin.','<a href="#compare">Open Compare</a>')
}
function renderAlerts(resultsOnly=false){
  const group=conversions(wallet,amount,bonus,saved.values).filter(p=>!category || p.kind===category)
  const feed=input?.feeds.bonuses
  const fresh=feed && Date.now()/1000-feed.fetched<=86400
  if (!resultsOnly) $('tools').innerHTML=`<div class="toolbar"><h2>Tracked searches</h2>${button('home','Track a route','plus')}</div>
  ${saved.watches.length?`<div class="panel">${saved.watches.map((w,i)=>`<div class="watch"><b>${esc(watchName(w))}</b>${button('openWatch',watchMatches[i]+' matches','arrow','text',i)} ${button('deleteWatch','Remove alert','close','bare only',i)}</div>`).join('')}</div>`:'<p>Choose Track search on Flights to see matching routes here. Alerts update while PointPilot is open.</p>'}
  ${saved.fareAlerts.length?`<h3 class="subheading">Price and award alerts</h3><div class="panel">${saved.fareAlerts.map((w,i)=>`<div class="watch">
    <div class="grow"><b>${esc(w.query.origin)} → ${esc(w.query.destination)} · ${when(w.query.date)}${w.query.back?' – '+when(w.query.back):''}</b>
    <p>${w.target?'Cash target '+gbp(w.target):''}${w.target&&w.award?' · ':''}${w.award?'Award availability':''} · ${w.query.travellers} traveller(s)</p>
    <p>${w.hit?'<strong>Match found</strong> · ':''}${esc(w.status||'Waiting for results')}${w.at?' · '+stamp(w.at):''}</p></div>
    ${w.query.date>=today()?button('checkFareWatch','Check trip','','text',i):'<small>Travel date passed</small>'}
    ${button('deleteFareWatch','Remove price alert','close','bare only',i)}</div>`).join('')}</div>`:''}
  <h3 class="subheading">UK transfer bonuses</h3>
  ${bonus.map(b=>`<div class="notice"><b>+${num(b.percent)}% · ${esc(b.wallet==='amex'?'Amex':'Avios')} → ${esc(b.to)}</b> Until ${when(b.end,true)} ${link(b.url,'Terms')}</div>`).join('')||`<div class="notice">${icon('info')} ${fresh?'No active UK bonuses reported for Amex or Avios. Checked '+stamp(feed.fetched)+'.':'Bonus feed unavailable or stale. Standard rates shown.'} ${link(PROMOS,'Source')}</div>`}
  <div class="toolbar"><h2>Best conversions</h2>${button('wallet','Edit values','sliders')}</div>
  <div class="panel control">
    <label>Points currency<select id="wallet">${opt('amex','Amex UK Membership Rewards',wallet)}${opt('avios','British Airways Avios',wallet)}</select></label>
    <label>Points to convert<input id="amount" type="number" min="0" step="1" max="999999999" value="${amount}"></label>
    <label>Partner type<select id="category">${[['','All partners'],['Airline','Airlines'],['Hotel','Hotels'],['Other','Other']].map(([k,v])=>opt(k,v,category)).join('')}</select></label>
  </div>`
  $('results').innerHTML=`<p>Ranked by estimated value per point transferred using your editable valuations. Check eligibility, minimums and any bonus terms with ${link(wallet==='amex'?AMEX:COMBINE,wallet==='amex'?'Amex UK':'British Airways')}.</p>
    <div class="panel" id="convert">${group.map(p=>`<div class="transfer">
      <span class="badge">${icon(p.kind==='Hotel'?'hotel':p.kind==='Other'?'wallet':'plane',22)}</span>
      <div class="grow"><b>${link(p.url,p.name)}</b>${p.bonus?' <span class="chip c1">+'+num(p.bonus.percent)+'%</span>':''}<p>${esc(p.speed)} · minimum ${num(p.min)} · steps of ${num(p.step)}</p></div>
      <div>${p.from} → ${num(p.to*(1+(p.bonus?.percent||0)/100))}<p>${num(p.worth)}p per partner point</p></div>
      <div><b>${p.receive?num(p.receive)+' '+units(p.id):'Below minimum'}</b><p>${num(amount-p.spend)} left over</p></div>
      <div class="figure">${p.value.toFixed(2)}p<small>${gbp(p.receive*p.worth/100)} total</small></div>
    </div>`).join('')||empty('No transfers in this category','Try another currency or partner type.')}</div>`
}

const dialog=$('dialog')
function modal(title,body,form='',submit='Apply'){
  dialog.innerHTML=`<div class="modalHeader"><h2 id="modalTitle">${esc(title)}</h2>${button('close','Close','close','bare only')}</div>`+
    (form?`<form id="${form}">${body}<div class="modalActions">${button('close','Cancel','','bare')}<button class="primary">${submit}</button></div></form>`:body)
  if (!dialog.open) dialog.showModal()
}
function detail(r,preferred){
  if (!r) return
  modalRoute=r
  selectedDate=preferred||r.days[0]
  month=selectedDate.slice(0,7)
  modal(routeName(r),`<div class="origin">${esc(r.name)} · ${esc(r.provider)} · ${num(r.days.length)} reported dates</div>
    <div id="calendar"></div><div id="daily"></div>
    <div class="notice">${r.provider==='RewardFlights'?'Metro codes include nearby airports. Calendar entries are snapshots. Guide prices vary by date and airport.':'Prices and seats may change. Check all charges with the programme.'}</div>
    <div class="modalActions">${button('routeWatch','Track route','bell')}</div>`)
  calendar()
}
function monthDates(m){
  const first=Date.parse(m+'-01')
  return Array.from({length:31},(_,i)=>asDate(first+day*i)).filter(d=>d.startsWith(m))
}
function monthGrid(dates,renderDay){
  const offset=(new Date(dates[0]).getUTCDay()+6)%7
  return ['Mo','Tu','We','Th','Fr','Sa','Su'].map(d=>'<span>'+d+'</span>').join('')+
    '<span></span>'.repeat(offset)+dates.map(renderDay).join('')
}
function calendar(){
  const r=modalRoute
  const months=[...new Set(r.days.map(d=>d.slice(0,7)))]
  const days=monthGrid(monthDates(month),(d,i)=>
    `<button type="button" data-act="day" data-id="${d}" ${!r.days.includes(d)?'disabled':''} aria-label="${when(d,true)}" aria-pressed="${selectedDate===d}">${i+1}</button>`)
  $('calendar').innerHTML=`<div class="month">
    <button type="button" data-act="prev" aria-label="Previous month" ${month===months[0]?'disabled':''}>${icon('left')}</button>
    <select aria-label="Travel month" id="month">${months.map(m=>opt(m,new Date(m+'-01').toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'}),month)).join('')}</select>
    <button type="button" data-act="next" aria-label="Next month" ${month===months.at(-1)?'disabled':''}>${icon('right')}</button></div>
    <div class="days">${days}</div>`
  const opts=r.options.filter(o=>o.date===selectedDate)
  const amex=rates()
  $('daily').innerHTML=`<h3>${when(selectedDate,true)} · ${opts[0].returnDate?'Return trip':'One way'}</h3>
    ${opts.map((o,i)=>{
      const need=amexCost(r.program,o.points,amex)
      const canPay=plan(r.program,o.points)
      return `<div class="dayrow">
      <div><b>${esc(o.cabin)}</b>
      <p>${fareSource(o)}</p>
      ${o.returnDate?'<p>Returning '+when(o.returnDate,true)+(o.combined?' · Two singles':'')+'</p>':''}
      <p>${r.cashOnly?gbp(o.cash)+(o.travellers>1?' for '+o.travellers+' travellers':' · Cash fare'):
        num(o.points)+' '+units(r.program)+(o.fees!=null?' + '+gbp(o.fees):' · fees unknown')}</p>
      ${o.operator||o.seats||o.checked?`<p>${esc([o.operator,o.seats?o.seats+' seats':'',o.checked?'Checked '+when(o.checked,true):''].filter(Boolean).join(' · '))}</p>`:''}
      ${funding(r.program,o)||(need?`<p>${o.guide?'From ':''}${num(need)} Amex pts${canPay?' · Within budget at this price':''}</p>`:'')}
      ${booking(o,r,r.cashOnly)}
      </div><div class="dayactions">${button('trip','Compare flights','swap','text',i)}</div></div>`
    }).join('')}`
}
function changeMonth(value) {
  month=value
  selectedDate=modalRoute.days.find(d=>d.startsWith(month))
  calendar()
}
function walletModal(fromBudget){
  const ids=[...new Set([...partners.map(p=>p.id),...Object.keys(input?.programs||{}),...(input?.imports||[]).map(r=>r.program),...Object.keys(saved.balances)])].filter(id=>!byId[id]?.avios)
  const fields=$('budgetForm').elements
  const balances=fromBudget?{amex:+fields.maxAmex.value,avios:+fields.maxAvios.value,mode:fields.mode.value}:saved
  modal('My points',`<p>Enter the most you want to spend per trip. Count shared Avios once. Saved in this browser only.</p>
   <div class="formgrid">${['amex','avios'].map(k=>`<label>${k==='amex'?'Amex UK points':'Avios'}<input type="number" min="0" max="999999999" name="${k}" value="${balances[k]}" required></label>`).join('')}</div>
   <label>How to spend<select name="mode">${modes.map(([k,v])=>opt(k,v,balances.mode)).join('')}</select></label>
   <label class="budget-toggle"><input type="checkbox" name="enabled" ${saved.budget||fromBudget?'checked':''}> Filter results by my points budget</label>
   <details ${fromBudget?'open':''}><summary>Other airline and hotel points</summary>
   <p>Mix modes can use points held with the booking programme and top up with Amex where eligible. Avios only combine across linked Avios clubs.</p>
   ${ids.map(id=>`<label class="worth">${esc(name(id))}<input type="number" min="0" max="999999999" name="balance-${esc(id)}" value="${saved.balances[id]||''}" placeholder="0"></label>`).join('')}
   </details>
   <details><summary>Partner values in pence per point</summary>
   <p>Planning assumptions, not cash redemption guarantees. Adjust these to rank conversions for your own trips.</p>
   ${partners.map(p=>`<label class="worth">${esc(p.name)}<input type="number" min="0" max="1000" step="0.01" name="v-${p.id}" value="${saved.values[p.id]??p.worth}" required></label>`).join('')}
   </details>`,'walletForm','Save changes')
}
function sources(){
  const publishers=Object.entries(input?.publishers||{})
  const feeds=['calendar','bonuses','rates','rooms',...publishers.map(([key])=>key)]
  const titles=['RewardFlights airport directory','UK bonus tracker','Frankfurter FX','Rooms.aero',...publishers.map(([,p])=>p.name)]
  const urls=[REWARD,PROMOS,'https://frankfurter.dev/','https://developers.seats.aero/reference/rooms-getting-started',...publishers.map(([,p])=>p.url)]
  const connected=[...(input?.searchCash||[]),...(input?.searchSeats?['Seats.aero']:[])]
  modal('Data sources',`<p>Flight search providers · ${esc(connected.join(', ')||'None connected. See README.md for setup.')}</p>
  ${feeds.map((k,i)=>{
    const data=input?.feeds[k]
    return `<div class="source">${link(urls[i],titles[i])}<p>${data?'Downloaded '+stamp(data.fetched):[3,4].includes(i)&&!input?.premium?'Optional · no API key':input?.pending.includes(k)?'Refreshing…':'Unavailable'}
    ${input?.errors[k]?' · '+esc(input.errors[k]):''}
    ${data?.value.partial?.length?' · limited pages for '+esc(data.value.partial.join(', ')):''}
    ${data?.value.failed?.length?' · failed for '+esc(data.value.failed.join(', ')):''}
    </p></div>`
  }).join('')}
  <p>Standard ${link(AMEX,'Amex UK')} and ${link(COMBINE,'Avios')} transfer rates. Live verified results require provider flight numbers and a recent availability check.</p>
  ${button('refresh','Refresh sources','refresh','primary')}`)
}
function showFilters(){
  const programs=[...new Set(inventory.routes.map(r=>r.program))]
  if(filters.program&&!programs.includes(filters.program)) programs.push(filters.program)
  modal('Flight filters',`<div class="formgrid">
    <label class="wide">Programme<select name="program"><option value="">All available programmes</option>${programs.map(k=>opt(k,name(k),filters.program)).join('')}</select></label>
    <label class="wide">Trip type<select name="trip">${[['','Any trip'],['one-way','One way'],['return','Return']].map(([k,v])=>opt(k,v,filters.trip)).join('')}</select></label>
    <label>Points currency<select name="wallet">${[['','Any currency'],['amex','Amex UK'],['avios','Avios']].map(([k,v])=>opt(k,v,filters.wallet)).join('')}</select></label>
    <label>Price match<select name="exact">${opt('','Up to',filters.exact)}${opt('yes','Exactly',filters.exact)}</select></label>
    <label class="wide">Programme points<input name="limit" type="number" min="1" max="999999999" value="${esc(filters.limit)}" placeholder="No limit"></label></div>
    <p>Points filters use the quoted award price. Use Points budget to combine balances.</p>${button('reset','Clear flight filters','','text')}`,'filterForm')
}
function withoutDates({from,until,departures,returnDate,...rest}){
  return rest
}
function dates(){
  const now=todayISO()
  const selected=new Set((filters.departures||[]).filter(d=>d>=now))
  const firstMonth=now.slice(0,7)
  let shown=([...selected][0] || (filters.from>=now?filters.from:now)).slice(0,7)
  modal('Travel dates',`
    <div class="dateMode" role="group" aria-label="Choose how to search">
      <button type="button" id="rangeMode">Date range</button>
      <button type="button" id="specificMode">Specific dates</button>
    </div>
    <fieldset id="rangeFields">
      <p>Leave either date blank for an open-ended range.</p>
      <div class="formgrid">
        <label>Earliest departure<input type="date" name="from" min="${now}" value="${filters.from||''}"></label>
        <label>Latest departure<input type="date" name="until" min="${now}" value="${filters.until||''}"></label>
      </div>
    </fieldset>
    <fieldset id="specificFields" hidden disabled>
      <p>Pick one or more departure days, even across months.</p>
      <div class="month">
        <button type="button" id="earlier" aria-label="Previous month">${icon('left')}</button>
        <input type="month" id="pickMonth" min="${firstMonth}" max="9999-12" aria-label="Departure month">
        <button type="button" id="later" aria-label="Next month">${icon('right')}</button>
      </div>
      <div class="days" id="pickDays" role="group" aria-label="Departure days"></div>
      <p class="dateKey">Matching departures with your filters</p>
      <div id="picked" aria-live="polite"></div>
      ${filters.trip==='one-way'?'<p>One way is selected in Flight filters.</p>':
        `<label class="fixedReturn">Return on (optional)<input type="date" name="returnDate" value="${filters.returnDate||''}"></label>`}
    </fieldset>
    ${button('anytime','Any dates','','text')}`,'dateForm')
  const form=$('dateForm'), back=form.elements.returnDate
  const apply=form.querySelector('.primary')
  function updateSelection(){
    const days=[...selected].sort()
    if(back)back.min=asDate(Date.parse(days.at(-1)||now)+day)
    apply.disabled=!days.length
    $('picked').innerHTML=days.map(d=>`<button type="button" data-remove="${d}" aria-label="Remove ${when(d,true)}">${when(d,true)} ${icon('close',13)}</button><input type="hidden" name="departures" value="${d}">`).join('')
    for(const b of $('pickDays').querySelectorAll('button'))b.setAttribute('aria-pressed',selected.has(b.dataset.date))
  }
  function drawMonth(){
    $('pickMonth').value=shown
    $('earlier').disabled=shown===firstMonth
    $('later').disabled=shown==='9999-12'
    const dates=monthDates(shown)
    const query={...withoutDates(filters),departures:dates,returnDate:back?.value}
    const available=new Set(filterRoutes(inventory,query,saved.budget?plan:null).flatMap(r=>r.days))
    $('pickDays').innerHTML=monthGrid(dates,(d,i)=>`<button type="button" data-date="${d}" ${d<now?'disabled':''}
      class="${available.has(d)?'available':''}" aria-label="${when(d,true)}${available.has(d)?', matching departures':''}" aria-pressed="${selected.has(d)}">${i+1}</button>`)
  }
  function setMode(specific){
    $('specificFields').hidden=$('specificFields').disabled=!specific
    $('rangeFields').hidden=$('rangeFields').disabled=specific
    $('specificMode').setAttribute('aria-pressed',specific)
    $('rangeMode').setAttribute('aria-pressed',!specific)
    apply.disabled=false
    if(specific){updateSelection();drawMonth()}
  }
  function shiftMonth(step){
    const d=new Date(shown+'-01')
    shown=asDate(d.setUTCMonth(d.getUTCMonth()+step)).slice(0,7)
    drawMonth()
  }
  $('earlier').onclick=()=>shiftMonth(-1)
  $('later').onclick=()=>shiftMonth(1)
  $('pickMonth').onchange=e=>{
    const value=e.target.value
    if(/^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value>=firstMonth)shown=value
    drawMonth()
  }
  $('pickDays').onclick=e=>{
    const d=e.target.closest('button')?.dataset.date
    if(!d)return
    if(selected.has(d))selected.delete(d)
    else selected.add(d)
    updateSelection()
  }
  $('picked').onclick=e=>{
    const d=e.target.closest('button')?.dataset.remove
    if(!d)return
    selected.delete(d)
    updateSelection()
    const focus=$('pickDays').querySelector('[data-date="'+d+'"]')||$('picked').querySelector('button')||$('pickMonth')
    focus.focus()
  }
  if(back)back.onchange=drawMonth
  $('rangeMode').onclick=()=>setMode(false)
  $('specificMode').onclick=()=>setMode(true)
  setMode(!!filters.departures?.length)
}
function watch(f){
  if(saved.budget)f={...f,budget:true}
  const clean=Object.fromEntries(Object.entries(f).filter(([,v])=>v).sort())
  if (saved.watches.some(w=>JSON.stringify(clean)===JSON.stringify(w))) return toast('Already tracking this search')
  saved.watches.push(clean)
  persist()
  updateAlerts()
  toast('Search added to Alerts')
}
function useFilters(f){
  filters={payment:'both',...f}
  if (filters.payment==='cash' && ['cost','outlay'].includes(sort)) sort='cash'
  if (filters.payment==='points' && sort==='cash') sort='popular'
  saveFlightView()
  for (const k of ['origin','destination','cabin']) $(k).value=filters[k]||''
  page=12
  if(tab!=='flights') location.hash='flights'
  else render()
}
function submit(e){
  e.preventDefault()
  const form=e.target
  const fields=new FormData(form)
  const data=Object.fromEntries(fields)
  if(form.id==='dateForm' && !$('specificFields').disabled){
    data.departures=fields.getAll('departures')
    if(!data.departures.length)return
  }
  if(form.id==='dateForm' && data.from && data.until && data.from>data.until){
    form.elements.until.setCustomValidity('Choose a date on or after the first date.')
    form.elements.until.reportValidity()
    return
  }
  dialog.close()
  switch(form.id){
    case 'dateForm':useFilters({...withoutDates(filters),...data});break
    case 'filterForm':
      if(!data.limit)data.exact=''
      if(data.trip==='one-way')data.returnDate=''
      useFilters({...filters,...data})
      break
    case 'fareWatchForm':
      if(!+data.target && !data.award){toast('Enter a cash target or choose reward availability.');fareWatch();return}
      if(saved.fareAlerts.some(w=>travelKey(w.query)===travelKey(trip) && w.target===+data.target && w.award===!!data.award)){
        toast('Already tracking this trip')
        return
      }
      saved.fareAlerts.push({query:{...trip},target:+data.target,award:!!data.award})
      updateTravelAlerts(true)
      toast('Trip saved in Alerts')
      renderCompare()
      break
    case 'walletForm':
      saved.amex=+data.amex
      saved.avios=+data.avios
      saved.mode=data.mode
      saved.balances=Object.fromEntries(Object.entries(data).filter(([key,v])=>key.startsWith('balance-')&&+v>0).map(([key,v])=>[key.slice(8),+v]))
      for(const p of partners) saved.values[p.id]=+data['v-'+p.id]
      setBudget(!!data.enabled)
      toast('Balances and values saved')
      break
  }
}
function act(action,id){
  const close=()=>dialog.close()
  switch(action){
    case 'browseOffers':
      if(tab==='compare' && comparisonSubmitted){
        useFilters({payment:trip.payment,origin:trip.origin,destination:trip.destination,cabin:trip.cabin,
          departures:[activeDeparture||trip.date],returnDate:calendarDays.find(d=>d.date===activeDeparture)?.back||trip.back})
      }else useFilters({...filters,verifiedOnly:false})
      break
    case 'compareCash':{
      setTrip({origin:filters.origin||'',destination:filters.destination||'',
        date:filters.departures?.[0]||filters.from||today(),returnDate:filters.returnDate,
        cabin:filters.cabin||'Economy',payment:filters.payment})
      location.hash='compare'
      break
    }
    case 'fareDay':activeDeparture=id;listSize=10;saveComparison();renderCompare();break
    case 'fareWatch':fareWatch();break
    case 'deleteFareWatch':saved.fareAlerts.splice(+id,1);persist();updateAlerts();renderAlerts();break
    case 'checkFareWatch':{
      const watch=saved.fareAlerts[+id]
      setTrip({...watch.query,returnDate:watch.query.back})
      trip={...watch.query,payment:watch.award&&watch.target?'both':watch.award?'points':'cash',
        seats:watch.award && Boolean(input?.searchSeats)}
      location.hash='compare'
      runSearch()
      break
    }
    case 'moreTrips':listSize+=20;renderCompare();break
    case 'alternate':{
      const option=otherDates[+id]
      trip={...trip,date:option.date,back:option.returnDate||'',origin:trip.origin||option.origin,destination:trip.destination||option.destination}
      activeDeparture=trip.date
      drawCompareForm()
      runSearch()
      window.scrollTo(0,0)
      break
    }
    case 'refresh':close();refresh(true);break
    case 'close':close();break
    case 'sources':sources();break
    case 'wallet':walletModal(id==='budget');break
    case 'clearBudget':setBudget(false);break
    case 'filters':showFilters();break
    case 'dates':dates();break
    case 'anytime':close();useFilters(withoutDates(filters));break
    case 'swap':useFilters({...filters,origin:filters.destination,destination:filters.origin});break
    case 'reset':close();useFilters({});break
    case 'more':page+=24;render();break
    case 'home':location.hash='flights';break
    case 'grid':
    case 'list':layout=action;saveFlightView();renderFlights();break
    case 'save':
      if(stored(id)) saved.bookmarks=saved.bookmarks.filter(k=>k!==id)
      else saved.bookmarks.push(id)
      persist()
      toast(stored(id)?'Route saved':'Bookmark removed')
      renderFlights()
      break
    case 'watch':watch(filters);break
    case 'saveFavourite':saveFavourite();break
    case 'openFavourite':{
      const {query,rank}=saved.favourites.find(f=>f.id===id)
      const {budget,...f}=query
      sort=rank==='value'?'cost':rank
      if(!!budget!==saved.budget)setBudget(!!budget)
      useFilters(f)
      break
    }
    case 'removeFavourite':
      saved.favourites=saved.favourites.filter(f=>f.id!==id)
      persist()
      renderFavourites()
      break
    case 'routeWatch':
      close()
      watch({origin:modalRoute.origin,destination:modalRoute.destination,
        ...(modalRoute.cashOnly?{payment:'cash'}:{program:modalRoute.program})})
      break
    case 'deleteWatch':saved.watches.splice(+id,1);persist();updateAlerts();render();break
    case 'openWatch':{
      const {budget,...query}=saved.watches[+id]
      if(!!budget!==saved.budget)setBudget(!!budget)
      useFilters({payment:'points',...query})
      break
    }
    case 'detail':detail(visible.find(r=>r.id===id));break
    case 'next':
    case 'prev':{
      const ms=[...new Set(modalRoute.days.map(d=>d.slice(0,7)))]
      changeMonth(ms[ms.indexOf(month)+(action==='next'?1:-1)])
      break
    }
    case 'day':selectedDate=id;calendar();break
    case 'trip':{
      const option=modalRoute.options.filter(o=>o.date===selectedDate)[+id]
      close()
      setTrip({...option,origin:modalRoute.origin,destination:modalRoute.destination,payment:modalRoute.cashOnly?'cash':'both'})
      location.hash='compare'
      runSearch()
      break
    }
  }
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]')
  if (b) act(b.dataset.act,b.dataset.id)
  if (e.target===dialog) {
    const rect=dialog.getBoundingClientRect()
    if (e.clientX<rect.left || e.clientX>rect.right || e.clientY<rect.top || e.clientY>rect.bottom) dialog.close()
  }
})
document.addEventListener('change',({target:t})=>{
  if(t.dataset.favouriteRank){
    const favourite=saved.favourites.find(f=>f.id===t.dataset.favouriteRank)
    favourite.rank=t.value
    persist()
    renderFavourites()
    return
  }
  switch(t.id){
    case 'cabin':filters.cabin=t.value;page=12;saveFlightView();renderFlights();break
    case 'sort':sort=t.value;page=12;saveFlightView();renderFlights();break
    case 'payment':useFilters({...filters,payment:t.value});$('payment')?.focus();break
    case 'verifiedOnly':useFilters({...filters,verifiedOnly:t.checked});$('verifiedOnly')?.focus();break
    case 'month':changeMonth(t.value);break
    case 'type':valueType=t.value;page=12;renderValue();break
    case 'wallet':wallet=t.value;amount=saved[wallet]||10000;category='';renderAlerts();break
    case 'category':category=t.value;renderAlerts();break
  }
})
document.addEventListener('input',({target:t})=>{
  if (t.id==='origin' || t.id==='destination'){
    filters[t.id]=t.value.trim()
    saveFlightView()
    page=12
    renderFlights()
  }
  if(t.id==='amount'){
    amount=Math.max(0,Math.min(999999999,Math.floor(+t.value)))
    renderAlerts(true)
  }
  if(t.form?.id==='dateForm') t.form.elements.until.setCustomValidity('')
})
window.addEventListener('hashchange',()=>{dialog.close();page=12;render();window.scrollTo(0,0)})
for(const el of document.querySelectorAll('[data-icon]')) el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon,20))
dialog.addEventListener('submit',submit)
amount=saved.amex||10000
const flightView=sessionValue('pointpilot-flights')
if(flightView){
  filters={...filters,...flightView.filters}
  sort=flightView.sort||sort
  layout=flightView.layout||layout
  for(const k of ['origin','destination','cabin'])$(k).value=filters[k]||''
}
const comparisonView=sessionValue('pointpilot-compare')
if(comparisonView?.trip?.date>=today()){
  ({trip,activeDeparture,comparisonSubmitted,coverage,searchIssue}=comparisonView)
  routeData=sessionValue('pointpilot-route-data')||{}
}
drawBudget()
render()
refresh()
setInterval(()=>{if(!document.hidden)refresh()},REFRESH_MS)
document.addEventListener('visibilitychange',()=>{if(!document.hidden && Date.now()-lastRefresh>=REFRESH_MS)refresh()})
window.addEventListener('online',()=>refresh())
