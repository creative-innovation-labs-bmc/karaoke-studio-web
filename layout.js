// Keep the original syllable fragments inside each word. A timing tag that
// covers several words is subdivided only within its original interval.
export function wordsOf(cue) {
  const words = [];
  let current;
  for (const part of cue.parts) {
    const tokens = part.text.match(/\s+|\S+/gu) || [];
    const length = part.text.replace(/\s/gu,'').length;
    let offset = 0;
    for (const token of tokens) {
      if (!token.trim()) {
        if (current) current.after += token;
        current = null;
        continue;
      }
      if (!current) {
        current = {text:'',after:'',parts:[]};
        words.push(current);
      }
      const fragment = {...part,text:token};
      if (part.from !== null && length !== token.length) {
        const span = part.to-part.from;
        fragment.from = part.from+span*offset/length;
        fragment.to = part.from+span*(offset+token.length)/length;
      }
      offset += token.length;
      current.parts.push(fragment);
      current.text += token;
    }
  }
  return words;
}

function flatten(words, separator) {
  return words.flatMap((word,i) => word.parts.map((p,j) => ({
    ...p,text:p.text+(j===word.parts.length-1 && i<words.length-1 ? separator(word,i) : '')
  })));
}

export function editText(cue,text) {
  const old = wordsOf(cue);
  const tokens = [...text.trim().matchAll(/(\S+)(\s*)/gu)];
  if (!tokens.length) throw Error('Enter at least one word.');
  let prefix=0, suffix=0;
  while(prefix<Math.min(old.length,tokens.length) && old[prefix].text===tokens[prefix][1]) prefix++;
  while(suffix<Math.min(old.length,tokens.length)-prefix && old.at(-1-suffix).text===tokens.at(-1-suffix)[1]) suffix++;
  const firstTime = word => word?.parts.find(p=>p.from!==null)?.from;
  const lastTime = word => word?.parts.filter(p=>p.to!==null).at(-1)?.to;
  // An insertion between contiguous cues shares the preceding word's
  // interval. Its onset and the next original word's onset stay fixed.
  if(tokens.length>old.length && prefix+suffix===old.length) {
    if(prefix) prefix--;
    else if(suffix) suffix--;
  }
  const inserted = tokens.length-prefix-suffix;
  const removed = old.length-prefix-suffix;
  const start = removed ? firstTime(old[prefix]) ?? 0 : lastTime(old[prefix-1]) ?? 0;
  const end = removed ? lastTime(old[old.length-suffix-1]) ?? cue.end-cue.start : firstTime(old[prefix]) ?? cue.end-cue.start;
  if(inserted && inserted!==removed && end<=start) throw Error('There is no timing gap for additional words. Include a neighbouring word in the replacement or adjust its timing first.');
  const words=tokens.map(([,value,after],i)=>{
    const original = i<prefix || inserted===removed ? old[i] : i>=tokens.length-suffix ? old[i-inserted+removed] : null;
    if(original?.text===value) return {...original,after};
    if(original){
      // Retain syllable boundaries when correcting a spelling.
      let offset=0;
      const parts=original.parts.map(p=>{
        const begin=Math.round(value.length*offset/original.text.length);
        offset+=p.text.length;
        return {...p,text:value.slice(begin,Math.round(value.length*offset/original.text.length))};
      });
      return {parts,after};
    }
    const step=(end-start)/inserted;
    return {parts:[{text:value,from:start+(i-prefix)*step,to:start+(i-prefix+1)*step,sweep:true}],after};
  });
  return {...cue,estimated:cue.estimated || (inserted>0 && inserted!==removed),parts:flatten(words,w=>w.after)};
}

// Compare candidate boundaries globally so an early full screen cannot
// strand a short word on its own at the end.
function partition(words,count,limit,width) {
  if(count<=1) return [words];
  const sums=[0];
  for(const w of words) sums.push(sums.at(-1)+width(w.text)+width(' '));
  const target=sums.at(-1)/count;
  const memo=new Map();
  function best(i,left){
    if(!left) return {cost:i===words.length?0:Infinity};
    const key=i+','+left;
    if(memo.has(key)) return memo.get(key);
    let choice={cost:Infinity};
    const min=Math.max(1,words.length-i-(left-1)*limit);
    const max=Math.min(limit,words.length-i-left+1);
    for(let n=min;n<=max;n++){
      const next=i+n;
      const deviation=(sums[next]-sums[i]-target)/Math.max(1,target);
      const punct=words[next-1].text;
      const boundary=left===1?0:/[.!?…]["'”’)]*$/.test(punct)?-.45:/[,;:]["'”’)]*$/.test(punct)?-.12:0;
      const cost=deviation**2+boundary+(n===1 && limit>1?4:0)+best(next,left-1).cost;
      if(cost<choice.cost) choice={cost,next};
    }
    memo.set(key,choice);
    return choice;
  }
  const groups=[];
  for(let i=0,left=count;left;left--){
    const next=best(i,left).next;
    groups.push(words.slice(i,next));
    i=next;
  }
  return groups;
}

export function layoutCue(cue,limit,rows,width,splitIndex) {
  const words=wordsOf(cue);
  if(!words.length) return [cue];
  const pages=splitIndex===undefined ? partition(words,Math.ceil(words.length/limit),limit,width) : [words.slice(0,splitIndex),words.slice(splitIndex)];
  const starts=[0];
  for(let i=1;i<pages.length;i++){
    const next=pages[i].flatMap(w=>w.parts).find(p=>p.from!==null)?.from;
    const prev=pages[i-1].flatMap(w=>w.parts).filter(p=>p.to!==null).at(-1)?.to;
    const cut=next??prev;
    if(!(cut>starts.at(-1) && cut<cue.end-cue.start) || (prev!=null && prev>cut+1e-8)) throw Error('This cue has overlapping or missing timing at a split. Choose another word boundary.');
    starts.push(cut);
  }
  return pages.map((page,i)=>{
    const count=Math.min(rows,Math.max(1,Math.floor(page.length/2)));
    const lines=partition(page,count,page.length,width);
    const ends=new Set(lines.map(line=>line.at(-1)));
    const parts=flatten(page,(word)=>splitIndex!==undefined?word.after:ends.has(word)?'\n':' ').map(p=>p.from===null?p:{...p,from:Math.max(0,p.from-starts[i]),to:Math.max(0,p.to-starts[i])});
    return {...cue,start:cue.start+starts[i],end:i+1<pages.length?cue.start+starts[i+1]:cue.end,parts};
  });
}
