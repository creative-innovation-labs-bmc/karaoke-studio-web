import {editText,layoutCue,wordsOf} from './layout.js?v=lyric-speed';
import {plan,riseDuration} from './timing.js?v=lyric-speed';
import {Movie,encodeFrame} from './movie.js';
import {cueText,estimatedCue,importLyrics,stamp,exportSrt,exportAss,ZipWriter} from './karaoke.js';
const $ = id => document.getElementById(id);
const preview = $('canvas');
const audio = $('audio');
const fontFiles=new Map();
let linkedMedia='';
let videoFile=null,iconImage=null,iconData='',tinted=null,tintKey='',conversion=null;
const motionDefaults = {
  riseX:'0',riseY:'35',exitMode:'cut',exitScope:'cue',holdMs:'0',exitMs:'240',
  outlineAlpha:'100',shadowAlpha:'100',spread:'0',markerStroke:'0',markerStrokeAlpha:'100',
  markerShadow:'0',markerBlur:'12',markerDX:'5',markerDY:'10',markerShadowAlpha:'65',
  markerOutlineColour:'#191513',markerShadowColour:'#000000',backingOpacity:'100',backingRadius:'14',backingPadX:'7',backingPadY:'0',wordScale:'145'};
const backingIds = ['backing','backingOpacity','backingRadius','backingPadX','backingPadY'];
const styleIds = ['size','fps','font','fontSize','boxWidth','boxX','boxY','position','textColour','highlight','stroke','weight','slant','technique','marker','markerColour','backing',...Object.keys(motionDefaults),'outlineColour','shadow','shadowColour','blur','shadowX','shadowY','tint','iconScale'];
const states = {cues:[],name:'karaoke',time:0,selected:null,active:null,playing:false,rendering:false,cancel:false,audioUrl:null};
let anchor = 0;
let started = 0;
let tickId = 0;
const lyricHistory=[];
const lyricRedo=[];
const lyricDraftFields=new Set();
let cueButtons = new Map();
const holdSeconds = style => clamp(Number(style ? style.holdMs : $('holdMs').value)||0,0,5000)/1000;
function motionStyle(){
  return Object.fromEntries(['technique','exitMode','exitScope','exitMs','holdMs'].map(id=>[id,$(id).value]));
}
function displayEnd(cues,i,hold,style){
  const cue=cues[i];
  const local=plan(cue,style,(cues[i+1]?.start??Infinity)-cue.start);
  if(local)return cue.start+local.end;
  const end=cues[i].end;
  return Math.max(end,Math.min(end+hold,cues[i+1]?.start ?? Infinity));
}
function fullDuration(){
  const style=motionStyle(),hold=holdSeconds(style);
  return states.cues.reduce((length,_,i)=>Math.max(length,displayEnd(states.cues,i,hold,style)),Number.isFinite(audio.duration)?audio.duration:0);
}
const clamp = (n,min,max) => Math.min(max,Math.max(min,n));
const sizeSelect = $('size');
const quickSize = $('quickSize');
const quickFps = $('quickFps');
quickSize.replaceChildren(...Array.from(sizeSelect.options,option=>option.cloneNode(true)));
quickFps.replaceChildren(...Array.from($('fps').options,option=>option.cloneNode(true)));

function aspectRatio(width,height) {
  let a=width, b=height;
  while (b) [a,b]=[b,a%b];
  return width/a+':'+height/a;
}
function installSize(value) {
  if (!/^\d{1,4}x\d{1,4}$/.test(value)) return false;
  const [width,height]=value.split('x').map(Number);
  if ([width,height].some(n=>n<1 || n>8192)) return false;
  for (const select of [sizeSelect,quickSize]) {
    if (!Array.from(select.options).some(o=>o.value===value)) {
      select.querySelector('[data-custom]')?.remove();
      const option=new Option(aspectRatio(width,height)+' · '+width+' × '+height+' (custom)',value);
      option.dataset.custom='true';
      select.add(option);
    }
  }
  return true;
}
function syncFormat() {
  const [width,height]=sizeSelect.value.split('x').map(Number);
  quickSize.value=sizeSelect.value;
  quickFps.value=$('fps').value;
  $('customWidth').value=width;
  $('customHeight').value=height;
  $('formatLabel').textContent=aspectRatio(width,height)+' · '+width+' × '+height+' · '+quickFps.value+' fps ▾';
}
function toggleQuick(open) {
  $('quickFormat').hidden=!open;
  $('formatLabel').setAttribute('aria-expanded',String(open));
  (open?quickSize:$('formatLabel')).focus();
}
$('formatLabel').onclick=()=>toggleQuick($('quickFormat').hidden);
$('quickDone').onclick=()=>toggleQuick(false);
$('quickFormat').onkeydown=event=>{if(event.key==='Escape') toggleQuick(false);};
$('quickCustom').onclick=()=>{
  toggleQuick(false);
  $('dimensions').open=true;
  $('customSize').open=true;
  $('customWidth').focus();
  $('customWidth').select();
};
$('customForm').onsubmit=event=>{
  event.preventDefault();
  const value=Number($('customWidth').value)+'x'+Number($('customHeight').value);
  if(installSize(value)) {sizeSelect.value=value;syncFormat();paint();}
};
for(const [quick,main] of [[quickSize,sizeSelect],[quickFps,$('fps')]]) {
  quick.onchange=()=>{main.value=quick.value;syncFormat();paint();};
  main.addEventListener('input',syncFormat);
}
syncFormat();
function placement(width,height){
  const mode=$('position').value, portrait=height>width*1.4;
  const w=clamp(Number($('boxWidth').value)||72,15,100);
  const x=mode==='manual'?Number($('boxX').value):portrait?46:50;
  const y=mode==='manual'?Number($('boxY').value):mode==='auto'?(portrait?46:height>=width?55:77):Number(mode);
  return {x:clamp(x,w/2,100-w/2),y:clamp(y,0,100),w};
}
function styleOptions() {
  const [width,height] = $('size').value.split('x').map(Number);
  return {...Object.fromEntries(styleIds.map(id=>[id,$(id).value])),width,height,fps:Number($('fps').value),font:$('font').value,weight:$('weight').value,slant:$('slant').value,
    fontSize:clamp(Number($('fontSize').value)||6,2,16),autoPlacement:$('position').value==='auto',position:placement(width,height).y,boxX:placement(width,height).x,boxWidth:placement(width,height).w,
    textColour:$('textColour').value,highlight:$('highlight').value,stroke:Number($('stroke').value)};
}
const activeAt = (cues,t,style=motionStyle()) => {
  const hold=holdSeconds(style);
  for (let i=cues.length-1;i>=0;i--) {
    const cue = cues[i];
    if (t >= cue.start && t < displayEnd(cues,i,hold,style)) return cue;
  }
  return null;
};

function groupWords(line) {
  const words = [];
  let word;
  for (const part of line) {
    for (const text of part.text.match(/\s+|\S+/g) || []) {
      if (/^\s/.test(text)) {
        if (word) word.space += text;
        else words.push({text:'',space:text,from:null,to:null});
        word = null;
        continue;
      }
      if (!word) {
        word = {text:'',space:'',from:null,to:null,motion:part.motion};
        words.push(word);
      }
      word.text += text;
      if (part.from !== null && part.to > part.from) {
        word.from = Math.min(word.from ?? part.from,part.from);
        word.to = Math.max(word.to ?? part.to,part.to);
      }
    }
  }
  return words;
}

const glyphCache=new Map();
function shadowGlyph(ctx,text,size,style){
  const spread=size*clamp(+style.spread,0,50)/100;
  const blur=size*clamp(+style.blur,0,50)/100;
  const key=JSON.stringify([ctx.font,text,spread,blur,style.shadowColour]);
  if(glyphCache.has(key))return glyphCache.get(key);
  const m=ctx.measureText(text),pad=Math.ceil(spread+blur*3+2);
  const x=pad+Math.ceil(m.actualBoundingBoxLeft), y=pad+Math.ceil(m.actualBoundingBoxAscent);
  const image=document.createElement('canvas');
  image.width=Math.max(1,x+Math.ceil(m.actualBoundingBoxRight)+pad);
  image.height=Math.max(1,y+Math.ceil(m.actualBoundingBoxDescent)+pad);
  const g=image.getContext('2d');
  g.font=ctx.font;g.fillStyle=g.strokeStyle=style.shadowColour;g.lineJoin='round';
  if(spread){g.lineWidth=spread*2;g.strokeText(text,x,y);}
  g.fillText(text,x,y);
  if(blur){const copy=document.createElement('canvas');copy.width=image.width;copy.height=image.height;
    copy.getContext('2d').drawImage(image,0,0);g.clearRect(0,0,image.width,image.height);
    g.filter='blur('+blur+'px)';g.drawImage(copy,0,0);}
  const result={image,x,y};
  if(glyphCache.size>=128)glyphCache.delete(glyphCache.keys().next().value);
  glyphCache.set(key,result);
  return result;
}
let markerCache;
function markerSprite(style){
  const key=[style.marker,style.tint,style.markerColour,style.markerStroke,style.markerStrokeAlpha,style.markerOutlineColour].join('|');
  if(markerCache?.key===key && markerCache.source===iconImage)return markerCache.image;
  const face=document.createElement('canvas');face.width=face.height=192;
  const f=face.getContext('2d');f.fillStyle=style.markerColour;
  const diameter=96;
  if(style.marker==='custom'){
    if(iconImage){const image=markerImage(style),ratio=diameter/Math.max(image.width,image.height);
      f.drawImage(image,96-image.width*ratio/2,96-image.height*ratio/2,image.width*ratio,image.height*ratio);}
  }else if(style.marker==='ball'){f.beginPath();f.arc(96,96,48,0,2*Math.PI);f.fill();}
  else {f.textAlign='center';f.textBaseline='middle';f.font='bold 96px sans-serif';f.fillText(style.marker==='star'?'★':'♪',96,96);}
  const image=document.createElement('canvas');image.width=image.height=192;
  const g=image.getContext('2d'),r=diameter*clamp(+style.markerStroke,0,30)/100;
  if(r && +style.markerStrokeAlpha){
    for(let i=0;i<32;i++){const a=i*Math.PI/16;g.drawImage(face,r*Math.cos(a),r*Math.sin(a));}
    g.globalCompositeOperation='source-in';g.globalAlpha=clamp(+style.markerStrokeAlpha,0,100)/100;
    g.fillStyle=style.markerOutlineColour;g.fillRect(0,0,192,192);
    g.globalCompositeOperation='source-over';g.globalAlpha=1;
  }
  g.drawImage(face,0,0);markerCache={key,source:iconImage,image};return image;
}

