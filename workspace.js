const $=id=>document.getElementById(id);
const tabs=Array.from($('workTabs').children);
const phone=matchMedia('(max-width:800px)');
function panelTop(){
  return phone.matches?$('player').getBoundingClientRect().height:12;
}
function reveal(tab,align=true){
  for(const item of tabs){
    const active=tab===item;
    item.setAttribute('aria-selected',String(active));
    item.tabIndex=active?0:-1;
    $(item.getAttribute('aria-controls')).hidden=!active;
  }
  if(align)window.scrollBy(0,$('inspector').getBoundingClientRect().top-panelTop());
}
tabs.forEach((tab,i)=>{
  tab.onclick=()=>reveal(tab);
  tab.onkeydown=e=>{
    const keys={ArrowLeft:(i+2)%3,ArrowRight:(i+1)%3,Home:0,End:2};
    if(!(e.key in keys))return;
    e.preventDefault();
    const next=tabs[keys[e.key]];
    next.focus({preventScroll:true});reveal(next);
  };
});
$('quickCustom').addEventListener('click',()=>reveal($('stylesTab'),false),true);
$('stylesPane').querySelectorAll(':scope > details').forEach(group=>{
  group.addEventListener('toggle',()=>{
    if(!group.open||!group.offsetWidth)return;
    const y=group.getBoundingClientRect().top;
    const safe=panelTop()+$('workTabs').offsetHeight+8;
    if(y<safe || y>innerHeight-260)window.scrollBy(0,y-safe);
  });
});
$('inspector').addEventListener('focusin',event=>{
  if(phone.matches||!event.target.closest('[role=tabpanel]'))return;
  const bottom=$('player').getBoundingClientRect().bottom;
  if(bottom>innerHeight)window.scrollBy(0,Math.min(bottom-innerHeight+12,Math.max(0,$('workspace').getBoundingClientRect().top-12)));
});
function measure(){
  const player=$('player');
  if(player.classList.contains('big'))return;
  const workspace=$('workspace');
  workspace.style.setProperty('--playerH',player.offsetHeight+'px');
  const panel=$('monitor').firstElementChild;
  const used=panel.scrollHeight-$('trackScroll').offsetHeight+28;
  workspace.style.setProperty('--occupied',used+'px');
}
let resizeFrame;
const observer=new ResizeObserver(()=>{
  cancelAnimationFrame(resizeFrame);
  resizeFrame=requestAnimationFrame(measure);
});
for(const node of [$('player'),$('monitor').firstElementChild,$('trackScroll'),$('trackHelp'),$('quickFormat'),$('monitor').querySelector('details')])observer.observe(node);
measure();

