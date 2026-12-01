(() => {
  const strip=document.getElementById('partnersStrip'),list=document.getElementById('partnersLogos');
  if(!strip||!list)return;
  let sequence=0;
  // Measure the visible artwork so empty margins do not set the logo size.
  function sizeLogo(img) {
    try {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 320 / Math.max(img.naturalWidth, img.naturalHeight));
      const w = canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d', {willReadFrequently:true});
      ctx.drawImage(img, 0, 0, w, h);
      const pixels = ctx.getImageData(0, 0, w, h).data;
      const white = i => pixels[i] > 247 && pixels[i+1] > 247 && pixels[i+2] > 247 && pixels[i+3] > 245;
      const whiteBackground = [0, (w-1)*4, (h-1)*w*4, (w*h-1)*4].every(white);
      let left = w, top = h, right = -1, bottom = -1;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y*w+x)*4;
        if (pixels[i+3] < 32 || (whiteBackground && white(i))) continue;
        left = Math.min(left,x); right = Math.max(right,x);
        top = Math.min(top,y); bottom = Math.max(bottom,y);
      }
      if (right < left) return;
      const width = right-left+1, height = bottom-top+1;
      const aspect = width/height;
      const displayHeight = Math.min(50, Math.sqrt(3200/aspect), 108/aspect);
      const cropped = document.createElement('canvas');
      cropped.width = width; cropped.height = height;
      cropped.getContext('2d').drawImage(canvas,left,top,width,height,0,0,width,height);
      img.style.width = (displayHeight*aspect) + 'px';
      img.style.height = displayHeight + 'px';
      img.src = cropped.toDataURL('image/png');
    } catch { /* Keep the original logo if pixel access is unavailable. */ }
  }
  async function loadPartners(){
    const current=++sequence;
    try{
      const response=await fetch('/api/partners',{cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(!response.ok)return;
      const data=await response.json();
      if(current!==sequence||!Array.isArray(data.items))return;
      const fragment=document.createDocumentFragment();
      for(const item of data.items){
        if(typeof item.name!=='string'||!/^\/media\/site-media\/[0-9a-f-]+\.(jpg|png|webp|avif)$/i.test(item.image))continue;
        const li=document.createElement('li');li.className='partners-logo';
        let link;
        try{const url=new URL(item.url);if(url.protocol==='https:'&&!url.username&&!url.password)link=url.href;}catch{}
        const wrapper=document.createElement(link?'a':'span');
        if(link){wrapper.href=link;wrapper.target='_blank';wrapper.rel='noopener noreferrer';wrapper.setAttribute('aria-label',item.name+' — web firmy (nová karta)');}
        const img=document.createElement('img');img.alt=item.name;img.width=136;img.height=46;img.decoding='async';
        img.addEventListener('error',()=>{li.remove();strip.hidden=!list.children.length;});
        img.addEventListener('load',()=>sizeLogo(img),{once:true});
        img.src=item.image;
        wrapper.append(img);li.append(wrapper);fragment.append(li);
      }
      list.replaceChildren(fragment);strip.hidden=!list.children.length;
    }catch{/* Leave the page usable if logo storage is unavailable. */}
  }
  loadPartners();
  if('BroadcastChannel'in window){const channel=new BroadcastChannel('md-visuals-partners');channel.onmessage=loadPartners;}
  window.addEventListener('pageshow',event=>{if(event.persisted)loadPartners();});
})();