function applyExit(ctx,style,time,end,duration,x,y,size,ready,exact){
  if(!style.exitMode || style.exitMode==='cut')return;
  let span=Math.min(clamp(+style.exitMs,20,2000)/1000,Math.max(.001,duration/2));
  // On tight transitions, keep the entrance intact and reserve a short fade.
  const hold=holdSeconds(style);
  if(hold && exact==null){
    const available=Math.max(0,end-ready);
    span=Math.min(span,Math.max(available-hold,available*.2));
    if(!span)return;
  }
  if(exact!=null)span=exact;
  if(!span)return;
  const t=clamp(1-(end-time)/span,0,1);
  if(!t)return;
  ctx.globalAlpha*=1-t;
  if(style.exitMode==='up'||style.exitMode==='down')ctx.translate(0,(style.exitMode==='up'?-1:1)*size*.8*t*t);
  if(style.exitMode==='shrink'){ctx.translate(x,y);ctx.scale(1-t,1-t);ctx.translate(-x,-y);}
}
function draw(canvas, style, cue, time, thumbnail=false) {
  const ctx = canvas.getContext('2d');
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0,0,width,height);
  if (!cue) return {top:0,bottom:0};

  let lines = [[]];
  const index=thumbnail?-1:states.cues.indexOf(cue);
  const local=thumbnail?null:plan(cue,style,(index<0?Infinity:states.cues[index+1]?.start??Infinity)-cue.start);
  for(const part of local?.parts??cue.parts) {
    part.text.split('\n').forEach((text,i) => {
      if (i) lines.push([]);
      if (text) lines.at(-1).push({...part,text});
    });
  }
  const scaling = style.technique === 'scale';
  if (scaling) lines = lines.map(groupWords);
  const amount = scaling ? clamp(Number(style.wordScale || motionDefaults.wordScale),100,200)/100-1 : 0;
  const spans = part => ({
    textWidth:ctx.measureText(part.text).width,
    spaceWidth:part.space ? ctx.measureText(part.space).width : 0
  });
  let fontSize = Math.min(width,height)*style.fontSize/100;
  const setFont = () => { ctx.font = style.slant+' '+style.weight+' '+fontSize+'px "'+style.font+'", sans-serif'; };
  const measure = row => {
    let width = 0, largestWord = 0;
    for (const part of row) {
      const {textWidth,spaceWidth} = spans(part);
      width += textWidth + spaceWidth;
      if (part.from !== null) largestWord = Math.max(largestWord,textWidth);
    }
    return width + largestWord*amount;
  };
  setFont();
  const boxWidth=width*(Number(style.boxWidth)||90)/100;
  const paragraphs=lines;
  function wrap(){
    if(thumbnail) return paragraphs;
    return paragraphs.flatMap(line=>{
      const rows=[],words=[];
      let word=[];
      for(const part of line){
        for(const token of part.text.match(/\S+\s*|\s+/g)||[]){
          word.push({...part,text:token});
          if(/\s$/.test(token)||part.space){words.push(word);word=[];}
        }
      }
      if(word.length) words.push(word);
      let row=[];
      for(const unit of words){
        if(row.length && measure(row.concat(unit))>boxWidth){rows.push(row);row=[];}
        row.push(...unit);
      }
      rows.push(row);
      return rows;
    });
  }
  const lineHeight = 1.12+amount;
  const verticalBudget=height*(style.autoPlacement && height>width*1.4 ? .35 : .60);
  function fits(){
    setFont();
    lines=wrap();
    const units=lines.length*lineHeight+(style.marker?1.4:.3);
    return lines.every(row=>measure(row)<=boxWidth+.01) && fontSize*units<=verticalBudget;
  }
  if(!fits()){
    let low=0,high=fontSize;
    for(let step=0;step<9;step++){
      fontSize=(low+high)/2;
      if(fits()) low=fontSize;
      else high=fontSize;
    }
    fontSize=Math.max(.01,low);
    setFont();
    lines=wrap();
  }
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.lineWidth = fontSize * style.stroke || 1;
  ctx.strokeStyle = style.outlineColour;
  const relative = time-cue.start;
  const gap = fontSize*lineHeight;
  const headroom=fontSize*(style.marker?1.6+amount+.26*(Number(style.iconScale)||100)/100:1+amount);
  const blockTop=headroom+(lines.length-1)*gap;
  const bottom=fontSize*.4*(1+amount);
  const baseline=clamp(height*style.position/100+(blockTop-bottom)/2,blockTop,height-bottom);
  const centreX=width*(Number(style.boxX)||50)/100;
  const setting = (key,max) => {
    const value = Number(style[key] ?? motionDefaults[key]);
    return clamp(Number.isFinite(value) ? value : Number(motionDefaults[key]),0,max)/100;
  };
  ctx.save();
  const hold=holdSeconds(style);

  const screenEnd=(index<0 ? cue.end+hold : displayEnd(states.cues,index,hold,style))-cue.start;
  const wordEnd=part=>part.motion ? part.motion.end : hold ? Math.min(screenEnd,part.to+hold) : part.to;
  const readyAt=part=>part.from+(style.technique==='rise'?riseDuration(part):0);
  const wordExit=(part,x,y,h)=>applyExit(ctx,style,relative,wordEnd(part),part.to-part.from,x,y,h,readyAt(part),part.motion?.fade);
  const last=hold||local ? lines.flat().filter(p=>p.from!==null && p.text.trim()).at(-1) : null;
  const separate=local?!local.group:style.exitScope==='word';
  if(!separate)applyExit(ctx,style,relative,screenEnd,cue.end-cue.start,centreX,baseline-blockTop/2,fontSize,last?readyAt(last):0,local?.span);
  lines.forEach((line,i) => {
    const y = baseline-(lines.length-1-i)*gap;
    const activePart = line.find(part => part.from!==null && relative>=part.from && relative<Math.min(part.motion?.end??Infinity,part===last ? wordEnd(part) : part.to));
    const duration = activePart ? activePart.to-activePart.from : 0;
    const elapsed = activePart ? relative-activePart.from : 0;
    const progress = duration ? clamp(elapsed/duration,0,1) : 0;
    const motion=activePart?.motion;
    const entrancePhase=motion?.enter&&motion.duration ? clamp((relative-motion.from)/motion.duration,0,1) : 1;
    const ramp = Math.min(.12,duration/2);
    const phase = ramp ? clamp(Math.min(motion?.enter?entrancePhase:elapsed/ramp,(wordEnd(activePart)-relative)/ramp),0,1) : 0;
    const activeScale = 1+amount*phase*phase*(3-2*phase);
    let rowWidth = 0;
    const placements = line.map(part => {
      const {textWidth,spaceWidth} = spans(part);
      const scale = part===activePart ? activeScale : 1;
      const w = textWidth*scale+spaceWidth;
      const position = {part,x:rowWidth,w,scale};
      rowWidth += w;
      return position;
    });
    for (const pos of placements) pos.x += centreX-rowWidth/2;
    const active = placements.find(pos=>pos.part===activePart);
    if (active && style.technique==='plate') {
      const h=fontSize, hop=Math.sin(Math.PI*progress)*h*.12;
      const padX = h*setting('backingPadX',80), padY = h*setting('backingPadY',50);
      ctx.save();
      if(separate)wordExit(active.part,active.x+active.w/2,y-h*.4,h);
      ctx.globalAlpha *= entrancePhase*setting('backingOpacity',100);
      ctx.fillStyle=style.backing;
      ctx.beginPath();
      ctx.roundRect(active.x-padX,y-h*.87-hop-padY,ctx.measureText(active.part.text.trimEnd()).width+2*padX,h*1.12+2*padY,h*setting('backingRadius',100));
      ctx.fill();
      ctx.restore();
    }
    for(const pos of placements) {
      const {part,x,w}=pos;
      const timed=part.from!==null;
      const onset=relative-part.from;
      const incoming=part.motion?.enter;
      const age=incoming?relative-part.motion.from:onset;
      const entering=incoming||(style.technique==='rise'&&timed);
      if(entering && age<0)continue;
      ctx.save();
      if((timed||part.motion) && separate){
        if(relative>=wordEnd(part)){ctx.restore();continue;}
        wordExit(part,x+w/2,y-fontSize*.4,fontSize);
      }
      if (pos.scale !== 1) {
        ctx.translate(x,y);
        ctx.scale(pos.scale,pos.scale);
        ctx.translate(-x,-y);
      }
      if(entering) {
        const duration=incoming?part.motion.duration:riseDuration(part);
        const entrance=duration?clamp(age/duration,0,1):1;
        const travel=style.technique==='rise'?fontSize*(1-entrance)**2/100:0;
        ctx.translate(clamp(+style.riseX,-200,200)*travel,clamp(+style.riseY,-200,200)*travel);
        ctx.globalAlpha*=entrance;
      }
      if(style.shadow==='1' && +style.shadowAlpha){
        const mask=shadowGlyph(ctx,part.text,fontSize,style);
        ctx.save();ctx.globalAlpha*=setting('shadowAlpha',100);
        ctx.drawImage(mask.image,x-mask.x+fontSize*clamp(+style.shadowX,-50,50)/100,y-mask.y+fontSize*clamp(+style.shadowY,-50,50)/100);
        ctx.restore();
      }
      if(+style.stroke && +style.outlineAlpha){
        ctx.save();ctx.globalAlpha*=setting('outlineAlpha',100);
        ctx.strokeText(part.text,x,y);ctx.restore();
      }
      ctx.fillStyle=pos===active && style.technique!=='sweep' ? style.highlight : style.textColour;
      ctx.fillText(part.text,x,y);
      ctx.shadowColor='transparent';
      if(style.technique==='sweep' && timed && onset>=0) {
        const fill=incoming && part.motion.duration ? clamp(age/part.motion.duration,0,1) : part.sweep && part.to>part.from ? clamp(onset/(part.to-part.from),0,1) : 1;
        if(fill<1) {ctx.beginPath();ctx.rect(x,y-fontSize*1.6,w*fill,fontSize*2.5);ctx.clip();}
        ctx.fillStyle=style.highlight;ctx.fillText(part.text,x,y);
      }
      ctx.restore();
    }
    if(active && style.marker) {
      const next=placements[placements.indexOf(active)+1];
      const centre=p=>p.x+ctx.measureText(p.part.text.trimEnd()).width*p.scale/2;
      const bx=centre(active)+(next ? centre(next)-centre(active) : 0)*progress;
      const by=y-fontSize*(active.scale*1.04+.44*Math.sin(Math.PI*progress));
      ctx.save();ctx.globalAlpha*=entrancePhase;ctx.fillStyle=style.markerColour;
      const scale=clamp(Number(style.iconScale)||100,25,300)/100;
      const diameter=fontSize*scale*(style.marker==='ball'?.21:style.marker==='custom'?.52:.4);
      if(separate)wordExit(active.part,bx,by,fontSize);
      if(style.markerShadow==='1'){
        ctx.shadowColor=style.markerShadowColour+Math.round(255*setting('markerShadowAlpha',100)).toString(16).padStart(2,'0');
        ctx.shadowBlur=diameter*setting('markerBlur',100);
        ctx.shadowOffsetX=diameter*clamp(+style.markerDX,-100,100)/100;
        ctx.shadowOffsetY=diameter*clamp(+style.markerDY,-100,100)/100;
      }
      ctx.drawImage(markerSprite(style),bx-diameter,by-diameter,diameter*2,diameter*2);
      ctx.restore();
    }
  });
  ctx.restore();
  return {boxTop:baseline-blockTop,boxBottom:baseline+bottom,top:Math.max(0,Math.floor(baseline-(lines.length-1)*gap-fontSize*8)),bottom:Math.min(height,Math.ceil(baseline+fontSize*8))};
}

