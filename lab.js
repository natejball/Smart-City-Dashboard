let lastLabState='';
const labMeasure=new Intl.NumberFormat('en-US',{minimumFractionDigits:1,maximumFractionDigits:2});
function renderLabPrimary(card,label,value,unit,minute){
 let line=card.querySelector('.lab-primary');
 if(!line){
  line=document.createElement('div');line.className='lab-primary';
  line.append(document.createElement('span'),document.createElement('strong'),document.createElement('small'));
  card.querySelector('h3').after(line);
 }
 line.children[0].textContent=label+' at '+time(minute)+' MST';
 line.children[1].textContent=labMeasure.format(value);
 line.children[2].textContent=unit;
}
function focusLabSection(){
 const mobile=byId('labSection');
 (mobile.getClientRects().length?mobile:byId('domainBar').querySelector('[aria-pressed="true"]')).focus();
}
function postScene(state){
 cityScene.contentWindow.postMessage({type:'belmont:overlook',state},'*');
}
// Read the same cached experiment runs as the A/B cards. Linked designs and
// Lab stress settings are already incorporated by their respective solvers.
const labTrends={
 water:['Potable demand','MGD',waterSlots,waterRun,f=>Math.max(0,f.demand-f.reclaimed-f.campusGap)],
 mobility:['Freight throughput','trucks/h',mobilitySlots,mobilityRun,f=>f.freightThroughput],
 compute:['Campus power','MW',computeSlots,computeRun,f=>f.power],
 buildings:['Cooling demand','MW',buildingSlots,buildingRun,f=>f.power],
 waste:['Transfer throughput','t/h',wasteSlots,wasteRun,f=>f.throughput]
};
function renderLabTrend(id,minute,batteryTraces){
 let name,unit,series,floor=0,labels=['Design A','Design B'];
 if(domain==='overview'){
  name='Outdoor temperature';unit='°F';
  const pair=[id,compare.value];
  labels=pair.map((key,i)=>(i?'Comparison':'Selected')+' · '+scenarios[key].name);
  series=pair.map(key=>Array.from({length:duration+1},(_,m)=>baseSample(key,m).at('temp')));
  floor=Math.floor((Math.min(...series.flat())-1)/5)*5;
 }else if(domain==='energy'){
  name='Unmet load';unit='MW';series=batteryTraces;
 }else{
  const [title,units,slots,run,value]=labTrends[domain];
  name=title;unit=units;series=slots.map(slot=>run(slot,id).frames.map(value));
 }
 const legend=series.map((trace,i)=>labels[i]+'  '+labMeasure.format(trace[minute])+' '+unit);
 byId('labTrendName').textContent=name+' over time';
 byId('labTraceA').textContent=legend[0];byId('labTraceB').textContent=legend[1];
 const panel=byId('labTrend');
 if(panel.open&&panel.getClientRects().length){
  const reading=name+' from 14:00 to 17:00 MST. At '+time(minute)+', '+legend.join(', ')+'.';
  drawWaterPlot(byId('labTrendPlot'),series,minute,false,unit,reading,floor,true);
 }
}
function syncLabScene(){
 if(!lab||!cityReady||!cityScene)return;
 const id=selector.value,minute=Number(slider.value),extreme=id==='heat'||id==='dust';
 const playing=Boolean(timer)&&!document.hidden&&!document.body.classList.contains('capture');
 const signature=[id,minute,playing].join('/');
 if(signature===lastLabState)return;
 lastLabState=signature;
 postScene({labMinute:minute,labStepMs,season:extreme?'summer':id,scenario:extreme?id:'normal',playing});
}
function updateLabView(id,minute){
 document.body.classList.toggle('scenario-lab',lab);
 byId('labTrend').hidden=byId('domainBar').hidden=byId('mobileDomain').hidden=!lab;
 if(!lab)return;
 byId('labSection').value=domain;
 const extreme=id==='heat'||id==='dust';
 const phase=minute===0?'Onset':minute===duration?'Ended':minute<60?'Developing':minute<=120?'Peak':'Easing';
 const label=extreme?weatherNames[id]+' · '+phase:titleCase(id)+' · Normal service';
 byId('labCondition').textContent=label;
 byId('labCondition').classList.toggle('alert',extreme&&minute<duration);
 slider.setAttribute('aria-valuetext',time(minute)+' MST, '+label);
 syncLabScene();
}
function bootLab(){
 const select=byId('labSection'),button=byId('labCompact'),preference='belmont.lab.compact.v1';
 for(const item of byId('domainBar').children)select.add(new Option(item.textContent,item.value));
 select.onchange=()=>{domain=select.value;render()};
 const trend=byId('labTrend'),wide=matchMedia('(min-width:760px) and (min-height:430px)');
 trend.open=wide.matches;
 wide.addEventListener('change',e=>{trend.open=e.matches;});
 trend.ontoggle=()=>{if(lab&&trend.open)render();};
 function setCompact(on){
  byId('labWindow').classList.toggle('compact',on);
  button.setAttribute('aria-expanded',String(!on));
  button.textContent=on?'Expand view':'Compact view';
 }
 let compact=false;try{compact=localStorage.getItem(preference)==='true';}catch{}
 setCompact(compact);
 button.onclick=()=>{
  const next=button.getAttribute('aria-expanded')==='true';setCompact(next);
  try{localStorage.setItem(preference,String(next));}catch{}
  render();
 };
}
