(() => {
  const strip=document.getElementById('partnersStrip'),list=document.getElementById('partnersLogos');
  if(!strip||!list)return;
  let sequence=0;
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
        const img=document.createElement('img');img.src=item.image;img.alt=item.name;img.width=136;img.height=46;img.decoding='async';
        img.addEventListener('error',()=>{li.remove();strip.hidden=!list.children.length;});
        wrapper.append(img);li.append(wrapper);fragment.append(li);
      }
      list.replaceChildren(fragment);strip.hidden=!list.children.length;
    }catch{/* Leave the page usable if logo storage is unavailable. */}
  }
  loadPartners();
  if('BroadcastChannel'in window){const channel=new BroadcastChannel('md-visuals-partners');channel.onmessage=loadPartners;}
  window.addEventListener('pageshow',event=>{if(event.persisted)loadPartners();});
})();