function report(message,error=false) {
  $('status').textContent = message;
  $('status').classList.toggle('error',error);
}
const palettes={
  'Electric lime':['#89c925','#34472e','#ffffff','#101810','#89c925','#182014'],
  Sunset:['#ffad70','#933f65','#fff7ee','#381728','#ffd682','#30152b'],
  Arctic:['#78e5ff','#284b80','#f1faff','#081629','#a8f2ff','#132c44'],
  Monochrome:['#ffffff','#434343','#cecece','#000000','#ffffff','#171717']
};
const colourIds=['highlight','backing','textColour','shadowColour','markerColour','outlineColour'];
$('palette').onchange=()=>{
  const values=palettes[$('palette').value];
  if(values){colourIds.forEach((id,i)=>$(id).value=values[i]);clearSelection();paint();}
};
function paintGuides(config,bounds){
  if($('position').value!=='manual'){
    $('boxX').value=config.boxX;
    $('boxY').value=config.position;
  }
  const box=$('dragBox'),h=preview.height;
  const top=bounds.boxTop??h*(config.position/100-.04);
  const bottom=bounds.boxBottom??top+h*.08;
  Object.assign(box.style,{left:(config.boxX-config.boxWidth/2)+'%',width:config.boxWidth+'%',top:100*top/h+'%',height:100*(bottom-top)/h+'%'});
  box.hidden=!$('editBox').checked;
  $('thirdLines').hidden=!$('thirds').checked;
  $('midLines').hidden=!$('centreGuide').checked;
  const platform=$('platform').value;
  $('safeArea').hidden=!platform;
  $('safeArea').dataset.note=platform==='LinkedIn feed'?'Feed controls · approximate':platform+' · approximate';

  $('safeArea').style.inset=({'Instagram Reels':'14% 6% 35%','YouTube Shorts':'15% 18% 35% 4.5%','LinkedIn feed':'10% 10% 20%'})[platform]||'0';
}
$('placeBox').onclick=()=>{
  $('editBox').checked=true;
  $('editBox').closest('details').open=true;
  preview.scrollIntoView({block:'center'});
  paint();
};
for(const id of ['editBox','thirds','centreGuide','platform']) $(id).oninput=paint;
for(const id of ['boxX','boxY']) $(id).oninput=()=>{$('position').value='manual';paint();};
$('dragBox').onpointerdown=event=>{
  if(states.rendering)return;
  const box=$('dragBox'),rect=preview.getBoundingClientRect(),initial=styleOptions();
  const resize=event.target===$('resizeBox');
  box.setPointerCapture(event.pointerId);
  box.onpointermove=e=>{
    const dx=100*(e.clientX-event.clientX)/rect.width,dy=100*(e.clientY-event.clientY)/rect.height;
    $('position').value='manual';
    const w=resize?clamp(initial.boxWidth+2*dx,15,100):initial.boxWidth;
    $('boxWidth').value=Math.round(w);
    $('boxX').value=Math.round(clamp(initial.boxX+(resize?0:dx),w/2,100-w/2));
    $('boxY').value=Math.round(clamp(initial.position+(resize?0:dy),0,100));
    clearSelection();paint();
  };
  box.onlostpointercapture=()=>box.onpointermove=null;
};
function paint() {
  const config = styleOptions();
  if (preview.width !== Math.max(1,Math.round(config.width/2)) || preview.height !== Math.max(1,Math.round(config.height/2))) {
    preview.width = Math.max(1,Math.round(config.width/2));
    preview.height = Math.max(1,Math.round(config.height/2));
  }
  const cue = activeAt(states.cues,states.time);
  const bounds=draw(preview,config,cue,states.time);
  paintGuides(config,bounds);
  if (cue !== states.active) {
    cueButtons.get(states.active)?.classList.remove('active');
    cueButtons.get(cue)?.classList.add('active');
    states.active = cue;
  }
  drawTracks();
  const length = fullDuration();
  $('scrub').max = length || 1;
  $('scrub').value = states.time;
  $('scrub').disabled = !length || states.rendering;
  $('clock').value = stamp(states.time,2).replace(/^00:/,'') + ' / ' + stamp(length,2).replace(/^00:/,'');

}
function setButtons() {
  const have = states.cues.length>0;
  $('play').disabled = !fullDuration() || states.rendering;
  for (const id of ['exportAss','exportSrt','exportPng','exportMov']) $(id).disabled = !have || states.rendering;
  $('exportMp4').disabled=!have || !videoFile || !audio.videoWidth || states.rendering;
  $('arrange').disabled=!have || states.rendering;
  $('redoLyrics').disabled=!lyricRedo.length || states.rendering;
  $('undoLyrics').disabled=!lyricHistory.length || states.rendering;
  $('quickFormat').inert=states.rendering;
  $('customForm').inert=states.rendering;
  $('formatLabel').disabled=states.rendering;
  $('palette').disabled=states.rendering;
  $('gallery').inert=states.rendering;
  for(const id of ['saveProject','openProject','saveTemplate','openTemplate']) $(id).disabled=states.rendering;
  $('iconFile').disabled=states.rendering;
  $('cancelRender').hidden = !states.rendering;
  for (const id of ['demo','lyrics','audioFile','preset','fontFile','looks','lookName','saveLook',...styleIds]) $(id).disabled = states.rendering;
}
function pause() {
  stopAt=Infinity;
  states.playing = false;wakePlayer();
  cancelAnimationFrame(tickId);
  audio.pause();
  $('play').textContent = 'Play';
}
function tick(now) {
  if (!states.playing) return;
  const synced = !audio.paused && !audio.ended && Number.isFinite(audio.duration);
  states.time = Math.min(fullDuration(),synced ? audio.currentTime : anchor+(now-started)/1000);
  if (synced) { anchor = states.time; started = now; }
  paint();
  if (states.time >= Math.min(fullDuration(),stopAt)) pause();
  else tickId = requestAnimationFrame(tick);
}
function seek(time) {
  states.time = clamp(time,0,fullDuration());
  anchor = states.time;
  started = performance.now();
  if (Number.isFinite(audio.duration)) {
    audio.currentTime = Math.min(states.time,audio.duration);
    if (states.playing && states.time<audio.duration) audio.play().catch(() => {});
  }
  paint();
}
function play() {
  if (states.playing) { pause(); return; }
  if (states.time>=fullDuration()) seek(0);
  states.playing = true;wakePlayer();
  $('play').textContent = 'Pause';
  anchor = states.time;
  started = performance.now();
  if (Number.isFinite(audio.duration) && states.time<audio.duration) {
    audio.currentTime = states.time;
    audio.play().catch(() => report('Audio playback is unavailable. The preview will run silently.',true));
  }
  tickId = requestAnimationFrame(tick);
}
let target=-1, overrides=[], screenSettings={}, timingText='', stopAt=Infinity;
const readSettings=p=>({inMs:p.inMs,stayMs:p.stayMs});
function refreshTiming(cue,keep=-1){
  timingText=cueText(cue);
  screenSettings=readSettings(cue);
  overrides=wordsOf(cue).map(w=>readSettings(w.parts[0]));
  target=keep<overrides.length?keep:-1;
  renderTargets();
}
function renderTargets(){
  const tokens=timingText.match(/\S+/gu)||[];
  $('targets').replaceChildren();
  ['Whole screen',...tokens].forEach((label,i)=>{
    const b=document.createElement('button');
    b.type='button';b.textContent=label;
    b.onclick=()=>{target=i-1;showTiming();drawTracks();};
    $('targets').append(b);
  });
  showTiming();
}
function currentSettings(){return target<0?screenSettings:overrides[target];}
const fields=[['localIn','inRange','inMs'],['localStay','stayRange','stayMs']];
function showTiming(){
  const settings=currentSettings();
  for(const [id,slider,key] of fields){
    const fallback=target<0||key==='stayMs'&&$('exitScope').value==='cue'?undefined:screenSettings[key];
    $(id).placeholder=fallback==null?'Auto':String(fallback);
    $(id).value=settings[key]??'';
    $(slider).value=settings[key]??fallback??(key==='inMs'?180:0);
  }
  hintTiming();
}
function hintTiming(){
  Array.from($('targets').children).forEach((b,i)=>{
    const obj=i?overrides[i-1]:screenSettings;
    b.setAttribute('aria-pressed',String(i-1===target));
    b.classList.toggle('adjusted',obj.inMs!=null||obj.stayMs!=null);
  });
  $('timingHint').textContent=(target<0?($('exitScope').value==='word'?'Each word holds after its entrance.':'The screen holds after the last word enters.'):'Word '+(target+1)+' holds after its entrance, then exits independently.')+' Lower entrance values are faster. Blank inherits defaults. The next screen takes priority.';
}
for(const [id,slider,key] of fields){
  $(slider).oninput=()=>{$(id).value=$(slider).value;$(id).oninput();};
  $(id).oninput=()=>{
    currentSettings()[key]=$(id).value===''?undefined:clamp(+$(id).value,0,+$(id).max);
    $(slider).value=$(id).value||0;
    hintTiming();
  };
}
$('resetTiming').onclick=()=>{Object.assign(currentSettings(),{inMs:undefined,stayMs:undefined});showTiming();};
$('cueText').addEventListener('input',()=>{
  const value=$('cueText').value.trim();
  const old=timingText.match(/\S+/gu)||[],next=value.match(/\S+/gu)||[];
  if(old.length!==next.length){
    let a=0,b=0;
    while(a<Math.min(old.length,next.length)&&old[a]===next[a])a++;
    while(b<Math.min(old.length,next.length)-a&&old.at(-1-b)===next.at(-1-b))b++;
    overrides=next.map((_,i)=>i<a?overrides[i]:i>=next.length-b?overrides[i+old.length-next.length]:{});
    target=-1;
  }
  timingText=value;renderTargets();
});
function withTiming(cue){
  const changed=overrides.some(o=>o.inMs!=null||o.stayMs!=null)||cue.parts.some(p=>p.inMs!=null||p.stayMs!=null);
  const parts=changed?wordsOf(cue).flatMap((w,i)=>w.parts.map((p,j)=>({...p,...overrides[i],text:p.text+(j===w.parts.length-1?w.after:'')}))):cue.parts;
  return {...cue,...screenSettings,parts};
}
$('tryTiming').onclick=()=>{
  if(!states.selected||!$('editor').reportValidity())return;
  const keep=target;
  if(!applyLyrics(c=>[c===states.selected?editedCue(c):c],'Lyric timing applied.'))return;
  const c=states.selected;
  refreshTiming(c,keep);
  const start=wordsOf(c)[target]?.parts[0]?.from??0;
  const style=styleOptions();
  stopAt=displayEnd(states.cues,states.cues.indexOf(c),holdSeconds(style),style);
  const local=plan(c,style,Infinity);
  if(local && c.start+local.end>stopAt+.001){
    $('timingHint').textContent='Timing saved. The next screen cuts this preview short by '+Math.round((c.start+local.end-stopAt)*1000)+' ms.';
  }
  seek(c.start+Math.max(0,start-.25));play();
};

