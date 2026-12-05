export const cueText = cue => cue.parts.map(part => part.text).join('').trim();
const sorted = cues => cues.sort((a,b) => a.start - b.start || a.end - b.end);

function parseTime(value) {
  const parts = value.trim().replace(',','.').split(':');
  if (parts.length < 2 || parts.length > 3 || parts.some(part => !/^\d+(?:\.\d+)?$/.test(part))) return NaN;
  return parts.reduce((time, part) => time*60 + Number(part), 0);
}

export function estimatedCue(start, end, text) {
  const tokens = text.trim().match(/\S+\s*/g) || [];
  const weight = tokens.reduce((total, token) => total + token.trim().length, 0);
  let position = 0;
  const parts = tokens.map(text => {
    const from = position / weight * (end-start);
    position += text.trim().length;
    return {text, from, to:position / weight * (end-start), sweep:true};
  });
  return {start, end, parts, estimated:true};
}

function assParts(raw, duration) {
  const parts = [];
  let pointer = 0;
  let timing = null;
  for (const value of raw.split(/(\{[^}]*\})/g)) {
    if (!value) continue;
    if (value.startsWith('{') && value.endsWith('}')) {
      for (const match of value.matchAll(/\\(kf|ko|kt|k|K)(\d+)/g)) {
        const [, tag, centiseconds] = match;
        if (tag === 'kt') { pointer = Number(centiseconds)/100; timing = null; }
        else timing = {duration:Number(centiseconds)/100,sweep:tag === 'kf' || tag === 'K'};
      }
      continue;
    }
    const text = value.replace(/\\[nN]/g, '\n').replace(/\\h/g, ' ');
    if (timing) {
      const to = Math.min(duration,pointer + timing.duration);
      parts.push({text,from:Math.min(pointer,duration),to,sweep:timing.sweep});
      pointer += timing.duration;
      timing = null;
    } else if (parts.length && !text.trim()) {
      parts.at(-1).text += text;
    } else {
      parts.push({text,from:null,to:null,sweep:false});
    }
  }
  return parts;
}

