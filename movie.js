// Big-endian QuickTime atoms. Each frame gets its own media-data atom so
// the movie can be written sequentially without buffering or seeking.
const bytes = (...values) => Uint8Array.from(values);
const u16 = n => bytes(n >>> 8,n);
const u32 = n => bytes(n / 16777216,n >>> 16,n >>> 8,n);
const ascii = s => new TextEncoder().encode(s);
function join(...parts) {
  const data = new Uint8Array(parts.reduce((n,p) => n+p.length,0));
  let offset=0;
  for (const part of parts) { data.set(part,offset); offset+=part.length; }
  return data;
}
const zeros = n => new Uint8Array(n);
const atom = (name,...parts) => join(u32(8+parts.reduce((n,p)=>n+p.length,0)),ascii(name),...parts);
const full = (name,...parts) => atom(name,zeros(4),...parts);
const matrix = join(u32(65536),zeros(12),u32(65536),zeros(12),u32(0x40000000));
function description(w,h) {
  const compressor = join(bytes(9),ascii('Animation'),zeros(22));
  const entry = atom('rle ',zeros(6),u16(1),zeros(16),u16(w),u16(h),u32(72*65536),u32(72*65536),zeros(4),u16(1),compressor,u16(32),u16(65535));
  return full('stsd',u32(1),entry);
}
function table(values,wide=false) {
  const data = new Uint8Array(values.length*(wide?8:4));
  const view = new DataView(data.buffer);
  values.forEach((v,i)=> wide ? view.setBigUint64(i*8,BigInt(v)) : view.setUint32(i*4,v));
  return data;
}
export class Movie {
  constructor(w,h,fps,sink) { Object.assign(this,{w,h,fps,sink,pos:0,sizes:[],offsets:[],keys:[]}); }
  async begin() {
    const header=atom('ftyp',ascii('qt  '),u32(0),ascii('qt  '));
    await this.sink(header); this.pos=header.length;
  }
  async frame(data,key=false) {
    if (key || !this.sizes.length) this.keys.push(this.sizes.length+1);
    this.offsets.push(this.pos+8); this.sizes.push(data.length);
    const chunk=atom('mdat',data);
    await this.sink(chunk); this.pos+=chunk.length;
  }
  async finish() {
    const {w,h,fps,sizes,offsets}=this;
    const n=sizes.length;
    const mvhd=full('mvhd',zeros(8),u32(fps),u32(n),u32(65536),u16(256),zeros(10),matrix,zeros(24),u32(2));
    const tkhd=atom('tkhd',u32(7),zeros(8),u32(1),zeros(4),u32(n),zeros(16),matrix,u32(w*65536),u32(h*65536));
    const mdhd=full('mdhd',zeros(8),u32(fps),u32(n),zeros(4));
    const hdlr=full('hdlr',zeros(4),ascii('vide'),zeros(12),ascii('Video'),bytes(0));
    const stbl=atom('stbl',description(w,h),full('stts',u32(1),u32(n),u32(1)),full('stss',u32(this.keys.length),table(this.keys)),full('stsc',u32(1),u32(1),u32(1),u32(1)),full('stsz',u32(0),u32(n),table(sizes)),full('co64',u32(n),table(offsets,true)));
    const dinf=atom('dinf',full('dref',u32(1),atom('url ',u32(1))));
    const minf=atom('minf',atom('vmhd',u32(1),zeros(8)),dinf,stbl);
    await this.sink(atom('moov',mvhd,atom('trak',tkhd,atom('mdia',mdhd,hdlr,minf))));
  }
}

// QuickTime Animation 32-bit samples use A,R,G,B byte order.
export function encodeFrame(width,height,band,previous,key) {
  const top=key?0:Math.min(band.top,previous.top);
  const bottom=key?height:Math.max(band.bottom,previous.bottom);
  const out=[0,0,0,0,...(key?[0,0]:[0,8,...u16(top),0,0,...u16(Math.max(1,bottom-top)),0,0])];
  const pixel=(b,x,y)=> y>=b.top && y<b.bottom ? b.pixels[(y-b.top)*width+x] : 0;
  const put=p=>out.push(p>>>24,p&255,(p>>>8)&255,(p>>>16)&255);
  for(let y=top;y<Math.max(top+1,bottom);y++) {
    const at=x=>pixel(band,x,y);
    const same=x=>!key && at(x)===pixel(previous,x,y);
    let end=width;
    while(end && same(end-1)) end--;
    let x=0;
    while(x<end && same(x)) x++;
    let skip=Math.min(254,x);
    out.push(skip+1);
    for(let left=x-skip;left>0;left-=254) out.push(0,Math.min(254,left)+1);
    while(x<end) {
      if(same(x)) {
        let k=1; while(k<254 && x+k<end && same(x+k)) k++;
        out.push(0,k+1); x+=k; continue;
      }
      let run=1;
      while(run<127 && x+run<end && at(x+run)===at(x)) run++;
      if(run>=2) { out.push(256-run); put(at(x)); x+=run; continue; }
      const start=x++;
      while(x<end && x-start<127 && !same(x) && (x+1===end || at(x)!==at(x+1))) x++;
      out.push(x-start);
      for(let i=start;i<x;i++) put(at(i));
    }
    out.push(255);
  }
  const result=Uint8Array.from(out);
  new DataView(result.buffer).setUint32(0,result.length);
  return result;
}