function selectCue(cue) {
  lyricDraftFields.clear();
  states.selected = cue;
  $('editor').hidden = !cue;
  const index=states.cues.indexOf(cue);
  $('mergePrev').disabled=index<=0;
  $('mergeNext').disabled=index<0 || index===states.cues.length-1;
  for (const [entry,button] of cueButtons) button.setAttribute('aria-pressed',String(entry===cue));
  if (!cue) return;
  $('cueText').value = cueText(cue);refreshTiming(cue);
  $('cueStart').value = Number(cue.start.toFixed(3));
  $('cueEnd').value = Number(cue.end.toFixed(3));
}
function updateCues() {
  cueButtons = new Map();
  const list = $('cues');
  list.replaceChildren();
  states.active = null;
  for (const cue of states.cues) {
    const button = Object.assign(document.createElement('button'),{type:'button',className:'cue'});
    const time = Object.assign(document.createElement('span'),{className:'cue-time',textContent:stamp(cue.start,2).replace(/^00:/,'')});
    const label = Object.assign(document.createElement('span'),{textContent:cueText(cue)});
    button.append(time,label);
    button.addEventListener('click',() => {
      if (states.rendering) return;
      pause();
      selectCue(cue);
      seek(cue.start);
    });
    cueButtons.set(cue,button);
    list.append(button);
  }
  const estimateCount = states.cues.filter(cue => cue.estimated).length;
  $('count').textContent = states.cues.length+' cues';
  if (!states.cues.length) {
    const hint = Object.assign(document.createElement('p'),{className:'body micro',textContent:'Import an ASS, SSA or SRT file to start.'});
    list.append(hint);
  }
  selectCue(states.selected);
  paint();
  setButtons();
  return estimateCount;
}
function loadCues(cues,name,skipped=0) {
  pause();
  states.selected = null;
  lyricHistory.length=0;
  lyricRedo.length=0;
  states.cues = cues;
  states.name = name.replace(/\.(ass|ssa|srt)$/i,'');
  $('lyricName').textContent = name;
  const estimates = updateCues();
  seek(0);
  report(estimates
    ? estimates+' cues use estimated word timing.'+(skipped?' Skipped '+skipped+' invalid cues.':'')
    : 'Imported karaoke timings.'+(skipped?' Skipped '+skipped+' invalid cues.':''));
}
function download(blob,name) {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'),{href:url,download:name});
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url),60_000);
}
const asPng = canvas => new Promise((resolve,reject) => canvas.toBlob(
  blob => blob ? resolve(blob) : reject(new Error('The browser could not encode a PNG frame.')),'image/png'));
async function exportPng() {
  pause();
  const style = styleOptions();
  const cues = states.cues;
  const total = Math.ceil(fullDuration()*style.fps);
  if (total>18_000) { report('This export exceeds 18,000 frames. Choose a lower frame rate or a shorter source.',true); return; }
  const canvas = document.createElement('canvas');
  canvas.width = style.width;
  canvas.height = style.height;
  const zip = new ZipWriter();
  const progress = $('progress');
  const name = states.name;
  states.rendering = true;
  states.cancel = false;
  progress.hidden = false;
  progress.max = total;
  progress.value = 0;
  selectCue(null);
  setButtons();
  paint();
  report('Rendering '+total.toLocaleString()+' transparent frames…');
  try {
    await readyFont(style);
    const blank = await asPng(canvas);
    for(let i=0;i<total;i++) {
      if (states.cancel) { report('Render cancelled.'); return; }
      const t = i/style.fps;
      const cue = activeAt(cues,t,style);
      if (cue) draw(canvas,style,cue,t);
      const png = cue ? await asPng(canvas) : blank;
      await zip.add('karaoke_'+String(i+1).padStart(6,'0')+'.png',png);
      if (zip.size>750_000_000) throw new Error('This render exceeds the in-browser size limit. Try a smaller frame size or lower frame rate.');
      if (i%12===0 || i+1===total) {
        progress.value = i+1;
        await new Promise(resolve => setTimeout(resolve,0));
      }
    }
    if (states.cancel) { report('Render cancelled.'); return; }
    download(zip.finish(),name+'-'+style.fps+'fps-PNG.zip');
    report(total.toLocaleString()+' transparent PNG frames exported at '+style.fps+' fps.');
  } catch(error) { report(error.message,true); }
  finally {
    states.rendering = false;
    progress.hidden = true;
    setButtons();
    paint();
  }
}

