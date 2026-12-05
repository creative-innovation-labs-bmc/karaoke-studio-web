import {Input,BlobSource,MP4,Output,Mp4OutputFormat,BufferTarget,StreamTarget,Conversion,canEncodeVideo} from './vendor/mediabunny.min.mjs';

export async function burnVideo(file,style,overlay,{stream,onReady,onProgress}) {
  const input=new Input({formats:[MP4],source:new BlobSource(file)});
  try {
    if(!await input.getPrimaryVideoTrack())throw new Error('The MP4 contains no video track.');
    let codec;
    for(const candidate of ['avc','vp9']){
      if(await canEncodeVideo(candidate,{width:style.width,height:style.height})){codec=candidate;break;}
    }
    if(!codec)throw new Error('This browser has no compatible MP4 encoder. Try current desktop Chrome or Edge.');
    const canvas=document.createElement('canvas');canvas.width=style.width;canvas.height=style.height;
    const ctx=canvas.getContext('2d',{alpha:false});
    const target=stream?new StreamTarget(new WritableStream({write:chunk=>stream.write(chunk)}),{chunked:true}):new BufferTarget();
    const output=new Output({format:new Mp4OutputFormat(),target});
    const convert=await Conversion.init({input,output,showWarnings:false,video:{
      width:style.width,height:style.height,fit:'contain',frameRate:style.fps,codec,
      allowTransformationMetadata:false,forceTranscode:true,process:sample=>{
        ctx.fillStyle='#000';ctx.fillRect(0,0,canvas.width,canvas.height);
        sample.draw(ctx,0,0,canvas.width,canvas.height);
        ctx.drawImage(overlay(sample.timestamp),0,0);return canvas;
      }
    }});
    if(!convert.isValid || convert.discardedTracks.some(item=>['audio','video'].includes(item.track.type)))
      throw new Error('The browser cannot export all video and audio tracks from this MP4.');
    convert.onProgress=onProgress;onReady(convert);
    await convert.execute();
    return {codec,blob:stream?null:new Blob([target.buffer],{type:'video/mp4'})};
  }finally{input.dispose();}
}
