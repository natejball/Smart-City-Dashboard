const cityReference={
 energy:{name:'Reference battery',power:100,capacity:100,charge:100,powerCost:0,energyCost:0,extra:'0'},
 water:waterDefaults,mobility:fleetDefault,compute:computeDefault,buildings:buildingDefault,waste:wasteDefault
};
const cityKeys=Object.keys(cityReference),cityStorage='belmont.city.v1.';
const cityFieldSets={mobility:mobilityFields,compute:computeFields,buildings:buildingFields,waste:wasteFields};
const citySlots={energy:designs,water:waterSlots,mobility:mobilitySlots,compute:computeSlots,buildings:buildingSlots,waste:wasteSlots};
function storedCity(key){
 try{return JSON.parse(localStorage.getItem(cityStorage+key));}catch{return null;}
}
function saveCity(key,value){
 try{localStorage.setItem(cityStorage+key,JSON.stringify(value));return true;}catch{return false;}
}
function checkedCityDesign(key,value){
 if(key==='energy')return validBattery(value)&&['0','25','50','100','full'].includes(value.extra)?value:null;
 if(key==='water')return cleanWater(value);
 return numericValues(value,cityFieldSets[key],true);
}
const activeCity=Object.fromEntries(cityKeys.map(k=>[k,checkedCityDesign(k,storedCity(k))||cityReference[k]]));
let cityFrame=createCityModel(activeCity,cityReference);
const cityDateFormat=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const weatherNames={normal:'Normal service',heat:'Extreme heat',dust:'Dust storm'};
const titleCase=s=>s[0].toUpperCase()+s.slice(1);
function initialAnchor(){
 const saved=storedCity('clock'),now=Date.now();
 if(saved&&Number.isFinite(saved.real)&&Number.isFinite(saved.city)&&Number.isFinite(new Date(saved.city).getTime()))return saved;
 const anchor={real:now,city:now-CITY_MST_OFFSET};saveCity('clock',anchor);return anchor;
}
let cityAnchor=initialAnchor(),lastCityMinute=null,isCity=null,cityReady=false,cityWide=false,cityCurrent=null;
let cityScene=null,lastSceneTime=null;
const cityRows=[
 ['Municipal load','Campus load','Total load','Solar output','Grid imports','Battery discharge','Battery charging','Battery stored','Unmet load'],
 ['Gross municipal demand','After conservation','Potable supply','Reclaimed for irrigation','Reclaimed for campus','Working tank','Emergency reserve','Unmet water'],
 ['Rider arrivals','Riders waiting','Shuttle interval','Freight processed','Trucks waiting'],
 ['IT load served','Campus power','Power ratio','Reclaimed cooling water','Batch work waiting'],
 ['Outdoor temperature','Occupied indoor temperature','District cooling load'],
 ['Ambient PM₁₀','Transfer throughput','Material recovered','Waste waiting','Processing power']
];
const cityNotes=[
 'Municipal load includes building cooling, water services, transit and waste processing. Campus power is added once. Battery charging uses spare solar or unused base grid capacity.',
 'Municipal demand starts at 115 gallons per resident per day. The 18 MGD reference supply is provisional. Reclaimed water is shared between the campus and eligible irrigation.',
 'Shuttle demand rises around the morning and evening commutes. The freight corridor and the active gate design both limit throughput.',
 'The reference campus processes 40 MW of IT work. An assisted design uses available reclaimed water, then runs dry. The displayed power ratio is for this minute.',
 'Outdoor conditions and the active envelope determine heat gains. Cooling power replaces the reference building contribution in municipal load.',
 'Dust can curtail outdoor processing. Material waiting at the curb or transfer station carries forward until capacity becomes available.'
];
const cityCells=[],cityDesignNames=[];
function makeCityCards(){
 cityKeys.forEach((key,i)=>{
  const card=document.createElement('article'),name=document.createElement('h2'),active=document.createElement('p'),list=document.createElement('dl'),detail=document.createElement('details'),summary=document.createElement('summary'),note=document.createElement('p');
  name.textContent=domainNames[i];active.className='city-design-name';cityDesignNames.push(active);cityCells.push([]);
  for(const label of cityRows[i]){
   const pair=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');
   dt.textContent=label;pair.append(dt,dd);list.append(pair);cityCells[i].push(dd);
  }
  summary.textContent='Metric notes';note.textContent=cityNotes[i];detail.append(summary,note);card.append(name,active,list,detail);byId('grid').append(card);
 });
}
const cityNumber=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
const cityVal=(v,unit)=>Number.isFinite(v)?cityNumber.format(v)+' '+unit:'No service';
function cityReadings(f){
 const {c,d,energy:e}=f, mw=v=>cityVal(v,'MW'),mgd=v=>cityVal(v,'MGD');
 return [
  [mw(f.municipal),mw(d.campusMW),mw(f.load),mw(c.solar),mw(e.base+e.extra),mw(e.discharge),mw(e.charge),cityVal(e.stored,'MWh'),mw(e.gap)],
  [mgd(c.demandWater),mgd(d.demand),mgd(activeCity.water.supply),mgd(d.reclaimed),mgd(d.campusReuse),cityVal(d.tank,'MG'),cityVal(d.reserve,'MG'),mgd(d.waterGap)],
  [cityVal(c.riders,'/h'),String(Math.round(d.riders)),cityVal(d.headway,'min'),cityVal(d.received,'trucks/h'),String(Math.round(d.trucks))],
  [mw(d.it),mw(d.campusMW),d.it?(d.campusMW/d.it).toFixed(2):'Idle',cityVal(d.waterLpm,'L/min'),cityVal(d.batch,'MWh IT')],
  [cityVal(c.temp,'°F'),cityVal(d.indoor,'°F'),mw(d.cooling)],
  [cityVal(c.pm,'µg/m³'),cityVal(d.processed,'t/h'),cityVal(d.diverted,'t/h'),cityVal(d.waiting,'t'),mw(d.wasteMW)]
 ];
}
function sendCityState(){
 if(!isCity||!cityReady||!cityCurrent)return;
 const {c,d}=cityCurrent.frame;
 const stamp=cityCurrent.day*1440+cityCurrent.minute;
 const seek=lastSceneTime!==null&&(stamp<lastSceneTime||stamp-lastSceneTime>10);
 lastSceneTime=stamp;
 cityScene.contentWindow.postMessage({type:'belmont:overlook',state:{
  season:c.season,scenario:c.event,eventMinute:c.phase,intensity:c.strength,seek,
  minuteOfDay:cityCurrent.minute,queue:d.riders,playing:isCity&&!document.hidden&&!document.body.classList.contains('capture'),
  externalClock:true,fullPanorama:cityWide}},'*');
}
function cityTick(force=false){
 if(!isCity||document.hidden&&!force)return;
 const virtual=cityAnchor.city+(Date.now()-cityAnchor.real)*CITY_RATE,whole=Math.floor(virtual/60000);
 if(!force&&whole===lastCityMinute)return;
 lastCityMinute=whole;
 const day=Math.floor(whole/1440),minute=whole-day*1440,date=new Date(whole*60000),frame=cityFrame(day,minute);
 cityCurrent={day,minute,frame};
 const stamp=String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
 byId('cityDate').textContent=cityDateFormat.format(date);byId('cityClock').textContent=stamp+' MST';
 byId('cityClock').dateTime=date.toISOString().slice(0,16)+'-07:00';
 if(!byId('cityJump').open)byId('cityWhen').value=date.toISOString().slice(0,16);
 byId('citySeason').textContent=titleCase(frame.c.season);
 const phase=frame.c.event==='normal'?'':frame.c.phase<60?' · Developing':frame.c.phase<120?' · Peak':' · Easing';
 byId('cityConditions').textContent=weatherNames[frame.c.event]+phase;
 byId('cityConditions').classList.toggle('event',frame.c.event!=='normal');
 byId('reportState').textContent=byId('cityDate').textContent+' · '+stamp+' MST · '+weatherNames[frame.c.event];
 cityReadings(frame).forEach((vals,i)=>{cityDesignNames[i].textContent=activeCity[cityKeys[i]].name;
  vals.forEach((v,j)=>{if(cityCells[i][j].textContent!==v)cityCells[i][j].textContent=v;});});
 sendCityState();
}
function inspectCity(show){
 const focused=document.activeElement;
 document.body.classList.toggle('city-inspect',show);document.querySelector('main').inert=show;
 byId('cityViewActions').hidden=!show;
 if(show){
  cityWide=matchMedia('(max-aspect-ratio: 1/1)').matches;
  byId('fitCity').setAttribute('aria-pressed',String(cityWide));sendCityState();
  byId('backToCity').focus({preventScroll:true});
 }
 else{cityWide=false;byId('fitCity').setAttribute('aria-pressed','false');if(focused?.closest('#cityViewActions')&&isCity)byId('viewCity').focus({preventScroll:true});sendCityState();}
}
function setCityMode(on){
 const changed=isCity!==on;
 isCity=on;if(changed){lastCityMinute=null;lastSceneTime=null;lastLabState='';}
 document.body.classList.toggle('live-city',on);
 byId('cityConsole').hidden=byId('viewCity').hidden=!on;
 if(!on&&document.body.classList.contains('city-inspect'))inspectCity(false);
 if((on||lab)&&!cityScene){
  cityScene=document.createElement('iframe');cityScene.id='cityScene';cityScene.title='Southern bridge overlook';cityScene.tabIndex=-1;cityScene.setAttribute('aria-hidden','true');
  byId('sceneHost').append(cityScene);
  // The offline edition fills srcdoc with the same versioned animation.
  cityScene.src='overlook-v0.14.html?background&v=1.1.0';
 }
 const visible=on||lab;
 if(cityScene){if(!visible&&!cityScene.hidden&&cityReady)postScene({playing:false});cityScene.hidden=!visible;}
 if(!lab)lastLabState='';

}
function slotDesign(key,i){
 const slot=citySlots[key][i];
 if(key!=='energy')return checkedCityDesign(key,slot.design);
 const [power,capacity,charge]=slot.controls.map(el=>Number(el.value));
 return {...(slot.custom||cityReference.energy),name:slot.custom?.name||('Battery design '+slot.name),
  power,capacity,charge,extra:extraImport.value};
}
function bootCity(){
 makeCityCards();
 cityKeys.forEach(key=>citySlots[key].forEach((slot,i)=>{
  const card=slot.card||slot.heading.parentElement,button=document.createElement('button');
  button.type='button';button.className='city-apply';button.textContent='Apply to City';
  button.setAttribute('aria-label','Apply '+domainNames[cityKeys.indexOf(key)]+' design '+('AB'[i])+' to City');
  button.onclick=()=>{
   const picked=slotDesign(key,i);activeCity[key]=picked;
   const persisted=saveCity(key,picked);
   cityFrame=createCityModel(activeCity,cityReference);lastCityMinute=null;
   byId('cityApplyStatus').textContent=picked.name+' is now active in City Operations.'+(persisted?'':' This browser could not save it for the next visit.');
  };
  card.append(button);
 }));
 byId('jumpForm').onsubmit=e=>{
  e.preventDefault();const value=byId('cityWhen').value;
  if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value))return;
  const requested=Date.parse(value+':00Z');if(!Number.isFinite(requested)||new Date(requested).toISOString().slice(0,16)!==value)return;
  cityAnchor={real:Date.now(),city:requested};saveCity('clock',cityAnchor);
  byId('cityJump').open=false;cityTick(true);byId('cityJump').querySelector('summary').focus();
 };
 byId('viewCity').onclick=()=>inspectCity(true);byId('backToCity').onclick=()=>inspectCity(false);
 byId('fitCity').onclick=()=>{cityWide=!cityWide;byId('fitCity').setAttribute('aria-pressed',String(cityWide));sendCityState();};
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.body.classList.contains('city-inspect'))inspectCity(false);});
 window.addEventListener('beforeprint',()=>{if(document.body.classList.contains('city-inspect'))inspectCity(false);});
 window.addEventListener('message',e=>{
  if(!cityScene||e.source!==cityScene.contentWindow||e.data?.type!=='belmont:overlook-ready')return;
  if(e.origin!==location.origin&&!(location.protocol==='file:'&&['null','file://'].includes(e.origin)))return;
  cityReady=true;if(lab)syncLabScene();else sendCityState();
 });
 document.addEventListener('visibilitychange',()=>{if(lab)syncLabScene();else{if(!document.hidden)cityTick(true);sendCityState();}});
 window.addEventListener('storage',e=>{
  if(e.key===cityStorage+'clock'||e.key===null)cityAnchor=initialAnchor();
  const keys=e.key===null?cityKeys:cityKeys.filter(k=>e.key===cityStorage+k);
  if(keys.length){for(const k of keys)activeCity[k]=checkedCityDesign(k,storedCity(k))||cityReference[k];cityFrame=createCityModel(activeCity,cityReference);}
  if(keys.length||e.key===cityStorage+'clock')cityTick(true);
 });
 setInterval(cityTick,150);
}
bootLab();bootCity();update();