$('demo').addEventListener('click',() => {
  const demo = '[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n'
    + 'Dialogue: 0,0:00:00.50,0:00:03.30,Default,,0,0,0,,{\\kf55}Take {\\kf30}a {\\kf75}breath, {\\kf50}then {\\kf70}sing\n'
    + 'Dialogue: 0,0:00:03.50,0:00:07.00,Default,,0,0,0,,{\\kf60}Watch {\\kf30}the {\\kf70}colour {\\kf45}move {\\kf45}with {\\kf100}you';
  loadCues(importLyrics(demo,'Demo.ass').cues,'Demo.ass');
  seek(.94);
});
$('lyrics').addEventListener('change',async event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = '';
  try {
    let content;
    const bytes = await file.arrayBuffer();
    const mark = new Uint8Array(bytes,0,Math.min(2,bytes.byteLength));
    if (mark[0]===255&&mark[1]===254) content = new TextDecoder('utf-16le').decode(bytes);
    else if (mark[0]===254&&mark[1]===255) content = new TextDecoder('utf-16be').decode(bytes);
    else content = new TextDecoder('utf-8').decode(bytes);
    const {cues,skipped} = importLyrics(content,file.name);
    loadCues(cues,file.name,skipped);
  } catch(error) { report(error.message,true); }
});
$('audioFile').addEventListener('change',event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = '';
  pause();
  if (states.audioUrl) URL.revokeObjectURL(states.audioUrl);
  states.audioUrl = URL.createObjectURL(file);
  videoFile=(file.type==='video/mp4'||/\.mp4$/i.test(file.name))?file:null;
  audio.hidden=!videoFile;
  audio.src = states.audioUrl;
  setButtons();
  linkedMedia=file.name; $('audioName').textContent=file.name;
});
audio.addEventListener('loadedmetadata',() => { seek(0); setButtons(); });
audio.addEventListener('error',() => { report('This media file could not be decoded by your browser.',true); paint(); setButtons(); });
$('play').addEventListener('click',play);
$('scrub').addEventListener('input',event => seek(Number(event.target.value)));
for (const id of styleIds) $(id).addEventListener('input',paint);
$('cancelEdit').addEventListener('click',() => {selectCue(null);paint()});
function lyricSnapshot(){
  return {cues:states.cues,selected:states.selected,time:states.time};
}
function rememberLyrics(){
  lyricRedo.length=0;
  lyricHistory.push(lyricSnapshot());
  if(lyricHistory.length>30) lyricHistory.shift();
}
function restoreLyrics(redo){
  const source=redo?lyricRedo:lyricHistory;
  if(states.rendering || !source.length)return;
  const target=source.pop();
  (redo?lyricHistory:lyricRedo).push(lyricSnapshot());
  pause();
  states.cues=target.cues;
  states.selected=target.selected;
  updateCues();seek(target.time);
  report(redo?'Lyric change restored.':'Lyric change undone.');
}
$('undoLyrics').onclick=()=>restoreLyrics(false);
$('redoLyrics').onclick=()=>restoreLyrics(true);
$('editor').addEventListener('input',event=>lyricDraftFields.add(event.target));
document.addEventListener('keydown',event=>{
  if(drag)return;
  if(event.defaultPrevented || event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey))return;
  const key=event.key.toLowerCase();
  const redo=(key==='z' && event.shiftKey) || (key==='y' && event.ctrlKey && !event.shiftKey);
  if(key!=='z' && !redo)return;
  const field=event.target;
  if(field.isContentEditable || lyricDraftFields.has(field))return;
  if(field.matches?.('textarea,input:not([type=range]):not([type=checkbox])') && !$('editor').contains(field))return;
  if(states.rendering || !(redo?lyricRedo:lyricHistory).length)return;
  event.preventDefault();restoreLyrics(redo);
});
function editedCue(cue){
  const text=$('cueText').value.trim();
  const originalStart=Number(cue.start.toFixed(3)),originalEnd=Number(cue.end.toFixed(3));
  const start=+$('cueStart').value===originalStart?cue.start:+$('cueStart').value;
  const end=+$('cueEnd').value===originalEnd?cue.end:+$('cueEnd').value;
  if(start<0 || end<=start || !text) throw Error('Enter lyrics and an end time after the start.');
  const changed=text===cueText(cue)?cue:editText(cue,text);
  const ratio=(end-start)/(cue.end-cue.start);
  return withTiming({...changed,start,end,parts:changed.parts.map(p=>p.from===null?p:{...p,from:p.from*ratio,to:p.to*ratio})});
}
function wordMeasure(){
  const ctx=document.createElement('canvas').getContext('2d');
  ctx.font=$('slant').value+' '+$('weight').value+' 100px "'+$('font').value+'"';
  return text=>ctx.measureText(text).width;
}
function applyLyrics(transform,message){
  if(states.rendering) return;
  try{
    const changes=states.cues.map(transform);
    const selected=changes[states.cues.indexOf(states.selected)]?.[0]??null;
    rememberLyrics(); pause();
    states.cues=changes.flat().sort((a,b)=>a.start-b.start);
    states.selected=selected;
    updateCues(); report(message);return true;
  }catch(error){report(error.message,true);}
}
$('arrange').onclick=()=>{
  if(!$('wordLimit').reportValidity() || !+$('wordLimit').value) return;
  const one=$('layoutScope').value==='one';
  if(one && !states.selected){report('Select a lyric cue first.',true);return;}
  const width=wordMeasure();
  applyLyrics(cue=>one && cue!==states.selected?[cue]:layoutCue(cue===states.selected?editedCue(cue):cue,+$('wordLimit').value,+$('lineLimit').value,width),'Lyric screens arranged.');
};
$('editor').addEventListener('submit',event=>{
  event.preventDefault();
  applyLyrics(cue=>[cue===states.selected?editedCue(cue):cue],'Lyric edit saved.');
});
$('splitCue').onclick=()=>{
  const input=$('cueText'),cursor=input.selectionStart;
  const words=[...input.value.matchAll(/\S+/gu)];
  const index=words.findIndex(match=>match.index>=cursor);
  if(index<=0){report('Place the cursor before a word after the first word.',true);return;}
  applyLyrics(cue=>cue===states.selected?layoutCue(editedCue(cue),words.length,1,wordMeasure(),index):[cue],'Cue split into two screens.');
};
function joinCues(first,second){
  const start=Math.min(first.start,second.start);
  const parts=[];
  for(const cue of [first,second]){
    const offset=cue.start-start;
    for(const part of cue.parts){
      const merged={...part,inMs:part.inMs??cue.inMs};
      if(cue===first && cue.stayMs!=null && part.stayMs==null)merged.stayMs=cue.stayMs;
      if(part.from!==null){merged.from+=offset;merged.to+=offset;}
      parts.push(merged);
    }
    if(cue===first && parts.length && !/\s$/.test(parts.at(-1).text) && !/^\s/.test(second.parts[0]?.text||'')){
      parts.at(-1).text+=' ';
    }
  }
  return {...first,inMs:undefined,stayMs:second.stayMs,start,end:Math.max(first.end,second.end),estimated:Boolean(first.estimated||second.estimated),parts};
}
function mergeNeighbour(direction){
  const selected=states.selected,index=states.cues.indexOf(selected);
  const neighbour=states.cues[index+direction];
  if(states.rendering || index<0 || !neighbour || !$('editor').reportValidity())return;
  applyLyrics(cue=>{
    if(cue===neighbour)return [];
    if(cue!==selected)return [cue];
    const edited=editedCue(selected);
    return [direction<0?joinCues(neighbour,edited):joinCues(edited,neighbour)];
  },'Cues merged. Word timings preserved.');
}
$('mergePrev').onclick=()=>mergeNeighbour(-1);
$('mergeNext').onclick=()=>mergeNeighbour(1);
$('exportAss').addEventListener('click',() => {
  download(new Blob([exportAss(states.cues,styleOptions())],{type:'text/plain'}),states.name+'.ass');
  report('ASS exported with karaoke timings.');
});
$('exportSrt').addEventListener('click',() => {
  download(new Blob([exportSrt(states.cues)],{type:'text/plain'}),states.name+'.srt');
  report('SRT exported with line timings.');
});
$('exportPng').addEventListener('click',exportPng);
$('cancelRender').addEventListener('click',() => { states.cancel = true; conversion?.cancel().catch(()=>{}); });
// Timeline edits use the same lyric draft and history as the text editor.
const player=$('player'), tracks=$('trackRows'), scrollBox=$('trackScroll');
let shown,drag,zoom=1,idleTimer;
function wakePlayer(){
  player.classList.remove('idle');
  clearTimeout(idleTimer);
  if(player.classList.contains('big')&&states.playing)
    idleTimer=setTimeout(()=>player.classList.add('idle'),2200);
}
function bigMode(on){
  player.classList.toggle('big',on);
  $('expand').title=on?'Exit full screen (Esc)':'Full screen (F)';
  $('expand').setAttribute('aria-label',on?'Exit full screen':'Full screen');
  $('expand').querySelector('path').setAttribute('d',on?'M2 7H7V2 M13 2V7H18 M18 13H13V18 M7 18V13H2':'M2 8V2H8 M12 2H18V8 M18 12V18H12 M8 18H2V12');
  wakePlayer();
}
async function togglePlayer(){
  if(document.fullscreenElement===player){await document.exitFullscreen();return;}
  if(player.classList.contains('big')){bigMode(false);return;}
  bigMode(true);
  try{await player.requestFullscreen?.();}catch{/* Keep the in-window view on embedded browsers. */}
}
$('expand').onclick=togglePlayer;
document.addEventListener('fullscreenchange',()=>bigMode(document.fullscreenElement===player));
for(const name of ['pointermove','pointerdown','focusin'])player.addEventListener(name,wakePlayer);
preview.ondblclick=()=>{if(!$('editBox').checked)togglePlayer()};
document.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey||e.repeat||e.target.matches('input,textarea,select,[contenteditable]'))return;
  if(drag)return;
  if(e.key.toLowerCase()==='f'||(e.key==='Escape'&&player.classList.contains('big'))){e.preventDefault();togglePlayer();}
  if(e.code==='Space'&&player.classList.contains('big')&&!$('play').disabled){e.preventDefault();play();}
});
function seconds(t){return Math.max(0,t).toFixed(2)+' s'}
function drawTracks(){
  player.style.setProperty('--ratio',preview.width/preview.height);
  if(drag){moveHead();return;}
  const cue=states.selected||states.active||states.cues.find(c=>c.start>=states.time)||states.cues.at(-1);
  $('timeline').hidden=!cue||states.rendering;
  if(!cue||states.rendering){shown=null;return;}
  const style=motionStyle(),key=JSON.stringify([style,zoom,states.selected?target:-1]);
  if(shown?.cue===cue&&shown.key===key){moveHead();return;}
  const index=states.cues.indexOf(cue),limit=(states.cues[index+1]?.start??Infinity)-cue.start;
  const local=plan(cue,style,limit);
  const words=wordsOf(local||cue);
  const tail=holdSeconds(style),end=displayEnd(states.cues,index,tail,style)-cue.start;
  const rows=words.map(w=>{
    const timed=w.parts.filter(p=>p.from!==null),from=timed[0]?.from??0,to=timed.at(-1)?.to??cue.end-cue.start;
    const motion=w.parts[0].motion;
    const duration=motion?.duration??(style.technique==='rise'?riseDuration({from,to}):0);
    const individual=style.exitScope==='word';
    const until=motion?.end??(individual?Math.min(end,to+tail):end);
    const fade=motion?.fade??(style.exitMode==='cut'?0:Math.min(+style.exitMs/1000,(individual?to-from:cue.end-cue.start)/2));
    return {text:w.text,from,duration,stay:Math.max(0,until-fade-from-duration),fade};
  });
  const span=Math.max(.5,Math.min(Math.max(end,cue.end-cue.start)+1.5,limit),end);
  if(shown?.index!==index){scrollBox.scrollLeft=0;scrollBox.scrollTop=0;}
  shown={cue,index,rows,limit,span,key};
  $('lineNumber').textContent='Lyric '+(index+1)+' / '+states.cues.length;
  $('prevLine').disabled=!index;$('nextLine').disabled=index===states.cues.length-1;
  $('lessZoom').disabled=zoom<=1;$('moreZoom').disabled=zoom>=8;
  tracks.replaceChildren();tracks.style.width=zoom*100+'%';
  tracks.style.setProperty('--limit',Math.min(100,limit/span*100)+'%');
  function lane(label,i){
    const row=document.createElement('div'),name=document.createElement('button'),line=document.createElement('div');
    row.className='tl-row';name.className='tl-name';line.className='tl-lane';
    name.textContent=label;name.title=label;name.type='button';
    name.onclick=()=>{if(chooseWord(i))seek(cue.start+(rows[i]?.from??0))};
    if(states.selected===cue&&i===target)row.classList.add('chosen');
    row.append(name,line);tracks.append(row);
    line.onpointerdown=e=>{
      if(e.button!==0||e.target.closest('button'))return;
      pause();line.setPointerCapture(e.pointerId);
      const b=line.getBoundingClientRect();
      const scrub=ev=>{
        seek(cue.start+clamp((ev.clientX-b.left)/b.width,0,1)*span);
      };
      if(!states.selected)selectCue(cue);
      const move=ev=>{if(ev.pointerId===e.pointerId)scrub(ev)};
      function done(){
        document.removeEventListener('pointermove',move);
        document.removeEventListener('pointerup',done);
        document.removeEventListener('pointercancel',done);
      }
      document.addEventListener('pointermove',move);
      document.addEventListener('pointerup',done);
      document.addEventListener('pointercancel',done);
      scrub(e);
    };
    return line;
  }
  const ruler=lane('Screen',-1);
  const raw=span*55/Math.max(1,ruler.clientWidth);
  const step=[.05,.1,.2,.25,.5,1,2,5,10,20,30,60].find(n=>n>=raw)??Math.ceil(raw);
  tracks.style.setProperty('--tick',100*step/span+'%');
  for(let n=0;n<span-step*.35;n+=step){
    const tick=document.createElement('em');
    tick.textContent=Number(n.toFixed(2))+'s';tick.style.left=n/span*100+'%';ruler.append(tick);
  }
  rows.forEach((r,i)=>{
    r.line=lane(r.text,i);
    for(const type of ['in','stay','out']){
      const seg=document.createElement('div');seg.className='tl-seg tl-'+type;
      r.line.append(seg);r[type+'Bar']=seg;
      if(type==='out')continue;
      const grip=document.createElement('button');grip.type='button';grip.className='grip '+type;
      grip.setAttribute('aria-label',(type==='in'?'Entrance':'Hold')+' for '+r.text+' (word '+(i+1)+')');
      grip.onpointerdown=e=>startGrip(e,r,i,type);
      grip.onkeydown=e=>{
        if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
        e.preventDefault();startGrip(null,r,i,type);
        if(!drag)return;
        changeGrip((e.key==='ArrowRight'?1:-1)*(e.shiftKey?.25:1/Number($('fps').value)));
        finishGrip(true);
        tracks.children[i+1]?.querySelector('.grip.'+type)?.focus({preventScroll:true});
      };
      r.line.append(grip);r[type+'Grip']=grip;
    }
    positionBars(r);
  });
  readout(rows[states.selected===cue?target:-1]);moveHead();
}
function moveHead(){
  if(!shown)return;
  const p=(states.time-shown.cue.start)/shown.span;
  tracks.style.setProperty('--head',100*clamp(p,0,1)+'%');
  tracks.style.setProperty('--show',p>=0&&p<=1?'1':'0');
}
function readout(r){
  $('inTime').textContent='Entrance'+(r?' '+seconds(r.duration):'');
  $('stayTime').textContent='Hold'+(r?' '+seconds(r.stay):'');
  $('outTime').textContent='Exit'+(r?' '+seconds(r.fade):'');
}
function positionBars(r){
  const pct=t=>clamp(t/shown.span,0,1)*100+'%';
  let x=r.from;
  for(const [type,len] of [['in',r.duration],['stay',r.stay],['out',r.fade]]){
    const bar=r[type+'Bar'];bar.style.left=pct(x);bar.style.width=pct(Math.min(len,shown.span-x));x+=len;
    if(type!=='out'){
      const grip=r[type+'Grip'];grip.style.left=pct(x);grip.title=(type==='in'?'Entrance ':'Hold ')+seconds(len);
    }
  }
}
function chooseWord(i){
  if(!shown||states.rendering)return false;
  pause();
  if(states.selected!==shown.cue)selectCue(shown.cue);
  if($('cueText').value.trim()!==cueText(shown.cue)||+$('cueStart').value!==Number(shown.cue.start.toFixed(3))||+$('cueEnd').value!==Number(shown.cue.end.toFixed(3))||!$('editor').reportValidity()){
    $('trackHelp').textContent='Apply your lyric text edits before changing the timeline.';return false;
  }
  target=i;showTiming();return true;
}
function startGrip(e,r,i,type){
  if(drag||e&&e.button!==0||!chooseWord(i))return;
  const field=type==='in'?'inMs':'stayMs';
  drag={r,i,type,field,original:{...currentSettings()},base:type==='in'?r.duration:r.stay,
    time:states.time,old:states.cues,width:r.line.getBoundingClientRect().width,x:e?.clientX,id:e?.pointerId};
  readout(r);
  if(e){e.preventDefault();e.currentTarget.focus({preventScroll:true});e.currentTarget.setPointerCapture(e.pointerId);}
}
function changeGrip(delta){
  const {r,field,base,type,old}=drag;
  const max=Math.max(0,shown.limit-r.from-(type==='stay'?r.duration:0));
  const ms=Math.round(clamp(base+delta,0,Math.min(max,type==='in'?5:30))*1000);
  currentSettings()[field]=ms;showTiming();
  if(type==='in')r.duration=ms/1000;else r.stay=ms/1000;
  const edited=editedCue(shown.cue);
  const motion=wordsOf(plan(edited,motionStyle(),shown.limit))[drag.i].parts[0].motion;
  r.fade=motion.fade;r.stay=Math.max(0,motion.end-motion.fade-motion.from-motion.duration);
  drag.changed=true;
  positionBars(r);readout(r);
  $('trackHelp').textContent=r.text+' · '+(motion.end>=shown.limit?'Next lyric reached':'Release to save · Esc to cancel');
  states.cues=old.slice();states.cues[shown.index]=edited;
  try{seek(edited.start+Math.max(0,(type==='in'?motion.from+motion.duration:motion.end-motion.fade)-.001));}
  finally{states.cues=old;}
}
function finishGrip(save){
  const d=drag;if(!d)return;
  drag=null;
  const at=states.time;states.time=d.time;
  if(save&&d.changed){
    applyLyrics(c=>[c===shown.cue?editedCue(c):c],'Word timing saved.');
    target=d.i;showTiming();
  }else Object.assign(currentSettings(),d.original);
  showTiming();shown.key=null;seek(save&&d.changed?at:d.time);
  $('trackHelp').textContent='Drag purple for entrance or green for hold. Arrow keys adjust one frame. Ctrl+Z undoes a drag.';
}
document.addEventListener('pointermove',e=>{
  if(drag&&e.pointerId===drag.id&&(drag.changed||Math.abs(e.clientX-drag.x)>1))
    changeGrip((e.clientX-drag.x)*shown.span/drag.width);
});
document.addEventListener('pointerup',e=>{if(drag&&drag.id===e.pointerId)finishGrip(true)});
document.addEventListener('pointercancel',()=>finishGrip(false));
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&drag)finishGrip(false)});
function browseLine(offset){
  const c=states.cues[shown.index+offset];if(!c)return;
  pause();selectCue(c);seek(c.start);
}
$('prevLine').onclick=()=>browseLine(-1);
$('nextLine').onclick=()=>browseLine(1);
$('replayLine').onclick=()=>{
  const {cue,index}=shown;pause();seek(cue.start);
  const style=motionStyle();stopAt=displayEnd(states.cues,index,holdSeconds(style),style);play();
};
$('moreZoom').onclick=()=>{zoom*=2;drawTracks()};
$('lessZoom').onclick=()=>{zoom/=2;drawTracks()};


