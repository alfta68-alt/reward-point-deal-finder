import {byId} from './catalog.js'

// Each plan is an alternative for one traveller. Avios count once across linked clubs.
export function fundingPlan(id,points,wallet,transfers) {
  if (!Number.isSafeInteger(points) || points<=0) return null
  const avios=!!byId[id]?.avios
  const mode=wallet.mode
  const both=mode==='both'
  if ((mode==='aviosOnly'||both) && !avios) return null
  const balance=(avios?wallet.avios:wallet.balances?.[id])||0
  const available=mode==='amexOnly'?0:balance
  const cap=mode==='aviosOnly'?0:wallet.amex||0
  const amexFirst=mode==='amexFirst'
  const candidates=[]
  function consider(amex,transfer) {
    const received=transfer?Math.floor(amex*transfer.rate+1e-8):0
    const used=Math.max(0,points-received)
    if (used>available || (both && (!used || !amex))) return
    candidates.push({id,avios,amex,used,received,via:transfer?.id,bonus:transfer?.bonus,
      remaining:balance+received-points,amexLeft:(wallet.amex||0)-amex})
  }
  consider(0)
  for (const t of transfers) {
    if (t.id!==id && !(avios && t.avios)) continue
    // Transfer the smallest allowed block covering the gap. In Amex-first mode
    // use the largest useful block up to the cap if the whole award won't fit.
    const needed=amexFirst?points:Math.max(1,points-available)
    const amount=Math.max(t.min,Math.ceil(needed/t.rate/t.step-1e-9)*t.step)
    const spend=Math.min(amount,Math.floor(cap/t.step)*t.step)
    if (spend>=t.min) consider(spend,t)
  }
  const indirect=p=>Number(p.via && p.via!==id || false)
  candidates.sort((a,b)=>(amexFirst?a.used-b.used:0)||a.amex-b.amex||
    a.used-b.used||indirect(a)-indirect(b))
  return candidates[0]||null
}

// Calendar rows often share a price across hundreds of days.
export function makePlanner(wallet,transfers) {
  const plans=new Map()
  return (id,points)=>{
    if (!points) return null
    const key=id+'|'+points
    if(!plans.has(key)) plans.set(key,fundingPlan(id,points,wallet,transfers))
    return plans.get(key)
  }
}
