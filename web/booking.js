import {byId} from './catalog.js'

// The programme issuing a reward can be different from the airline operating it.
// Keep booking pages separate from the loyalty information pages in the catalogue.
const sites=new Map(Object.entries({
  BA:['British Airways','https://www.britishairways.com/travel/redeem/public/en_gb?eId=106019&redemption_type=STD_RED&tab_selected=redeem'],
  EI:['Aer Lingus','https://www.aerlingus.com/'],
  virginatlantic:['Virgin Atlantic','https://www.virginatlantic.com/reward-flight-finder'],
  tap:['TAP','https://www.flytap.com/en-gb/miles-and-go/use-miles/buy-ticket'],
  aeroplan:['Air Canada','https://www.aircanada.com/ca/en/aco/home.html'],
  iberia:['Iberia','https://www.iberia.com/gb/'],
  qatar:['Qatar Airways','https://www.qatarairways.com/en-gb/homepage.html'],
  flyingblue:['Air France','https://wwws.airfrance.co.uk/'],
  aeromexico:['Aeromexico','https://www.aeromexico.com/'],
  american:['American Airlines','https://www.aa.com/booking/search/find-flights'],
  etihad:['Etihad','https://www.etihad.com/'],
  united:['United','https://www.united.com/'],
  alaska:['Alaska Airlines','https://www.alaskaair.com/'],
  velocity:['Virgin Australia','https://www.virginaustralia.com/'],
  connectmiles:['Copa Airlines','https://www.copaair.com/'],
  azul:['Azul','https://www.voeazul.com.br/'],
  smiles:['Smiles','https://www.smiles.com.br/'],
  jetblue:['JetBlue','https://www.jetblue.com/'],
  turkish:['Turkish Airlines','https://www.turkishairlines.com/'],
  ethiopian:['Ethiopian Airlines','https://www.ethiopianairlines.com/'],
  saudia:['Saudia','https://www.saudia.com/'],
  lufthansa:['Miles & More','https://www.miles-and-more.com/'],
  frontier:['Frontier','https://www.flyfrontier.com/'],
  spirit:['Spirit','https://www.spirit.com/']
}))

export function secureUrl(value){
  if(typeof value!=='string' || !/^https:\/\//i.test(value))return ''
  try{
    const url=new URL(value)
    return url.username || url.password ? '' : url.href
  }catch{return ''}
}

function virginMonth(origin,destination,date){
  const params=new URLSearchParams({origin,destination,month:date.slice(5,7),year:date.slice(0,4)})
  return sites.get('virginatlantic')[1]+'/results/month?'+params
}

function googleFlights(o){
  const url=new URL('https://www.google.com/travel/flights')
  const trip=o.returnDate?'returning '+o.returnDate:'one way'
  url.searchParams.set('q',`${o.cabin} flights from ${o.origin} to ${o.destination} on ${o.date} ${trip}`)
  url.searchParams.set('curr','GBP')
  return url.href
}

// Return links for this particular option, never a different day on the same route.
export function flightLinks(o,cash=false){
  const links=[]
  function add(value,label){
    const url=secureUrl(value)
    if(url && !links.some(l=>l.url===url))links.push({url,label})
  }
  const source=secureUrl(o.url)
  if(o.airlinePublished){
    add(source,'View airline offer')
    return links
  }
  const inbound=secureUrl(o.backUrl)
  const supplied=o.provider==='Local CSV' || o.provider==='Your quote'
  const programme=byId[o.program]
  const site=sites.get(o.program) || (programme?.kind==='Airline' && [programme.name,programme.url])
  if(cash && o.sellerLink && source){
    add(source,'Book with '+o.seller)
    return links
  }
  if(cash && (o.fareTime || o.provider==='Google Flights via SerpApi')){
    const url=source && new URL(source)
    const hasSearch=url && url.hostname==='www.google.com' && url.pathname.startsWith('/travel/flights') &&
      (url.searchParams.has('tfs')||url.searchParams.has('q'))
    add(hasSearch?source:googleFlights(o),'Search Google Flights')
    return links
  }
  if(cash || supplied){
    const split=o.combined && source!==inbound
    add(source,split?'Outbound offer':supplied?'Open offer':'View fares')
    add(inbound,'Return offer')
    if(links.length && (!split || (source && inbound)))return links
  }
  if(!cash && o.program==='virginatlantic' && o.provider==='Virgin Atlantic' &&
      o.origin && o.destination && o.date){
    add(virginMonth(o.origin,o.destination,o.date),'Virgin reward seats')
    if(o.returnDate)add(virginMonth(o.destination,o.origin,o.returnDate),'Return seats')
  }else if(!cash && o.program==='aeroplan' && o.provider==='Air Canada' && source){
    add(source,'Book with Air Canada')
  }else if(site){
    add(site[1],'Book with '+site[0])
  }
  if(!cash && o.program==='BA')add('https://www.britishairways.com/travel/flightfinderhome/public/en_gb','Reward flight finder')
  if(!o.routeId && !supplied){
    add(source,o.combined?'Outbound listing':'View listing')
    add(inbound,'Return listing')
  }
  if(!links.length && o.origin && o.destination && o.date)add(googleFlights(o),'Search cash fares')
  return links
}