updateCues();
$('fontFile').onchange = async event => {
  const file=event.target.files[0];
  if (!file) return;
  event.target.value='';
  try {
    const family=file.name.replace(/\.[^.]+$/,'').replace(/[^\p{L}\p{N} _-]/gu,' ') || 'Imported font';
    const face=await new FontFace(family,await file.arrayBuffer()).load();
    document.fonts.add(face);
    fontFiles.set(family,file);
    if (![...$('font').options].some(o=>o.value===family)) $('font').add(new Option(family,family));
    $('font').value=family;
    paint(); report('Loaded '+family+'.');
  } catch { report('Could not load this font. Try a TTF, OTF, WOFF or WOFF2 file.',true); }
};
$('exportMov').onclick = async () => {
  pause();
  const style=styleOptions(), total=Math.ceil(fullDuration()*style.fps);
  const filename=states.name+'-'+style.fps+'fps-animation.mov';
  let stream, chunks=[], chunkBytes=0;
  async function flush() {
    if(stream && chunks.length) {
      await stream.write(new Blob(chunks)); chunks=[]; chunkBytes=0;
    }
  }
  states.rendering=true; states.cancel=false; selectCue(null); setButtons(); paint();
  const progress=$('progress');
  try {
    if(window.showSaveFilePicker) {
      try {
        const handle=await window.showSaveFilePicker({suggestedName:filename,types:[{description:'QuickTime movie',accept:{'video/quicktime':['.mov']}}]});
        stream=await handle.createWritable();
      } catch(e) { if(e.name!=='SecurityError') throw e; }
    }
    const movie=new Movie(style.width,style.height,style.fps,async data=>{
      chunks.push(data); chunkBytes+=data.byteLength;
      if(stream && chunkBytes>=1024*1024) await flush();
    });
    const canvas=document.createElement('canvas');
    canvas.width=style.width; canvas.height=style.height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    let previous={top:0,bottom:0,pixels:new Uint32Array()};
    progress.max=total; progress.value=0; progress.hidden=false;
    await readyFont(style);
    await movie.begin();
    for(let i=0;i<total;i++) {
      if(states.cancel) throw new DOMException('Cancelled','AbortError');
      const t=i/style.fps;
      const band=draw(canvas,style,activeAt(states.cues,t,style),t);
      band.pixels=band.bottom>band.top ? new Uint32Array(ctx.getImageData(0,band.top,canvas.width,band.bottom-band.top).data.buffer) : new Uint32Array();
      const key=i%(style.fps*2)===0;
      await movie.frame(encodeFrame(canvas.width,canvas.height,band,previous,key),key);
      previous=band;
      if(i%8===0) {
        progress.value=i+1;
        report('Encoding Animation MOV · '+(i+1).toLocaleString()+' / '+total.toLocaleString()+' frames');
        await new Promise(resolve=>setTimeout(resolve,0));
      }
    }
    await movie.finish();
    if(stream) { await flush(); await stream.close(); stream=null; }
    else download(new Blob(chunks,{type:'video/quicktime'}),filename);
    report('Exported one transparent Animation MOV at '+style.fps+' fps.');
  } catch(e) {
    if(stream) await stream.abort().catch(()=>{});
    report(e.name==='AbortError'?'Export cancelled.':e.message,e.name!=='AbortError');
  } finally { states.rendering=false; progress.hidden=true; setButtons(); paint(); }
};

