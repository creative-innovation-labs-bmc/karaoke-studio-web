import {wordsOf} from './layout.js?v=lyric-speed';
export const riseDuration = p => Math.min(.18,Math.max(.02,(p.to-p.from)*.5));
const cache=new WeakMap();
export function plan(cue,style,limit){
  const key=[style.technique,style.exitMode,style.exitScope,style.exitMs,style.holdMs,limit].join('/');
  const saved=cache.get(cue);
  if(saved?.key===key)return saved.value;
  const value=build(cue,style,limit);
  cache.set(cue,{key,value});
  return value;
}
function build(cue,style,limit){
  const custom=p=>p.inMs!=null || p.stayMs!=null;
  if(!custom(cue)&&!cue.parts.some(custom))return null;
  const hold=Math.min(5000,Math.max(0,+style.holdMs||0));
  const tail=hold/1000;
  const fade=style.exitMode==='cut'?0:Math.max(20,Math.min(2000,+style.exitMs))/1000;
  const length=cue.end-cue.start;
  const words=wordsOf(cue);
  let latest=0, independentEnd=0, shared=false;
  for(const w of words){
    const timed=w.parts.filter(p=>p.from!==null);
    const from=timed[0]?.from??0,to=timed.at(-1)?.to??length;
    const first=w.parts[0],ms=first.inMs??cue.inMs;
    const stay=first.stayMs??cue.stayMs;
    const local=custom(first)||custom(cue);
    const duration=ms!=null?ms/1000:style.technique==='rise'?riseDuration({from,to}):0;
    const ready=from+duration;
    const individual=first.stayMs!=null||style.exitScope==='word';
    const motion={from,duration,enter:local,individual};
    if(individual){
      motion.end=Math.min(limit,stay!=null?ready+stay/1000+fade:Math.max(to+tail,ready));
      motion.fade=Math.min(fade,Math.max(0,motion.end-ready-(stay??0)/1000),stay==null?(to-from)/2:Infinity);
      independentEnd=Math.max(independentEnd,motion.end);
    }else{
      shared=true;
      latest=Math.max(latest,ready);
    }
    w.motion=motion;
  }
  const end=Math.min(limit,cue.stayMs==null?Math.max(length+tail,latest):latest+cue.stayMs/1000+fade);
  const span=Math.min(fade,Math.max(0,end-latest-(cue.stayMs??0)/1000),cue.stayMs==null?length/2:Infinity);
  const parts=words.flatMap(w=>{
    if(!w.motion.individual)Object.assign(w.motion,{end,fade:span});
    return w.parts.map((p,i)=>({...p,motion:w.motion,text:p.text+(i===w.parts.length-1?w.after:'')}));
  });
  return {parts,end:Math.max(shared?end:0,independentEnd),sharedEnd:end,span,group:shared&&!words.some(w=>w.motion.individual)};
}