const hints={
 saveProject:'Save lyrics, timings and styling. Reattach the original media when you reopen the project.',
 openProject:'Open a saved project file and restore its lyric edits and settings.',
 demo:'Replace the current lyrics with a short example. Save your project first to keep edits.',
 lyrics:'Load timed lyrics from an ASS, SSA or SRT file.',
 audioFile:'Add music for timing or an MP4 for a video preview and captioned export.',
 prevTemplates:'Scroll back through the style gallery.',nextTemplates:'Browse more animated styles.',
 stylesTab:'Change the frame size, colours, type and animation.',
 lyricsTab:'Edit words, adjust timing, split lines or merge neighbouring cues.',
 exportTab:'Export a captioned video, transparent overlay or subtitle file.',
 formatLabel:'Quickly change the aspect ratio, resolution or frame rate.',
 quickCustom:'Enter an exact frame width and height.',
 editBox:'Drag the lyrics on the preview. Drag the right edge to change wrapping.',
 play:'Play or pause the song. In full screen, press Space.',
 scrub:'Drag to move through the full song.',
 expand:'Toggle full screen with F. Press Esc to return.',
 prevLine:'Jump to the previous lyric screen.',nextLine:'Jump to the next lyric screen.',
 replayLine:'Play just this lyric screen, then stop.',
 lessZoom:'Show more of the lyric timeline.',moreZoom:'Spread out the timeline for finer adjustments.',
 palette:'Apply a set of colours to the text, highlight, backing and effects.',
 highlight:'Colour of the word being sung.',markerColour:'Colour of the bouncing marker.',
 fontFile:'Use a font from your device for this project.',fontSize:'Text size is relative to the shorter side of the frame.',
 placeBox:'Drag the lyrics into position. Resize the box to wrap long lines.',
 boxWidth:'Narrow the box to wrap lyrics onto more lines.',
 technique:'Choose how each word animates as it is sung.',exitScope:'Animate words out individually or clear the entire screen together.',
 holdMs:'Delay the exit across the song. Drag a green timeline handle to adjust just one word.',
 marker:'Add a bouncing marker to any word animation.',iconFile:'Use your own PNG or SVG as the bouncing marker.',
 saveLook:'Keep this style in this browser.',saveTemplate:'Download styling for another song, without lyrics or media.',
 openTemplate:'Apply a saved look to the current lyrics.',
 undoLyrics:'Undo the last lyric or timing change (Ctrl+Z or ⌘Z).',redoLyrics:'Restore the last undone edit (Ctrl+Shift+Z or ⌘Shift+Z).',
 arrange:'Rebalance lyrics across screens with the selected word and line limits.',
 splitCue:'Place the cursor before a word, then split the screen at that word.',
 mergePrev:'Join the selected lyric to the one above and keep word timings.',
 mergeNext:'Join the selected lyric to the one below and keep word timings.',
 tryTiming:'Save your edit and replay the selected section.',
 resetTiming:'Clear timing overrides for this selection. Apply the edit to save.',
 exportMp4:'Add an MP4 to export video with the lyrics permanently visible on the footage.',
 exportMov:'Export a transparent Animation MOV for compositing in your video editor.',
 exportPng:'Save a ZIP of transparent frames. Long songs produce large files.',
 exportSrt:'Download plain timed subtitles without animation.',
 exportAss:'Download karaoke subtitles with word timing for compatible software.'
};
for(const [id,hint] of Object.entries(hints)){
  const el=$(id);if(!el)continue;
  const anchor=el.closest('.upload')||el;
  anchor.dataset.help=hint;anchor.removeAttribute('title');
}
const tip=document.createElement('div');
tip.id='hintBox';tip.role='tooltip';tip.hidden=true;document.body.append(tip);
let anchor,timer,described;
function closeHint(){
  clearTimeout(timer);tip.hidden=true;
  if(described)described.removeAttribute('aria-describedby');
  anchor=described=null;
}
function showHint(event){
  const node=event.target.closest('[data-help],.grip,.tl-name,.cue,.template-card');
  if(!node||node===anchor||event.buttons)return;
  closeHint();anchor=node;
  if(node.title){
    if(!node.hasAttribute('aria-label'))node.setAttribute('aria-label',node.title);
    node.removeAttribute('title');
  }
  timer=setTimeout(()=>{
    if(!node.isConnected||!node.offsetWidth)return;
    const host=document.fullscreenElement||document.body;
    if(!host.contains(node))return;
    host.append(tip);
    tip.textContent=node.dataset.help||(node.matches('.grip')?
      'Drag to change the '+(node.matches('.in')?'entrance':'hold')+'. Use ← or → for one frame.':
      node.matches('.template-card')?'Apply this style to the current song.':
      node.matches('.cue')?'Select this lyric to edit the text and timing.':'Select this part of the lyric and jump to its start.');
    const box=node.getBoundingClientRect();
    tip.hidden=false;
    tip.style.left=Math.max(6,Math.min(innerWidth-tip.offsetWidth-6,box.left+(box.width-tip.offsetWidth)/2))+'px';
    tip.style.top=(box.top>tip.offsetHeight+12?box.top-tip.offsetHeight-8:Math.min(innerHeight-tip.offsetHeight-6,box.bottom+8))+'px';
    if(!node.hasAttribute('aria-describedby')){described=node;node.setAttribute('aria-describedby',tip.id)}
  },event.type==='focusin'?180:420);
}
document.addEventListener('pointerover',e=>{if(e.pointerType==='mouse')showHint(e)});
document.addEventListener('pointerout',e=>{if(anchor&&!anchor.contains(e.relatedTarget))closeHint()});
document.addEventListener('focusin',e=>{if(e.target.matches(':focus-visible'))showHint(e)});
for(const name of ['pointerdown','focusout','scroll','fullscreenchange','keydown'])document.addEventListener(name,closeHint,true);
window.addEventListener('blur',closeHint);