function readyFont(style) {
  return document.fonts.load(style.slant+' '+style.weight+' 32px "'+style.font+'"');
}
document.fonts.addEventListener('loadingdone',()=>{glyphCache.clear();paint();});
const lookKey='karaoke.techniques.v1';
function readLooks() {try{return JSON.parse(localStorage.getItem(lookKey)||'[]');}catch{return [];}}
function refreshLooks() {
  $('looks').replaceChildren(new Option('Choose technique',''));
  readLooks().forEach(item=>$('looks').add(new Option(item.name,item.name)));
}
const lookIds=styleIds.filter(id=>!['size','fps'].includes(id));
$('saveLook').onclick=()=>{
  const name=$('lookName').value.trim();
  if(!name){report('Give this technique a name first.',true);return;}
  const values=Object.fromEntries(lookIds.map(id=>[id,$(id).value]));
  const items=readLooks().filter(item=>item.name!==name);
  items.push({name,values,icon:values.marker==="custom"?iconData:""});
  try{localStorage.setItem(lookKey,JSON.stringify(items));refreshLooks();$('looks').value=name;report('Technique saved in this browser.');}
  catch{report('This browser could not save the technique.',true);}
};
$('looks').onchange=async()=>{
  const look=readLooks().find(item=>item.name===$('looks').value);
  if(!look)return;
  const missing=![...$('font').options].some(o=>o.value===look.values.font);
  for(const id of lookIds)if(!(missing && id==='font')){const value=look.values[id]??motionDefaults[id];if(value!==undefined)$(id).value=value;}
  if(look.icon) await setIcon(look.icon);
  clearSelection(); $('lookName').value=look.name;conditionalControls();paint();
  report(missing?'Load the custom font file for '+look.values.font+' to finish restoring this technique.':'Technique restored.');
};
refreshLooks();
async function setIcon(data) {
  const image=new Image();image.src=data;await image.decode();
  if(!image.naturalWidth||!image.naturalHeight)throw new Error('The icon has no drawable dimensions.');
  iconImage=image; iconData=data; tinted=null;
}
function markerImage(style) {
  if(style.tint!=='tint')return iconImage;
  if(tinted && tintKey===style.markerColour)return tinted;
  const ratio=384/Math.max(iconImage.width,iconImage.height);
  tinted=document.createElement('canvas');
  tinted.width=Math.max(1,Math.round(iconImage.width*ratio));tinted.height=Math.max(1,Math.round(iconImage.height*ratio));
  const c=tinted.getContext('2d');c.drawImage(iconImage,0,0,tinted.width,tinted.height);
  c.globalCompositeOperation='source-in'; c.fillStyle=style.markerColour;c.fillRect(0,0,tinted.width,tinted.height);
  tintKey=style.markerColour;return tinted;
}
$('iconFile').onchange=async event=>{
  const file=event.target.files[0];event.target.value='';if(!file)return;
  try{
    const reader=new FileReader();
    const data=await new Promise((resolve,reject)=>{reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});
    await setIcon(data);$('marker').value='custom';clearSelection();conditionalControls();paint();report('Loaded '+file.name+'.');
  }catch{report('Could not read this image. Choose a PNG or a self-contained SVG.',true);}
};

const templateRows=[
 ['Electric lime','rise','Open Sans','#89c925','ball','#34472e'],
 ['Studio lime','sweep','Open Sans','#c7f97c','','#34472e'],
 ['Big Beat','scale','Open Sans','#ffca6f','','#45366a'],
 ['Golden hour','sweep','PT Serif','#ffd492','','#594132'],
 ['Bubblegum','plate','Verdana','#ffffff','ball','#b32476'],
 ['Film titles','rise','PT Serif','#ffe7c7','','#363638'],
 ['Disco star','word','Open Sans','#ffe06e','star','#45366a'],
 ['Indigo ink','plate','PT Serif','#fff3cd','','#5550a5'],
 ['Blue note','sweep','PT Serif','#89deff','note','#334768'],
 ['Electric pop','rise','Verdana','#fa85dc','ball','#43283d'],
 ['White label','word','Arial','#1d242b','','#ffffff'],
 ['Signal red','plate','Open Sans','#ffffff','','#be334a'],
 ['Moonrise','rise','PT Serif','#d5baff','star','#3d3057'],
 ['Mint bounce','word','Trebuchet MS','#9df9dc','ball','#264157'],
 ['Cabaret','plate','Georgia','#ffe6b1','note','#751a37'],
 ['Afterglow','sweep','Georgia','#ffa77a','','#533930'],
 ['Neon note','rise','Open Sans','#a5eeff','note','#303d68'],
 ['Sunflower','word','PT Serif','#ffd550','ball','#594921']
];
const firstNames=['Electric lime','Big Beat','Film titles'];
templateRows.sort((a,b)=>(firstNames.includes(a[0])?firstNames.indexOf(a[0]):3)-(firstNames.includes(b[0])?firstNames.indexOf(b[0]):3));
const groupNames={sweep:'Sweep',plate:'Backing',rise:'Entrance',word:'Active word',scale:'Scaling'};
const defaults=Object.fromEntries(lookIds.map(id=>[id,$(id).value]));
const examples=templateRows.map(([name,technique,font,highlight,marker,backing],i)=>({
  name,values:{...defaults,technique,font,highlight,marker,backing,markerColour:highlight,
  textColour:name==='White label'?'#d2deeb':'#ffffff',weight:font==='PT Serif'?'400':'700',
  slant:['Golden hour','Cabaret','Afterglow'].includes(name)?'italic':'normal',
  fontSize:technique==='plate'?'7':'6',stroke:name==='White label'?'.085':'.04',outlineColour:name==='White label'?'#ffffff':'#191513',shadow:(i>1?i-1:i)%3===1?'1':'0'}}));