export function importLyrics(contents, name) {
  const source = contents.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  const valid = (start,end) => Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start;
  const cues = [];
  let skipped = 0;
  if (/\.(ass|ssa)$/i.test(name)) {
    let events = false;
    let columns = [];
    for (const line of source.split('\n')) {
      if (/^\s*\[/.test(line)) events = /^\s*\[Events\]/i.test(line);
      if (!events) continue;
      if (/^\s*Format:/i.test(line)) columns = line.slice(line.indexOf(':')+1).trim().toLowerCase().split(/\s*,\s*/);
      if (!/^\s*Dialogue:/i.test(line)) continue;
      const fields = line.slice(line.indexOf(':')+1).split(',');
      const start = parseTime(fields[columns.indexOf('start')] || '');
      const end = parseTime(fields[columns.indexOf('end')] || '');
      const raw = fields.slice(columns.indexOf('text')).join(',').trimStart();
      if (columns.indexOf('text') < 0 || !valid(start,end) || !raw) { skipped++; continue; }
      const parts = assParts(raw,end-start);
      const cue = {start,end,parts,estimated:false};
      const plain = cueText(cue);
      if (!plain || /\\p[1-9]/.test(raw)) { skipped++; continue; }
      cues.push(parts.some(part => part.from !== null) ? cue : estimatedCue(start,end,plain));
    }
  } else if (/\.srt$/i.test(name)) {
    for (const block of source.trim().split(/\n[ \t]*\n+/)) {
      const lines = block.split('\n');
      const index = lines.findIndex(line => line.includes('-->'));
      if (index < 0) { if (block.trim()) skipped++; continue; }
      const [rawStart, rawEnd] = lines[index].split('-->');
      const start = parseTime(rawStart);
      const end = parseTime(rawEnd.trim().split(/\s/)[0]);
      const text = lines.slice(index+1).join('\n').replace(/<\/?(?:i|b|u|s|font)(?:\s[^>]*)?>/gi,'').trim();
      if (!valid(start,end) || !text) { skipped++; continue; }
      cues.push(estimatedCue(start,end,text));
    }
  } else {
    throw new Error('Choose an ASS, SSA or SRT file.');
  }
  if (!cues.length) throw new Error('This file has no readable lyric cues.');
  return {cues:sorted(cues),skipped};
}

export function stamp(seconds, digits=3, separator='.') {
  const ratio = 10**digits;
  const rounded = Math.max(0,Math.round(seconds*ratio));
  const sub = String(rounded%ratio).padStart(digits,'0');
  const whole = Math.floor(rounded/ratio);
  const parts = [Math.floor(whole/3600), Math.floor(whole/60)%60, whole%60];
  return parts.map(n => String(n).padStart(2,'0')).join(':') + separator + sub;
}

export function exportSrt(cues) {
  return cues.map((cue,i) => (i+1) + '\r\n' + stamp(cue.start,3,',') + ' --> ' + stamp(cue.end,3,',') + '\r\n' + cueText(cue).replace(/\n/g,'\r\n')).join('\r\n\r\n') + '\r\n';
}

const hexBgr = rgb => '&H00' + rgb.slice(5,7) + rgb.slice(3,5) + rgb.slice(1,3);
const escapedAss = text => text.replace(/[{}]/g,'').replace(/\n/g,'\\N');
export function exportAss(cues, style) {
  const faceSize = Math.round(Math.min(style.width,style.height)*style.fontSize/100);
  const margin = Math.round(style.height*(100-style.position)/100 - faceSize*.18);
  const header = ['[Script Info]','ScriptType: v4.00+','WrapStyle: 0','ScaledBorderAndShadow: yes','PlayResX: '+style.width,'PlayResY: '+style.height,'',
    '[V4+ Styles]','Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ['Style: Lyrics',style.font,faceSize,hexBgr(style.highlight),hexBgr(style.textColour),'&H00131519','&H00000000',style.weight==='400'?0:-1,style.slant==='italic'?-1:0,0,0,100,100,0,0,1,(faceSize*style.stroke/2).toFixed(1),0,2,24,24,margin,1].join(','),'','[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'];
  const events = cues.map(cue => {
    let clock = 0;
    const text = cue.parts.map(part => {
      if (part.from === null) return escapedAss(part.text);
      const from = Math.round(part.from*100), end = Math.round(part.to*100);
      const gap = from === clock ? '' : '{\\kt' + from + '}';
      clock = end;
      return gap + '{\\' + (part.sweep ? 'kf' : 'k') + Math.max(0,end-from) + '}' + escapedAss(part.text);
    }).join('');
    return ['Dialogue: 0',stamp(cue.start,2),stamp(cue.end,2),'Lyrics','',0,0,0,'',text].join(',');
  });
  return [...header,...events,''].join('\r\n');
}

const table = Array.from({length:256},(_,i) => {
  let crc = i;
  for(let bit=0;bit<8;bit++) crc = (crc>>>1) ^ ((crc&1) ? 0xedb88320 : 0);
  return crc;
});

export class ZipWriter {
  constructor() {
    this.items = [];
    this.directory = [];
    this.size = 0;
  }
  async add(name, blob) {
    const bytes = new TextEncoder().encode(name);
    const data = new Uint8Array(await blob.arrayBuffer());
    let crc = 0xffffffff;
    for (const byte of data) crc = (crc>>>8) ^ table[(crc^byte)&255];
    crc = (crc^0xffffffff)>>>0;
    const record = (length, signature, flags, crcPos, sizePos, namePos) => {
      const view = new DataView(new ArrayBuffer(length));
      view.setUint32(0,signature,true);
      view.setUint16(flags,20,true);
      view.setUint16(crcPos-2,33,true);
      view.setUint32(crcPos,crc,true);
      view.setUint32(sizePos,data.length,true);
      view.setUint32(sizePos+4,data.length,true);
      view.setUint16(namePos,bytes.length,true);
      return view;
    };
    const local = record(30,0x04034b50,4,14,18,26);
    const central = record(46,0x02014b50,6,16,20,28);
    central.setUint16(4,20,true);
    central.setUint32(42,this.size,true);
    this.items.push(local.buffer,bytes,blob);
    this.directory.push(central.buffer,bytes);
    this.size += local.byteLength + bytes.length + data.length;
  }
  finish() {
    const length = this.directory.reduce((total,entry) => total+entry.byteLength,0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0,0x06054b50,true);
    end.setUint16(8,this.directory.length/2,true);
    end.setUint16(10,this.directory.length/2,true);
    end.setUint32(12,length,true);
    end.setUint32(16,this.size,true);
    return new Blob([...this.items,...this.directory,end.buffer],{type:'application/zip'});
  }
}
