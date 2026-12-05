// Belmont civil time is represented as UTC calendar fields at fixed MST (UTC−7).
const CITY_DAY = 86400000;
const CITY_RATE = 360;
const CITY_MST_OFFSET = 7 * 3600000;
const citySeasons = ['winter','winter','spring','spring','spring','summer','summer','summer','fall','fall','fall','winter'];
const citySunHours = {winter:[7.45,17.45],spring:[6.05,18.85],summer:[5.45,19.65],fall:[6.6,18.05]};
const cityProfiles = new Map();
function dateNoise(day,salt){
 let v=Math.imul((day|0)^salt,0x45d9f3b);
 v=Math.imul(v^(v>>>16),0x45d9f3b);
 return ((v^(v>>>16))>>>0)/4294967296;
}
function cityWeather(day){
 const season=citySeasons[new Date(day*CITY_DAY).getUTCMonth()];
 const hasEvent=dateNoise(day,0x7be18)<.2;
 const event=hasEvent?(season==='summer'&&dateNoise(day,0x75551)<.50?'heat':'dust'):'normal';
 const start=event==='heat'?885+Math.floor(46*dateNoise(day,71)):480+Math.floor(601*dateNoise(day,71));
 return {season,event,start,variation:dateNoise(day,592)-.5};
}
function hourlyFactor(table,minute){
 const hour=Math.floor(minute/60),fraction=(minute%60)/60;
 return table[hour]+fraction*(table[(hour+1)%24]-table[hour]);
}
function seasonProfile(season){
 if(cityProfiles.has(season))return cityProfiles.get(season);
 const [rise,set]=citySunHours[season],base=scenarios[season];
 const municipalShape=[.43,.40,.38,.37,.38,.43,.52,.61,.65,.67,.69,.71,.74,.79,.86,.94,1,1,.93,.84,.73,.62,.54,.47];
 const commute=[.12,.08,.06,.06,.1,.32,.82,1.48,1.55,.91,.65,.73,.8,.76,.81,1.05,1.49,1.65,1.23,.74,.49,.34,.24,.17];
 const waterMean=hourlyWater.reduce((a,b)=>a+b,0)/24;
 const rows=Array.from({length:1440},(_,m)=>{
  const h=m/60,solar=Math.max(0,Math.sin(Math.PI*(h-rise)/(set-rise)))*(h>rise&&h<set?1:0);
  const rawShape=hourlyFactor(municipalShape,m);
  const shape=rawShape+.009*(1-rawShape)/.63;
  const heat=(shape-.37)/.63;
  return {solar:solar*design.solarCapacity*(season==='winter'?.78:season==='fall'?.91:.97),
   municipal:base.city*shape,shape,heat,temp:base.temp-(1-heat)*(season==='winter'?24:27),
   cooling:base.cooling*(.18+.82*heat),indoor:base.indoor-2.8*(1-heat),
   pue:1+(base.pue-1)*(.63+.37*heat),water:hourlyFactor(hourlyWater,m)/waterMean,
   riders:arrivalsDefault.riders*hourlyFactor(commute,m),trucks:arrivalsDefault.trucks*(.28+.70*solar+.13*heat),
   refuse:wasteTestDefault.arrivals*(.72+.45*heat)};
 });
 cityProfiles.set(season,rows);return rows;
}
function dailyConditions(weather,m,profile){
 const season=weather.season,s=scenarios[season],phase=m-weather.start;
 const event=weather.event!=='normal'&&phase>=0&&phase<180?weather.event:'normal';
 const strength=event==='normal'?0:Math.min(phase/60,1,(180-phase)/60);
 const heat=event==='heat'?strength:0,dust=event==='dust'?strength:0;
 const p=profile[m],v=weather.variation,change=v*.05*(1-p.heat);
 return {season,event,phase:event==='normal'?0:phase,strength,solar:p.solar*(1+v*.035)*(1-.54*dust-.07*heat),
  municipal:p.municipal*(1+change)+heat*(scenarios.heat.city-scenarios.summer.city)-dust*6,
  cooling:p.cooling+heat*(scenarios.heat.cooling-scenarios.summer.cooling)-dust*5,
  temp:p.temp+v*3*(1-p.heat)+14*heat-4*dust,indoor:p.indoor+4*heat+dust,
  pue:p.pue+.16*heat+.04*dust,pm:s.pm+6*heat+(210-s.pm)*dust,
  demandWater:averageDemand*p.water*(1+.08*heat),riders:p.riders*(1+v*.12),trucks:p.trucks*(1+v*.1),
  headway:s.headway+heat+(14-s.headway)*dust,freight:s.freight-15*heat+(48-s.freight)*dust,
  collection:s.collection-3*heat-17*dust,refuse:p.refuse};
}
function cityStocks(a){
 return {charge:a.energy.capacity*a.energy.charge/100,water:a.water.capacity*a.water.fill/100,
  reserve:a.water.reserveCapacity,riders:0,trucks:0,batch:0,heat:0,curb:0,station:0};
}
// All rates are instantaneous. Each step is one minute: MW/60 is MWh, MGD/1440 is MG.
function operatingMinute(a,st,c){
 const fleet=a.mobility,loops=fleet.fleet/(fleet.cycle*c.headway/6);
 const boarded=Math.min(st.riders+c.riders/60,loops*fleet.seats);
 const received=Math.min(st.trucks+c.trucks/60,Math.min(fleet.gates*fleet.gateRate,c.freight)/60);
 st.riders+=c.riders/60-boarded;st.trucks+=c.trucks/60-received;
 const fleetMW=loops*fleet.miles*fleet.kwh*60/1000;
 const b=a.buildings,offset=st.heat/b.mass;
 const gain=c.cooling*3*(1-.35*b.shade/100-.4*b.insulation/100)-offset*3*(1-b.insulation/100);
 const cooling=Math.max(0,Math.min(gain+st.heat/.5,b.capacity,comfortDefault.limit*b.cop))/b.cop;
 st.heat=Math.max(0,st.heat+(gain-cooling*b.cop)/60);
 const z=a.waste,collection=Math.min(st.curb*60+c.refuse,z.collection*c.collection/100);
 const enclosed=z.handling*z.enclosed/100,polluted=c.pm>=wasteTestDefault.trigger;
 const capacity=enclosed+(z.handling-enclosed)*(polluted?1-z.curtail/100:1);
 const processed=Math.min(st.station*60+collection,capacity);
 st.curb=Math.max(0,st.curb+(c.refuse-collection)/60);st.station=Math.max(0,st.station+(collection-processed)/60);
 const wasteMW=processed*z.intensity/1000,diverted=processed*(.45*z.recycling+.35*z.compost)/100;
 const dc=a.compute,w=a.water;
 // Reclaimed supply is shared. An assisted campus falls back to dry operation
 // when that supply or its local cooling allowance is exhausted.
 const reclaimedLpm=Math.min(workDefault.water,w.reuseLimit*1e6*litersPerGallon/1440);
 const dry=1+(c.pue-1)*dc.overhead,wet=1+(dry-1)*(1-dc.saving/100);
 const assist=dc.saving>0&&dry>1?reclaimedLpm*60/(dc.wetRate*1000):0;
 const capacityWet=Math.min(assist,workDefault.feed/wet);
 const itCap=Math.min(dc.capacity,capacityWet+Math.max(0,workDefault.feed-capacityWet*wet)/dry);
 const urgent=workDefault.load*(1-workDefault.batch/100),batchIn=workDefault.load-urgent;
 const fixed=Math.min(urgent,itCap),batch=Math.min(batchIn+st.batch*60,Math.max(0,itCap-fixed));
 st.batch=Math.max(0,st.batch+(batchIn-batch)/60);
 const it=fixed+batch,wetIT=Math.min(it,assist),campusMW=wetIT*wet+(it-wetIT)*dry;
 const waterLpm=wetIT*dc.wetRate*1000/60,campusReuse=waterLpm*1440/(litersPerGallon*1e6);
 const after=c.demandWater*(1-w.conservation/100),landscape=after*.96*w.irrigationShare/100;
 const irrigation=landscape*(1-w.irrigationCut/100),demand=after-landscape+irrigation;
 const reclaimed=Math.min(irrigation,Math.max(0,w.reuseLimit-campusReuse)),potable=demand-reclaimed;
 const direct=Math.min(potable,w.supply),draw=Math.min(potable-direct,w.outlet,st.water*1440);
 const emergency=w.reserveMode==='release'?Math.min(potable-direct-draw,w.reserveOutlet,st.reserve*1440):0;
 const refill=Math.min(w.supply-direct,Math.max(0,(w.capacity-st.water)*1440));
 const fillReserve=Math.min(Math.max(0,w.supply-direct-refill),Math.max(0,(w.reserveCapacity-st.reserve)*1440));
 st.water=Math.max(0,Math.min(w.capacity,st.water+(refill-draw)/1440));
 st.reserve=Math.max(0,Math.min(w.reserveCapacity,st.reserve+(fillReserve-emergency)/1440));
 const intake=direct+refill+fillReserve,delivered=direct+draw+emergency+reclaimed;
 const waterMW=(intake*(w.conveyKwh+w.treatKwh)+(delivered+campusReuse)*w.pumpKwh)/24000;
 return {cooling,indoor:c.indoor+st.heat/b.mass,waterMW,fleetMW,wasteMW,campusMW,it,waterLpm,campusReuse,
  demand,potable,reclaimed,waterGap:Math.max(0,potable-direct-draw-emergency),tank:st.water,reserve:st.reserve,
  riders:st.riders,trucks:st.trucks,headway:loops?1/loops:null,received:received*60,
  processed,diverted,waiting:st.curb+st.station,batch:st.batch};
}
function cityDispatch(a,st,load,solar){
 const net=load-solar;
 const charge=Math.min(Math.max(0,design.gridImportLimit-net),a.power,Math.max(0,(a.capacity-st.charge)*60));
 const base=Math.min(design.gridImportLimit,Math.max(0,net+charge));
 const discharge=Math.min(Math.max(0,net-base),a.power,st.charge*60);
 const need=Math.max(0,net-base-discharge),extra=Math.min(need,a.extra==='full'?Infinity:Number(a.extra));
 st.charge=Math.max(0,Math.min(a.capacity,st.charge+(charge-discharge)/60));
 return {base,extra,discharge,charge,stored:st.charge,gap:Math.max(0,need-extra),curtailed:Math.max(0,-net-charge)};
}
function createCityModel(active,reference){
 // Each reference year starts with the installed designs' specified opening stocks.
 // Midnight checkpoints carry inventories and queues between days without replaying
 // a full year on every tick. Date jumps and design changes reproduce the same case.
 let year=null,openings=[],lastDay=null,frames=[];
 const same=Object.keys(reference).every(k=>active[k]===reference[k]);
 function run(day,opening,record){
  const st={...opening[0]},ref={...opening[1]},weather=cityWeather(day),profile=seasonProfile(weather.season);
  for(let m=0;m<1440;m++){
   const c=dailyConditions(weather,m,profile),d=operatingMinute(active,st,c);
   const baseline=same?d:operatingMinute(reference,ref,c);
   const municipal=c.municipal+(d.cooling-baseline.cooling)+(d.waterMW-baseline.waterMW)+
    (d.fleetMW-baseline.fleetMW)+(d.wasteMW-baseline.wasteMW);
   const load=municipal+d.campusMW,energy=cityDispatch(active.energy,st,load,c.solar);
   if(record)frames.push({c,d,energy,load,municipal});
  }
  return [st,same?st:ref];
 }
 return function frame(day,minute){
  const date=new Date(day*CITY_DAY),currentYear=date.getUTCFullYear(),first=Math.floor(Date.UTC(currentYear,0,1)/CITY_DAY);
  if(year!==currentYear){year=currentYear;lastDay=null;openings=[[cityStocks(active),cityStocks(reference)]];}
  if(lastDay!==day){
   while(openings.length<=day-first){const n=openings.length-1;openings.push(run(first+n,openings[n],false));}
   frames=[];openings[day-first+1]=run(day,openings[day-first],true);lastDay=day;
  }
  return frames[minute];
 };
}