let selectedTemplate=0;
const sample=estimatedCue(0,2,'Sing it again');
const cards=[];
function clearSelection(){selectedTemplate=-1;cards.forEach(c=>c.button.setAttribute('aria-pressed','false'));}
function conditionalControls(){
  $('palette').value=Object.keys(palettes).find(name=>colourIds.every((id,i)=>$(id).value===palettes[name][i]))||'';

  const rise=$('technique').value==='rise',marker=!!$('marker').value;
  const controls=[
    [['riseX','riseY'],rise],[['exitMs'],$('exitMode').value!=='cut'],
    [['shadowAlpha','spread'],$('shadow').value==='1'],[['outlineAlpha'],+$('stroke').value>0],
    [['markerStroke','markerShadow'],marker],[['markerStrokeAlpha'],marker && +$('markerStroke').value>0],
    [['markerShadowAlpha','markerBlur','markerDX','markerDY'],marker && $('markerShadow').value==='1']
  ];
  for(const [ids,visible] of controls)for(const id of ids)$(id).closest('label').hidden=!visible;
  for(const [id,visible] of [...backingIds.filter(id=>id!=='backing').map(id=>[id,$('technique').value==='plate']),['wordScale',$('technique').value==='scale'],['iconScale',!!$('marker').value],['tint',$('marker').value==='custom'],...['blur','shadowX','shadowY'].map(id=>[id,$('shadow').value==='1'])]) $(id).closest('label').hidden=!visible;
}
function applyTemplate(index){
  clearSelection();selectedTemplate=index;
  for(const [id,value] of Object.entries(examples[index].values))$(id).value=value;
  $('lookName').value=examples[index].name;$('looks').value='';conditionalControls();
  cards[index].button.setAttribute('aria-pressed','true');
  if(!states.playing && !activeAt(states.cues,states.time) && states.cues.length)seek(states.cues[0].start+.15);
  paint();
}
for(const [i,template] of examples.entries()){
  const button=document.createElement('button'),canvas=document.createElement('canvas'),name=document.createElement('span');
  canvas.width=340;canvas.height=126;canvas.setAttribute('aria-hidden','true');
  button.className='template-card';button.setAttribute('aria-pressed',String(i===0));name.textContent=template.name;
  button.append(canvas,name);button.onclick=()=>applyTemplate(i);$('gallery').append(button);cards.push({button,canvas});
}

for(const id of lookIds)$(id).addEventListener('input',()=>{clearSelection();conditionalControls();});
$('looks').addEventListener('change',conditionalControls);

const visible=new Set();
const observer=new IntersectionObserver(entries=>entries.forEach(e=>e.isIntersecting?visible.add(e.target):visible.delete(e.target)));
cards.forEach(c=>observer.observe(c.canvas));
setInterval(()=>{
  if(document.hidden||states.rendering)return;
  const t=matchMedia('(prefers-reduced-motion: reduce)').matches?.85:(performance.now()/1000)%2;
  cards.forEach(({canvas},i)=>{if(visible.has(canvas))draw(canvas,{...examples[i].values,fontSize:22,position:68},sample,t,true);});
},100);
$('demo').click();applyTemplate(0);
$('exportMp4').onclick=async()=>{
  if(!videoFile||states.rendering)return;
  pause(); const config=styleOptions(),file=videoFile;
  const filename=file.name.replace(/\.mp4$/i,'')+'-karaoke.mp4';
  let stream;
  const progress=$('progress');
  states.rendering=true;states.cancel=false;setButtons();selectCue(null);paint();
  try{
    if(window.showSaveFilePicker){
      try{const handle=await showSaveFilePicker({suggestedName:filename,types:[{description:'MP4 video',accept:{'video/mp4':['.mp4']}}]});stream=await handle.createWritable();}
      catch(e){if(e.name!=='SecurityError')throw e;}
    }
    await readyFont(config);
    const {burnVideo}=await import('./burn.js');
    const layer=document.createElement('canvas');layer.width=config.width;layer.height=config.height;
    progress.max=1;progress.value=0;progress.hidden=false;report('Preparing captioned MP4…');
    const result=await burnVideo(file,config,t=>{draw(layer,config,activeAt(states.cues,t,config),t);return layer;},{
      stream,onReady:c=>{conversion=c;if(states.cancel)throw new DOMException('Cancelled','AbortError');},
      onProgress:f=>{progress.value=f;report('Encoding captioned MP4 · '+Math.round(f*100)+'%');}
    });
    if(stream){await stream.close();stream=null;}else download(result.blob,filename);
    report('Exported captioned MP4 ('+(result.codec==='avc'?'H.264':'VP9')+').');
  }catch(e){if(stream)await stream.abort().catch(()=>{});report(states.cancel||e.name==='AbortError'?'Export cancelled.':e.message,true);}
  finally{conversion=null;states.rendering=false;progress.hidden=true;setButtons();paint();}
};

const gallery=$('gallery');
function updateGalleryNavigation(){
  const left=gallery.getBoundingClientRect().left;
  const right=left+gallery.clientWidth;
  const matches=cards.filter(({button})=>!button.hidden);
  const visible=matches.map(({button},index)=>{
    const rect=button.getBoundingClientRect();
    return rect.right>left+1 && rect.left<right-1 ? index+1 : 0;
  }).filter(Boolean);
  if(visible.length)$('galleryRange').textContent=visible[0]+'–'+visible.at(-1)+' of '+matches.length;
  $('prevTemplates').disabled=gallery.scrollLeft<=1;
  $('nextTemplates').disabled=gallery.scrollLeft+gallery.clientWidth>=gallery.scrollWidth-1;
}
$('filter').onchange=()=>{
  cards.forEach(({button},i)=>button.hidden=$('filter').value!=='All templates'&&groupNames[examples[i].values.technique]!==$('filter').value);
  gallery.scrollLeft=0;updateGalleryNavigation();
};
for(const [id,direction] of [['prevTemplates',-1],['nextTemplates',1]]){
  $(id).onclick=()=>gallery.scrollBy({left:direction*gallery.clientWidth*.85,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}
gallery.addEventListener('scroll',updateGalleryNavigation,{passive:true});
new ResizeObserver(updateGalleryNavigation).observe(gallery);
updateGalleryNavigation();

function dataUrl(file){
  return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});
}
async function savePortable(kind) {
  const project=kind==='project', ids=project?styleIds:lookIds;
  const name=(project?states.name:$('lookName').value.trim())||'Karaoke';
  const values=Object.fromEntries(ids.map(id=>[id,$(id).value]));
  const font=fontFiles.get(values.font);
  const data={format:'karaoke-'+kind,version:1,name,values,icon:values.marker==='custom'?iconData:'',font:font?await dataUrl(font):''};
  if(project)Object.assign(data,{cues:states.cues,time:states.time,media:linkedMedia,techniqueName:$('lookName').value});
  download(new Blob([JSON.stringify(data)],{type:'application/json'}),name+'.karaoke-'+kind+'.json');
  report(project&&linkedMedia?'Project saved. Reattach '+linkedMedia+' when reopening.':'Saved '+kind+' file.');
}
function validMotion(p){
  return (p.inMs==null||Number.isFinite(p.inMs)&&p.inMs>=0&&p.inMs<=5000)
    && (p.stayMs==null||Number.isFinite(p.stayMs)&&p.stayMs>=0&&p.stayMs<=30000);
}
function validCue(c){
  return c && validMotion(c) && Number.isFinite(c.start)&&Number.isFinite(c.end)&&c.start>=0&&c.end>c.start&&Array.isArray(c.parts)&&c.parts.length&&c.parts.every(p=>p&&validMotion(p)&&typeof p.text==='string'&&(p.from===null&&p.to===null||Number.isFinite(p.from)&&Number.isFinite(p.to)&&p.from>=0&&p.to>=p.from));
}
async function openPortable(file,kind){
  const d=JSON.parse(await file.text()), project=kind==='project';
  if(d?.format!=='karaoke-'+kind||d.version!==1||typeof d.name!=='string'||!d.values||project&&(!Array.isArray(d.cues)||!d.cues.every(validCue)))throw Error('Choose a valid Karaoke '+kind+' file.');
  if(d.icon && !/^data:image\/(png|svg\+xml);base64,/i.test(d.icon))throw Error('Invalid embedded marker.');
  if(d.font){
    if(typeof d.values.font!=='string'||!/^data:[^,]*;base64,/i.test(d.font))throw Error('Invalid embedded font.');
    const raw=Uint8Array.from(atob(d.font.split(',')[1]),c=>c.charCodeAt(0));
    const face=await new FontFace(d.values.font,raw).load();document.fonts.add(face);
    fontFiles.set(d.values.font,new Blob([raw],{type:'application/octet-stream'}));
    if(![...$('font').options].some(o=>o.value===d.values.font))$('font').add(new Option(d.values.font,d.values.font));
  }
  if(d.icon)await setIcon(d.icon);
  else if(d.values.marker==='custom'){iconImage=null;iconData='';tinted=null;}
  pause();
  for(const id of project?styleIds:lookIds){
    const el=$(id),v=d.values[id]??motionDefaults[id];if(typeof v!=='string')continue;
    if(id==='size' && !installSize(v)) continue;
    if(el.tagName==='SELECT'&&![...el.options].some(o=>o.value===v))continue;
    el.value=v;if(el.type==='number'&&!el.checkValidity())el.value=el.defaultValue;
  }
  if(project){
    syncFormat();
    audio.removeAttribute('src');audio.load();audio.hidden=true;videoFile=null;
    if(states.audioUrl)URL.revokeObjectURL(states.audioUrl);states.audioUrl=null;
    linkedMedia=typeof d.media==='string'?d.media:'';
    $('audioName').textContent=linkedMedia?'Reattach '+linkedMedia:'No media loaded';
    loadCues(d.cues.sort((a,b)=>a.start-b.start),d.name);
    seek(Number.isFinite(d.time)?d.time:0);
  }
  clearSelection();$('lookName').value=(project?d.techniqueName:d.name)||'';$('looks').value='';
  conditionalControls();paint();setButtons();
  report(project&&linkedMedia?'Project opened. Add the original media file: '+linkedMedia:'Opened '+kind+'.');
}
for(const [kind,suffix] of [['project','Project'],['template','Template']]){
  $('save'+suffix).onclick=()=>savePortable(kind).catch(e=>report(e.message,true));
  $('open'+suffix).onchange=async e=>{const file=e.target.files[0];e.target.value='';if(file)try{await openPortable(file,kind);}catch(error){report(error.message,true);}};
}
