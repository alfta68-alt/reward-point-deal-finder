import {icon} from './icons.js'
import {partners, byId, CABINS, AMEX, COMBINE, REWARD, CHART, FARES, PROMOS, fareDate} from './catalog.js'
import {asDate, today, day, loadInventory, filterRoutes, conversions, activeBonuses, amexCost, offers} from './model.js'

const photos = ["NYC","TYO","DXB","SIN","PAR","SYD","LAX","HKG","ROM","AMS","BCN","SFO","CPT","BKK","MAD","LIS","YTO","ATH","PRG","WAS","BER","LON"]
const $=id=>document.getElementById(id)
const esc=s=>String(s??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]))
const num=n=>Number(n).toLocaleString('en-GB',{maximumFractionDigits:2})
const gbp=n=>Number(n).toLocaleString('en-GB',{style:'currency',currency:'GBP',minimumFractionDigits:Number.isInteger(n)?0:2})
const when=(date,long=false)=>new Date(date.slice(0,10)+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:long?'numeric':undefined,timeZone:'UTC'})
const stamp=t=>new Date(t*1000).toLocaleString('en-GB',{timeZone:'Europe/London',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
const link=(url,label)=>/^https:\/\//i.test(url)?`<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)} ${icon('link',14)}</a>`:''
const button=(act,label,symbol='',style='outline',id='')=>`<button type="button" class="${style}" data-act="${act}" data-id="${esc(id)}" aria-label="${esc(label)}" title="${esc(label)}">${symbol?icon(symbol):''}${style.includes('only')?'':esc(label)}</button>`
const opt=(v,label,current)=>`<option value="${esc(v)}" ${v===current?'selected':''}>${esc(label)}</option>`
const empty=(heading,text,button='')=>`<div class="empty"><h3>${esc(heading)}</h3><p>${esc(text)}</p>${button}</div>`
const pref='pointpilot-v1'
let saved={bookmarks:[],watches:[],values:{},quotes:[],amex:0,avios:0}
try { Object.assign(saved,JSON.parse(localStorage.getItem(pref))) } catch {}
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
let filters={}, sort='popular', layout='grid', valueType='', amount=10000, wallet='amex', category=''
let busy=false, offlineError=false, modalRoute, month, selectedDate
const city=code=>inventory.places[code]?.name || code
const country=code=>inventory.places[code]?.country || ''
const name=id=>byId[id]?.name || input?.programs[id] || id
const units=id=>byId[id]?.avios?'Avios':'pts'
const pictureCode=r=>inventory.places[r.destination]?.metro||r.destination
const stored=id=>saved.bookmarks.includes(id)
const routeName=r=>city(r.origin)+' → '+city(r.destination)
const todayISO=()=>today()
const watchName=f=>[f.origin||'Anywhere','→',f.destination||'Anywhere',f.cabin,f.program&&name(f.program),f.from&&'from '+when(f.from,true),f.until&&'until '+when(f.until,true),f.limit&&'≤ '+num(f.limit)+' pts',f.wallet,f.trip].filter(Boolean).join(' ')
const rates=()=>conversions('amex',10000,bonus,saved.values)
const cal=()=>input?.feeds.calendar?.value
let watchMatches=[]
function updateAlerts(){
  watchMatches=saved.watches.map(w=>filterRoutes(inventory,w).length)
  const n=bonus.length+watchMatches.filter(Boolean).length
  $('indicator').textContent=n||''
}
async function refresh(force=false){
  if (busy) return
  busy=true
  document.querySelector('[data-act=refresh]').classList.add('spin')
  try {
    do {
      const response=await fetch('/api/data',{headers:force?{'X-Refresh':'yes'}:{}})
      if (!response.ok) throw new Error(response.status)
      const payload=await response.json()
      const data=loadInventory(payload)
      input=payload
      inventory=data
      bonus=activeBonuses(input.feeds.bonuses)
      offlineError=false
      $('cities').innerHTML=Object.entries(inventory.places).sort((a,b)=>a[1].name.localeCompare(b[1].name))
        .map(([code,p])=>opt(p.name,code+' · '+(p.country||''))).join('')
      updateAlerts()
      render()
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
    document.querySelector('[data-act=refresh]').classList.remove('spin')
  }
}

function render(){
  const views={
    flights:['Explore reward flights','Browse available routes with Amex Membership Rewards, Avios and more.'],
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
  const label=input?.pending.length?'Refreshing sources…':input?.offline?'Offline mode':cal()?'Calendar · '+stamp(cal().t):'Data sources'
  $('status').innerHTML=`<i class="${outdated||!cal()?'warn':''}"></i>${esc(label)} ${icon('info',14)}`
  const errors=Object.keys(input?.errors||{})
  const warnings=[
    offlineError?'Local server unavailable. Restart PointPilot to reconnect.':'',
    errors.length?'Could not refresh '+errors.join(', ')+'. Showing any saved data.':'',
    outdated?'Calendar snapshot is over 48 hours old. Confirm dates directly.':''
  ].filter(Boolean)
  $('banner').innerHTML=warnings.length?`<div class="notice warnbox">${esc(warnings.join(' '))} ${button('sources','Details','','text')}</div>`:''
  $('tools').innerHTML=''
  if (tab==='alerts') return renderAlerts()
  if (tab==='value') return renderValue()
  renderFlights()
}

function renderFlights(){
  const isSaved=tab==='saved'
  const f=isSaved?{}:filters
  const order=r=>{
    const code=pictureCode(r)
    if(r.origin==='LHR' && r.program==='virginatlantic' && code==='LAX') return 1.5
    if(r.origin==='LHR' && r.program==='virginatlantic' && code==='CPT') return 4.5
    if(r.program==='tap' && code==='BER') return 7.5
    return r.origin==='LON' && photos.includes(code)?photos.indexOf(code):-1
  }
  visible=filterRoutes(inventory,f).filter(r=>!isSaved || stored(r.id))
  visible.sort((a,b)=>{
    const alpha=city(a.destination).localeCompare(city(b.destination))
    if (sort==='name') return alpha
    if (sort==='availability') return b.days.length-a.days.length || alpha
    if (sort==='cost') return (a.cheapest.points||Infinity)-(b.cheapest.points||Infinity) || alpha
    if (sort==='soon') return a.days[0].localeCompare(b.days[0]) || alpha
    const x=order(a),y=order(b)
    return (x===-1?999:x)-(y===-1?999:y) || b.days.length-a.days.length || alpha
  })
  const n=visible.length
  const active=Object.values(f).some(Boolean)
  const extra=['program','limit','wallet','trip'].filter(k=>f[k]).length
  $('filterCount').textContent=extra||''
  $('dates').textContent=filters.from&&filters.until?when(filters.from)+' – '+when(filters.until):filters.from?'From '+when(filters.from):filters.until?'Until '+when(filters.until):'Any dates'
  const unavailable=isSaved?saved.bookmarks.filter(id=>!visible.some(r=>r.id===id)):[]
  $('tools').innerHTML=`<div class="toolbar">
    <div class="heading"><h2>${isSaved?'Saved routes':'Available routes'}</h2><span class="count">${num(n)}</span>
    ${active?button('reset','Clear','','text'):''}</div>
    <div class="options">${!isSaved?button('watch','Track search','bell','outline track'):''}
    <label class="sort">${icon('sort',16)}<select aria-label="Sort routes" id="sort">${[['popular','Featured'],['soon','Soonest'],['cost','Lowest points'],['availability','Most dates'],['name','Destination A–Z']].map(([k,v])=>opt(k,v,sort)).join('')}</select></label>
    <div class="toggle">${['grid','list'].map(k=>button(k,k+' view',k,'only '+(layout===k?'chosen':''))).join('')}</div></div>
    </div>${unavailable.map(id=>`<div class="notice">${esc(id.split('|').slice(0,3).join(' · '))} · No recent availability ${button('save','Remove','','text',id)}</div>`).join('')}`
  if (!n) {
    $('results').innerHTML=input?.pending.length&&!inventory.routes.length?empty('Checking feeds…','The calendar will appear here automatically.'):
      isSaved?empty('No available saved routes','Use the bookmark on any route to save it here.',button('home','Explore flights','plane','primary')):
      active?empty('No matching routes','Try a wider date range or a different cabin.',button('reset','Clear filters','','primary')):
      empty('No flight calendar loaded','Reconnect to refresh the public feed or load a local CSV.',button('refresh','Refresh','refresh','primary'))
    return
  }
  $('results').innerHTML=`<div class="cards ${layout}">${visible.slice(0,page).map(card).join('')}</div>
    ${page<n?`<div class="more">${button('more','Show more routes','plus')}<span>Showing ${num(page)} of ${num(n)}</span></div>`:''}`
}
function photo(r){
  const img=photos.includes(pictureCode(r))?`<img src="photos/${pictureCode(r)}.webp" alt="" loading="lazy">`:''
  return `<div class="photo region${r.destination.charCodeAt(0)%4}">${img||`<span class="fallback">${esc(r.destination)}</span>`}
   <span class="pair">${esc(r.origin)} ${icon('plane',15)} ${esc(r.destination)}</span>
   ${button('save',stored(r.id)?'Remove bookmark':'Save route','bookmark','only mark '+(stored(r.id)?'on':''),r.id)}</div>`
}
function cost(r,o){
  if (!o.points) return 'Check programme'
  return `<small>${o.guide?'Guide from':o.returnDate?'Return from':'From'} </small><strong>${num(o.points)}</strong> ${units(r.program)}${o.fees!=null?' <small>+ '+gbp(o.fees)+'</small>':''}`
}
function card(r){
  return `<article class="card">
    ${photo(r)}
    <div class="body">
      <div class="line"><h3>${esc(city(r.destination))}</h3><span class="quiet">${esc(country(r.destination))}</span></div>
      <div class="origin">From ${esc(city(r.origin))} <span>·</span> ${esc(r.name)}</div>
      <div class="chips">${r.cabins.map(c=>`<span class="chip c${CABINS.indexOf(c)}">${esc(c)}</span>`).join('')}</div>
      <div class="availability">${icon('date',16)} ${when(r.days[0])}${r.days.length>1?' – '+when(r.days.at(-1)):''}<i></i>${num(r.days.length)} date${r.days.length===1?'':'s'}</div>
    </div>
    <div class="cost"><span>${cost(r,r.cheapest)}</span>
    <button type="button" aria-label="View ${esc(routeName(r))} dates" data-act="detail" data-id="${esc(r.id)}">${icon('arrow',21)}</button></div>
  </article>`
}
function renderValue(){
  const all=offers(inventory,saved.quotes)
  const data=all.filter(o=>!valueType || (valueType==='guide'?o.guide:!o.guide && o.kind===valueType))
  const priced=data.filter(o=>!o.guide), guides=data.filter(o=>o.guide)
  const amex=rates()
  function row(o,idx){
    const need=amexCost(o.program,o.peak||o.points,amex)
    return `<article class="deal">
      <span class="rank">${idx+1}</span>
      <div class="grow"><h3>${esc(o.hotel||o.title||routeName(o))}</h3>
       <p>${esc(o.name||name(o.program))} · ${esc(o.cabin)} · ${when(o.date,true)}${o.returnDate?' – '+when(o.returnDate,true):''}</p>
       <p>${esc(o.provider)} · ${when(o.checked,true)}${o.gross?' · Gross, fees unknown':''}</p>
       ${o.fareTime?'<p>SerpApi · same dates and cabin · '+stamp(o.fareTime)+'</p>':''}
       ${o.benchmark?`<p>${link(o.cashUrl,'Cash fare')} · ${when(o.cashDate,true)} – ${when(o.cashReturn,true)}</p>`:''}
      </div>
      <div><b>${gbp(o.cash)} cash</b><p>${num(o.points)}${o.peak?'–'+num(o.peak):''} ${units(o.program)} ${o.fees!=null?'+ '+gbp(o.fees):''}</p>
         ${need?`<p>${o.peak?'Up to ':''}${num(need)} Amex pts</p>`:''}</div>
      <div class="figure">${o.value.toFixed(2)}${o.upper?'–'+o.upper.toFixed(2):''}p<small>per ${units(o.program)==='Avios'?'Avios':'point'}</small></div>
      <div>${o.routeId?button('guide','View dates','right','text',o.routeId):o.uid?button('deleteQuote','Remove','close','text',o.uid):link(o.url||byId[o.program]?.url,'Check')}</div>
     </article>`
  }
  $('tools').innerHTML=`<div class="toolbar"><h2>Value rankings</h2><div class="options"><select id="type" aria-label="Offer type">${[['','All comparisons'],['flight','Flight quotes'],['hotel','Hotel quotes'],['guide','Route estimates']].map(([k,l])=>opt(k,l,valueType)).join('')}</select>${button('quote','Add quote','plus','primary')}</div></div>`
  $('results').innerHTML=`${priced.length?`<h3>Recent quotes</h3><p>Reported in the past 7 days. Gross hotel values exclude any award charges.</p><div class="panel">${priced.slice(0,page).map(row).join('')}</div>${page<priced.length?button('more','More quotes','plus'):''}`:
    !valueType?`<div class="notice">${icon('info')} No matched cash and award quotes in the last 7 days. Add a quote or connect a data source.</div>`:''}
    ${guides.length?`<h3 class="subheading">Estimated return values</h3>
    <p>Cash fares here cover different dates on the same route and cabin. Virgin uses advertised returns. BA uses reported seven-night availability, ${link(FARES,'cash benchmarks')} from ${when(fareDate,true)} and ${link(CHART,'Avios ranges')}. Ranges rank by the lower value.</p>
    <div class="panel">${guides.map(row).join('')}</div>`:''}
    ${!data.length?empty('No matching comparisons','Add a cash and points quote to calculate its value.',button('quote','Add quote','plus')):''}`
}
function renderAlerts(resultsOnly=false){
  const group=conversions(wallet,amount,bonus,saved.values).filter(p=>!category || p.kind===category)
  const feed=input?.feeds.bonuses
  const fresh=feed && Date.now()/1000-feed.fetched<=86400
  if (!resultsOnly) $('tools').innerHTML=`<div class="toolbar"><h2>Tracked searches</h2>${button('home','Track a route','plus')}</div>
  ${saved.watches.length?`<div class="panel">${saved.watches.map((w,i)=>`<div class="watch"><b>${esc(watchName(w))}</b>${button('openWatch',watchMatches[i]+' matches','arrow','text',i)} ${button('deleteWatch','Remove alert','close','bare only',i)}</div>`).join('')}</div>`:'<p>Choose Track search on Flights to see matching routes here. Alerts update while PointPilot is open.</p>'}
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
    <div class="modalActions">${button('routeWatch','Track route','bell')} ${link(r.url||byId[r.program]?.url||'https://seats.aero/','Check programme')}</div>`)
  calendar()
}
function calendar(){
  const r=modalRoute
  const months=[...new Set(r.days.map(d=>d.slice(0,7)))]
  const first=Date.parse(month+'-01')
  const start=(new Date(first).getUTCDay()+6)%7
  let days='<span></span>'.repeat(start)
  for(let i=0;i<31;++i){
    const d=asDate(first+day*i)
    if(!d.startsWith(month)) break
    days+=`<button type="button" data-act="day" data-id="${d}" ${!r.days.includes(d)?'disabled':''} aria-label="${when(d,true)}" aria-pressed="${selectedDate===d}">${i+1}</button>`
  }
  $('calendar').innerHTML=`<div class="month">
    <button type="button" data-act="prev" aria-label="Previous month" ${month===months[0]?'disabled':''}>${icon('left')}</button>
    <select aria-label="Travel month" id="month">${months.map(m=>opt(m,new Date(m+'-01').toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'}),month)).join('')}</select>
    <button type="button" data-act="next" aria-label="Next month" ${month===months.at(-1)?'disabled':''}>${icon('right')}</button></div>
    <div class="days">${['Mo','Tu','We','Th','Fr','Sa','Su'].map(d=>'<span>'+d+'</span>').join('')}${days}</div>`
  const opts=r.options.filter(o=>o.date===selectedDate)
  const hasGuide=opts.some(o=>o.guide)
  const amex=rates()
  $('daily').innerHTML=`<h3>${when(selectedDate,true)} · ${opts[0].returnDate?'Return trip':'One way'}</h3>
    ${opts.map((o,i)=>{
      const need=amexCost(r.program,o.points,amex)
      const canPay=need && (saved.amex>=need || byId[r.program]?.avios && saved.avios>=o.points)
      return `<div class="dayrow">
      <div><b>${esc(o.cabin)}</b>
      ${o.returnDate?'<p>Returning '+when(o.returnDate,true)+'</p>':''}
      <p>${o.points?num(o.points)+(o.peak?'–'+num(o.peak):'')+' '+units(r.program)+(o.fees!=null?' + '+gbp(o.fees):' · fees unknown'):'Price unavailable'}${o.guide?' · guide':''}</p>
      ${o.operator||o.seats||o.checked?`<p>${esc([o.operator,o.seats?o.seats+' seats':'',o.checked?'Checked '+when(o.checked,true):''].filter(Boolean).join(' · '))}</p>`:''}
      ${need?`<p>${o.guide?'From ':''}${num(need)} Amex pts${canPay?' · Within balance at this price':''}</p>`:''}
      </div>${button('price','Compare','trend','text',i)}</div>`
    }).join('')}
    ${hasGuide?`<p>${link(CHART,'Peak and off-peak estimates')} · Verify the actual award price before comparing.</p>`:''}`
}
function changeMonth(value) {
  month=value
  selectedDate=modalRoute.days.find(d=>d.startsWith(month))
  calendar()
}
function quote(o={}){
  const r=o.cabin?modalRoute:null
  const programme=r?.program||'BA'
  const choices=[...new Set([...partners.map(p=>p.id),...Object.keys(input?.programs||{}),programme])]
  modal('Compare a cash quote',`<p>Use the full cash fare and the actual award price for the same trip. Comparisons stay on this device for seven days.</p>
    <div class="formgrid">
    <label class="wide">Route or hotel<input required maxlength="90" name="title" placeholder="e.g. London to Madrid" value="${esc(r?routeName(r)+(o.returnDate?' return '+when(o.returnDate,true):''):'')}"></label>
    <label>Programme<select name="program">${choices.map(k=>opt(k,name(k),programme)).join('')}</select></label>
    <label>Cabin or room<select name="cabin">${[...CABINS,'Hotel room','Suite'].map(c=>opt(c,c,o.cabin)).join('')}</select></label>
    <label>Travel date<input type="date" name="date" min="${todayISO()}" value="${o.date||''}" required></label>
    <label>Reward points<input type="number" name="points" min="1" max="999999999" value="${o.guide?'':o.points||''}" required></label>
    <label>Cash price (£)<input type="number" name="cash" min="0.01" step="0.01" max="99999999" required></label>
    <label>Award fees (£)<input type="number" name="fees" min="0" step="0.01" max="99999999" value="${o.guide?'':o.fees?.toFixed(2)??''}" required></label></div><p id="preview"></p>`,'quoteForm','Save comparison')
}
function walletModal(){
  modal('My points',`<p>Optional balances for checking individual fares and conversion amounts. Saved in this browser only.</p>
   <div class="formgrid">${['amex','avios'].map(k=>`<label>${k==='amex'?'Amex UK points':'Avios'}<input type="number" min="0" max="999999999" name="${k}" value="${saved[k]}" required></label>`).join('')}</div>
   <details><summary>Partner values in pence per point</summary>
   <p>Planning assumptions, not cash redemption guarantees. Adjust these to rank conversions for your own trips.</p>
   ${partners.map(p=>`<label class="worth">${esc(p.name)}<input type="number" min="0" max="1000" step="0.01" name="v-${p.id}" value="${saved.values[p.id]??p.worth}" required></label>`).join('')}
   </details>`,'walletForm','Save changes')
}
function sources(){
  const summary=cal()
  const feeds=['calendar','bonuses','rates','seats','rooms','virgin','tap']
  const titles=['RewardFlights','UK bonus tracker','Frankfurter FX','Seats.aero','Rooms.aero','Virgin Atlantic','TAP Miles&Go']
  const urls=[REWARD,PROMOS,'https://frankfurter.dev/','https://developers.seats.aero/reference/getting-started-p','https://developers.seats.aero/reference/rooms-getting-started','https://flights.virginatlantic.com/en-gb/points-flight-deals','https://www.flytap.com/en_pt/miles-flights']
  modal('Data sources',`<p>Coverage depends on what each provider reports. Calendar dates can be older than the latest feed update. Always confirm seats before transferring.</p>
  ${feeds.map((k,i)=>{
    const data=input?.feeds[k]
    return `<div class="source">${link(urls[i],titles[i])}<p>${data?'Downloaded '+stamp(data.fetched):[3,4].includes(i)&&!input?.premium?'Optional · no API key':input?.pending.includes(k)?'Refreshing…':'Unavailable'}
    ${input?.errors[k]?' · '+esc(input.errors[k]):''}
    ${data?.value.partial?.length?' · limited pages for '+esc(data.value.partial.join(', ')):''}
    ${data?.value.failed?.length?' · failed for '+esc(data.value.failed.join(', ')):''}
    ${i===0&&summary?' · '+esc(Object.values(summary.airlines).map(a=>a.name).join(', '))+' · '+num(Object.keys(summary.routes).length)+' routes':''}</p></div>`
  }).join('')}
  <p>${input?.imports?.length||0} local CSV entries. To add more sources see README.md.</p>
  <p>Standard ${link(AMEX,'Amex UK')} and ${link(COMBINE,'Avios')} rates reviewed 12 Dec 2026. ${link(CHART,'BA points ranges')} and ${link(FARES,'fare benchmarks')} are estimates.</p>
  ${button('refresh','Refresh sources','refresh','primary')}`)
}
function showFilters(){
  const programs=[...new Set(inventory.routes.map(r=>r.program))]
  if(filters.program&&!programs.includes(filters.program)) programs.push(filters.program)
  modal('Flight filters',`<div class="formgrid">
    <label class="wide">Programme<select name="program"><option value="">All available programmes</option>${programs.map(k=>opt(k,name(k),filters.program)).join('')}</select></label>
    <label class="wide">Trip type<select name="trip">${[['','Any trip'],['one-way','One way'],['return','Return']].map(([k,v])=>opt(k,v,filters.trip)).join('')}</select></label>
    <label>Points currency<select name="wallet">${[['','Any currency'],['amex','Amex UK'],['avios','Avios']].map(([k,v])=>opt(k,v,filters.wallet)).join('')}</select></label>
    <label>Max programme points<input name="limit" type="number" min="1" max="999999999" value="${esc(filters.limit)}" placeholder="No limit"></label></div>
    <p>The points limit includes guide prices at their lowest band and hides unpriced results. Amex UK includes connections via British Airways.</p>${button('reset','Clear all filters','','text')}`,'filterForm')
}
function dates(){
  modal('Travel dates',`<p>Leave either date blank for an open-ended range.</p><div class="formgrid">
    <label>Earliest departure<input type="date" name="from" min="${todayISO()}" value="${filters.from||''}"></label>
    <label>Latest departure<input type="date" name="until" min="${todayISO()}" value="${filters.until||''}"></label>
    </div><p>${button('anytime','Any dates','','text')}</p>`,'dateForm')
}
function watch(f){
  const clean=Object.fromEntries(Object.entries(f).filter(([,v])=>v).sort())
  if (saved.watches.some(w=>JSON.stringify(clean)===JSON.stringify(w))) return toast('Already tracking this search')
  saved.watches.push(clean)
  persist()
  updateAlerts()
  toast('Search added to Alerts')
}
function useFilters(f){
  filters={...f}
  for (const k of ['origin','destination','cabin']) $(k).value=filters[k]||''
  page=12
  if(tab!=='flights') location.hash='flights'
  else render()
}
function submit(e){
  e.preventDefault()
  const form=e.target
  const data=Object.fromEntries(new FormData(form))
  if(form.id==='dateForm' && data.from && data.until && data.from>data.until){
    form.elements.until.setCustomValidity('Choose a date on or after the first date.')
    form.elements.until.reportValidity()
    return
  }
  dialog.close()
  switch(form.id){
    case 'dateForm':
    case 'filterForm':useFilters({...filters,...data}); break
    case 'walletForm':
      saved.amex=+data.amex
      saved.avios=+data.avios
      amount=saved[wallet]||10000
      for(const p of partners) saved.values[p.id]=+data['v-'+p.id]
      persist()
      toast('Balances and values saved')
      render()
      break
    case 'quoteForm':
      saved.quotes.push({...data,points:+data.points,fees:+data.fees,cash:+data.cash,kind:CABINS.includes(data.cabin)?'flight':'hotel',uid:crypto.randomUUID(),checked:today(),provider:'Your quote'})
      persist()
      valueType=''
      location.hash='value'
      render()
      break
  }
}
function act(action,id){
  const close=()=>dialog.close()
  switch(action){
    case 'refresh':close();refresh(true);break
    case 'close':close();break
    case 'sources':sources();break
    case 'wallet':walletModal();break
    case 'filters':showFilters();break
    case 'dates':dates();break
    case 'anytime':close();useFilters({...filters,from:'',until:''});break
    case 'swap':useFilters({...filters,origin:filters.destination,destination:filters.origin});break
    case 'reset':close();useFilters({});break
    case 'more':page+=24;render();break
    case 'home':location.hash='flights';break
    case 'grid':
    case 'list':layout=action;renderFlights();break
    case 'save':
      if(stored(id)) saved.bookmarks=saved.bookmarks.filter(k=>k!==id)
      else saved.bookmarks.push(id)
      persist()
      toast(stored(id)?'Route saved':'Bookmark removed')
      renderFlights()
      break
    case 'watch':watch(filters);break
    case 'routeWatch':
      close()
      watch({origin:modalRoute.origin,destination:modalRoute.destination,program:modalRoute.program})
      break
    case 'deleteWatch':saved.watches.splice(+id,1);persist();updateAlerts();render();break
    case 'openWatch':useFilters(saved.watches[+id]);break
    case 'detail':detail(visible.find(r=>r.id===id));break
    case 'guide': {
      const o=offers(inventory,[]).find(o=>o.routeId===id)
      detail(filterRoutes(inventory,{cabin:o.cabin}).find(r=>r.id===id),o.date)
      break
    }
    case 'next':
    case 'prev':{
      const ms=[...new Set(modalRoute.days.map(d=>d.slice(0,7)))]
      changeMonth(ms[ms.indexOf(month)+(action==='next'?1:-1)])
      break
    }
    case 'day':selectedDate=id;calendar();break
    case 'price':quote(modalRoute.options.filter(o=>o.date===selectedDate)[+id]);break
    case 'quote':quote();break
    case 'deleteQuote':saved.quotes=saved.quotes.filter(o=>o.uid!==id);persist();render();break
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
  switch(t.id){
    case 'cabin':filters.cabin=t.value;page=12;renderFlights();break
    case 'sort':sort=t.value;page=12;renderFlights();break
    case 'month':changeMonth(t.value);break
    case 'type':valueType=t.value;page=12;renderValue();break
    case 'wallet':wallet=t.value;amount=saved[wallet]||10000;category='';renderAlerts();break
    case 'category':category=t.value;renderAlerts();break
  }
})
document.addEventListener('input',({target:t})=>{
  if (t.id==='origin' || t.id==='destination'){
    filters[t.id]=t.value.trim()
    page=12
    renderFlights()
  }
  if(t.id==='amount'){
    amount=Math.max(0,Math.min(999999999,Math.floor(+t.value)))
    renderAlerts(true)
  }
  if(t.form?.id==='dateForm') t.form.elements.until.setCustomValidity('')
  if(t.form?.id==='quoteForm'){
    const {cash,points,fees}=t.form.elements
    $('preview').textContent=cash.value && +points.value && fees.value?((cash.value-fees.value)*100/points.value).toFixed(2)+'p per point':''
  }
})
window.addEventListener('hashchange',()=>{dialog.close();page=12;render();window.scrollTo(0,0)})
for(const el of document.querySelectorAll('[data-icon]')) el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon,20))
dialog.addEventListener('submit',submit)
amount=saved.amex||10000
render()
refresh()
setInterval(()=>refresh(),15*60*1000)
