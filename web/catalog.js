// UK Membership Rewards. Values in pence are editable planning assumptions.
export const BA = 'https://www.britishairways.com/content/the-british-airways-club/avios/spending-avios/reward-flights'
export const AMEX = 'https://www.americanexpress.com/en-gb/rewards/membership-rewards/travel/all'
export const COMBINE = 'https://www.britishairways.com/content/the-british-airways-club/avios/combine-avios'
export const CHART = 'https://awardtravelfinder.com/award-charts/british-airways/'
export const FARES = 'https://www.britishairways.com/travel/low-price-finder/public/en_gb'
export const REWARD = 'https://github.com/intUnderflow/rewardflights'
export const PROMOS = 'https://awardtravelfinder.com/docs/api/offers'
export const CABINS = ['Economy','Premium Economy','Business','First']
export const partners = [
  // Code, partner, source units, target units, minimum, step, estimated time, pence per target point, home, match
  ['BA','British Airways Club',1,1,1000,500,'Instant',1,BA,'british airways'],
  ['iberia','Iberia Club',1,1,1000,500,'4 working days',1,'https://www.iberia.com/gb/iberiaplus/','iberia'],
  ['qatar','Qatar Airways Privilege Club',1,1,500,500,'Up to 48 hours',1,'https://www.qatarairways.com/en-gb/Privilege-Club.html','qatar'],
  ['cathay','Cathay Asia Miles',1,1,1000,500,'3 working days',1,'https://www.cathaypacific.com/','cathay|asia miles'],
  ['delta','Delta SkyMiles',1,1,1000,500,'Up to 48 hours',0.9,'https://www.delta.com/','delta'],
  ['emirates','Emirates Skywards',2,1,1000,500,'2 working days',1,'https://www.emirates.com/uk/english/skywards/','emirates'],
  ['flyingblue','Flying Blue',1,1,500,250,'4 working days',1,'https://www.flyingblue.com/','flying blue'],
  ['qantas','Qantas Frequent Flyer',1,1,500,100,'3 working days',0.9,'https://www.qantas.com/','qantas'],
  ['eurobonus','SAS EuroBonus',1,1,1000,500,'5 working days',1,'https://www.flysas.com/','eurobonus|sas '],
  ['singapore','Singapore KrisFlyer',3,2,900,300,'Up to 15 working days',1.1,'https://www.singaporeair.com/','singapore|krisflyer'],
  ['virginatlantic','Virgin Atlantic Flying Club',1,1,1000,500,'Allow 48 hours',1,'https://www.virginatlantic.com/','virgin atlantic|flying club'],
  ['accor','ALL Accor',3,1,300,300,'Instant',1.65,'https://all.accor.com/','accor'],
  ['hilton','Hilton Honors',1,2,200,50,'Up to 20 working days',0.35,'https://www.hilton.com/','hilton'],
  ['marriott','Marriott Bonvoy',2,3,400,400,'1 working day',0.5,'https://www.marriott.com/','marriott'],
  ['radisson','Radisson Rewards',1,3,3,3,'10 working days',0.15,'https://www.radissonhotels.com/','radisson'],
  ['eurostar','Club Eurostar',15,1,1500,1500,'5 working days',10,'https://www.eurostar.com/','eurostar'],
  ['nectar','Nectar',1,1,1,1,'4 working days',0.5,'https://www.britishairways.com/nectar/','nectar'],
  ['EI','Aer Lingus AerClub',1,1,1,1,'Linked accounts',1,'https://www.aerlingus.com/','aer lingus|aerclub'],
  ['finnair','Finnair Plus',1,1,1,1,'Linked accounts',1,'https://www.finnair.com/','finnair'],
  ['vueling','Vueling Club',1,1,1,1,'Linked accounts',1,'https://www.vueling.com/','vueling'],
  ['loganair','Loganair Loyalty',1,1,1,1,'Linked accounts',1,'https://www.loganair.co.uk/','loganair']
].map(([id,name,from,to,min,step,speed,worth,url,alias],i)=>({
  id,name,from,to,min,step,speed,worth,url,alias, direct:i<17,
  kind:i>=11 && i<=14 ? 'Hotel' : i===15 || i===16 ? 'Other' : 'Airline',
  avios:i<3 || i>=17
}))
export const byId = Object.fromEntries(partners.map(p=>[p.id,p]))

// One-way, London-origin BA guide. Each triple is off-peak, peak and indicative fees in GBP.
// Only show a range if the cabin and route have a published reference.
const bands = [
  ['ABZ AMS BER CPH DUB MIL PAR PRG', [10000,10750,2.5],null,[16500,18000,20]],
  ['BCN LIS MAD OSL ROM VIE', [13000,14000,2.5],null,[22000,24500,20]],
  ['ATH IST RAK', [15000,16750,2.5],null,[26750,30000,20]],
  ['CAI TLV',[15000,16750,51],null,[26750,30000,125]],
  ['ABV',[24750,30250,60],[41250,52250,130],[77000,88000,175]],
  ['AUH ACC BOS CHI DOH DXB LOS NYC YTO WAS',[27500,33000,75],[46750,66000,205],[88000,99000,249.5]],
  ['ANU ATL BGI CUN CPT DEL JNB LAX MLE MEX MIA BOM NBO SFO',[33000,38500,95],[52250,74250,230],[99000,110000,299.5]],
  ['BKK HKG MRU SHA SAO TYO',[38500,44000,120],[55000,85250,255],[110000,121000,349.5]],
  ['BUE KUL SIN',[44000,49500,145],[60500,88000,280],[121000,132000,385]],
  ['SYD',[55000,60500,170],[88000,126500,305],[159500,187000,449.5]]
]
export const chart = {}
for (const [codes,...prices] of bands) for (const code of codes.split(' ')) chart[code] = prices
// Public BA low-fare finder route benchmarks observed on 12 December 2026.
// Business fares are returns. Short-haul economy prices are each-way on a return.
export const fareDate = '2026-12-12'
export const references = {
  Business:{ATL:2613,BOS:2746,CHI:3326,LAX:3483,MIA:3293,NYC:3029,SFO:2877,YTO:2778,WAS:2586},
  Economy:{AMS:148,BCN:106,CPH:126,DUB:86,MAD:80,MIL:118,PAR:122}
}
