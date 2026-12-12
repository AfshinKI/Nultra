/* The transparent studio photographs are registered to the room by three CAD datums.
   Once free of the box, the photographed assembly fills the responsive model area. */
(() => {
  "use strict";
  const base = "assets/teardown/";
  const mix = (a,b,t) => a+(b-a)*t;
  const blend = (a,b,t) => a.map((v,i)=>mix(v,b[i],t));
  const ease = (p,a,b) => {
    const t = Math.max(0,Math.min(1,(p-a)/(b-a)));
    return t*t*(3-2*t);
  };

  function registration(from,to) {
    const [p,q,r]=from,[P,Q,R]=to;
    const x=q[0]-p[0], y=q[1]-p[1], u=r[0]-p[0], v=r[1]-p[1];
    const X=Q[0]-P[0], Y=Q[1]-P[1], U=R[0]-P[0], V=R[1]-P[1];
    const determinant=x*v-u*y;
    if(Math.abs(determinant)<.0001)return null;
    const a=(X*v-U*y)/determinant, b=(Y*v-V*y)/determinant;
    const c=(U*x-X*u)/determinant, d=(V*x-Y*u)/determinant;
    return [a,b,c,d,P[0]-a*p[0]-c*p[1],P[1]-b*p[0]-d*p[1]];
  }
  const project=(m,[x,y])=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];

  window.NultraTeardown = function(stage,redraw) {
    const canvas=document.createElement("canvas");
    canvas.setAttribute("aria-hidden","true");
    canvas.hidden=true;
    canvas.className="teardown-photographs";
    stage.querySelector("#room-canvas").after(canvas);
    const context=canvas.getContext("2d");
    if(!context)return null;
    let meta,studioStart,explosion,seated,order;
    let lastT=0, direction=1, hold=null, wanted=[], pendingMeta=false, metaRetry=0;
    let width=0,height=0,modelRect,drawn=null,drawnSpin=-1;
    const fasteners="fasteners.webp";
    const sheets=new Map(), pending=new Set(), retries=new Map();
    const upcoming=new Map();
    let warming=0,nextWarm=0;
    const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
    const conserve=()=>reduced.matches||navigator.connection?.saveData===true;
    window.addEventListener("online",()=>{retries.clear();metaRetry=0;redraw();});

    function resize(w,h,model){
      width=w;height=h;modelRect=model;
    }
    function loadManifest(){
      if(meta||pendingMeta||Date.now()<metaRetry)return;
      pendingMeta=true;
      fetch(base+"poses.json?v=4").then(r=>{
        if(!r.ok)throw new Error("Teardown poses unavailable");
        return r.json();
      }).then(data=>{
        const frames=data.frames;
        if(!frames?.length||!data.width||!data.height)throw new Error("Invalid teardown poses");
        const closest=t=>frames.reduce((a,b)=>Math.abs(a.t-t)<Math.abs(b.t-t)?a:b);
        studioStart=closest(.566);explosion=closest(.693);seated=closest(.36);
        // During unthreading the camera, carrier and AA are stationary. One
        // decoded base and a sheet of two small patches replace 80 full poses.
        let index=0;
        for(const f of frames)if(f.t>=.434&&f.t<=.468)f.spin=index++;
        order=[...new Set(frames.map(f=>f.spin===undefined?f.sheet:fasteners))];
        meta=data;
      }).catch(()=>{metaRetry=Date.now()+15000;}).finally(()=>{pendingMeta=false;redraw();});
    }
    function trim(){
      const limit=conserve()?2:width<=650?3:4;
      for(const key of sheets.keys()){
        if(sheets.size<=limit)break;
        if(!wanted.includes(key)&&key!==hold?.pose.sheet)sheets.delete(key);
      }
    }
    function imageFor(name,priority){
      const im=new Image();
      im.decoding="async";
      im.fetchPriority=priority;
      im.src=base+name+"?v=4";
      return im;
    }
    // The battery callout gives us several seconds before the rapid extraction.
    // Fetch the compressed images quietly. Only the small playback queue calls
    // decode(), and it can take over a request that is still in flight.
    function lookAhead(at){
      if(warming>=2||document.hidden||conserve())return;
      nextWarm=Math.max(nextWarm,at+1);
      while(nextWarm<order.length&&nextWarm<=at+32&&warming<2){
        const name=order[nextWarm++];
        if(wanted.includes(name)||pending.has(name)||sheets.has(name)||retries.has(name))continue;
        const im=imageFor(name,"low");
        upcoming.set(name,im);
        warming++;
        im.onload=im.onerror=()=>{
          warming--;
          if(!im.naturalWidth&&upcoming.get(name)===im)upcoming.delete(name);
        };
      }
    }
    function loadSheet(name){
      if(!name||sheets.has(name)||pending.has(name)||pending.size>=(conserve()?1:2)||Date.now()<(retries.get(name)||0))return;
      pending.add(name);
      const im=upcoming.get(name)||imageFor(name,"auto");
      upcoming.delete(name);
      const timeout=setTimeout(()=>im.removeAttribute("src"),10000);
      im.decode().then(()=>{
        sheets.set(name,im);retries.delete(name);
        trim();
      }).catch(()=>{retries.set(name,Date.now()+10000);}).finally(()=>{
        clearTimeout(timeout);
        pending.delete(name);
        redraw();
      });
    }
    function frame(t){
      if(!meta)loadManifest();
      if(!meta)return null;
      const frames=meta.frames, first=frames[0], last=frames[frames.length-1];
      const advancing=t>lastT;
      if(t!==lastT)direction=t<lastT?-1:1;
      lastT=t;
      if(nextWarm&&(direction<0||t<.345||t>last.t)){
        upcoming.clear();nextWarm=0;
      }
      if(t<first.t-.1||t>last.t+.025){
        hold=null;wanted=[];
        const edge=t<first.t?first.sheet:last.sheet;
        for(const key of sheets.keys())if(key!==edge)sheets.delete(key);
        return null;
      }
      // Locate the nearest physical pose, including during reverse playback.
      let lo=0,hi=frames.length-1;
      while(lo<hi){
        const mid=(lo+hi)>>1;
        if(frames[mid].t<t)lo=mid+1;
        else hi=mid;
      }
      const index=lo&&t-frames[lo-1].t<=frames[lo].t-t?lo-1:lo;
      const current=frames[index];
      const spin=current.spin!==undefined;
      const fallback=spin&&Date.now()<(retries.get(fasteners)||0);
      const pose=spin&&!fallback?seated:current;
      const family=spin?fasteners:current.sheet;
      const at=order.indexOf(family);
      const queue=[pose.sheet];
      if(spin&&!fallback)queue.push(fasteners);
      if(!conserve()){
        // Prefer consecutive sheets, even when a sheet has fewer than four
        // tiles. Keep the direction across callbacks that finish a decode.
        const limit=width<=650?3:4;
        for(let i=at+direction;order[i]&&queue.length<limit;i+=direction){
          if(!queue.includes(order[i]))queue.push(order[i]);
        }
      }
      wanted=queue;
      trim();
      wanted.forEach(loadSheet);
      if(advancing&&t>=.345&&t<last.t)lookAhead(at);
      if(t<first.t){hold=null;return null;}
      if(!sheets.has(pose.sheet)){
        // Keep a nearby photograph registered to its wall. A long jump must
        // use the live model at the new position instead of freezing mid-peel.
        if(hold&&sheets.has(hold.pose.sheet)&&Math.abs(hold.t-t)<.012&&!retries.has(pose.sheet))return hold;
        hold=null;return null;
      }
      const screw=spin&&!fallback&&sheets.has(fasteners)?current.spin:-1;
      hold={t,pose,screw,alpha:ease(t,first.t,first.t+.012)};
      return hold;
    }

    // One canvas in the camera's own coordinates. Position and lighting changes
    // are composited without clearing or resampling a viewport-sized canvas.
    function paint(t,shot,mountPoints,roomLight=1) {
      if(!shot||!shot.alpha||!mountPoints||!width||!height){
        if(!canvas.hidden)canvas.hidden=true;
        return null;
      }
      if(canvas.hidden)canvas.hidden=false;
      const w=width,h=height,mobile=w<=650;
      const {pose,screw,alpha}=shot;
      const W=meta.width,H=meta.height;
      const uv=([x,y])=>[x*W,y*H];
      const viewport=([x,y])=>[x*w,y*h];
      const maxW=w*(mobile?.88:.55), maxH=h*(mobile?.57:.78);
      const reference=pose.t<.566?studioStart:pose.t>.693?explosion:pose;
      const [left,top,right,bottom]=reference.bounds;
      const k=Math.min(maxW/((right-left)*W),maxH/((bottom-top)*H));
      const studio=[k,0,0,k,w*(mobile?.5:.705)-(right+left)*W*k/2,
        h*(mobile?.64:.52)-(bottom+top)*H*k/2];
      const bench=ease(t,.528,.569), finish=ease(t,.693,.751);
      let m=studio;
      if(bench<1){
        const mounted=registration([pose.mount,pose.top,pose.right].map(uv),mountPoints.map(viewport));
        if(mounted)m=blend(mounted,studio,bench);
      }
      if(finish&&pose.mcu&&pose.debug&&modelRect?.width){
        const a=uv(pose.mcu),b=uv(pose.debug);
        const final=([x,y])=>[modelRect.left+modelRect.width*x,modelRect.top+modelRect.height*y];
        const A=final([.50094,.30918]),B=final([.42355,.73798]);
        const dx=b[0]-a[0],dy=b[1]-a[1],dist=dx*dx+dy*dy;
        if(dist>1){
          const vx=B[0]-A[0],vy=B[1]-A[1],cos=(vx*dx+vy*dy)/dist,sin=(vy*dx-vx*dy)/dist;
          m=blend(m,[cos,sin,-sin,cos,A[0]-cos*a[0]+sin*a[1],A[1]-sin*a[0]-cos*a[1]],finish);
        }
      }
      const roomTone=1-ease(t,.262,.349);
      canvas.style.filter=roomTone?
        `sepia(${roomTone*mix(.18,.48,roomLight)}) hue-rotate(${-14*roomTone}deg) brightness(${1+roomTone*mix(-.014,.045,roomLight)})`:"";
      canvas.style.opacity=String(alpha);
      canvas.style.transform="matrix("+m.join(",")+")";
      if(pose!==drawn || screw!==drawnSpin){
        if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H;}
        if(pose!==drawn||screw<0){
          const [x,y,tw,th]=pose.crop||[0,0,W,H];
          context.clearRect(0,0,W,H);
          context.drawImage(sheets.get(pose.sheet),pose.tile%meta.columns*tw,Math.floor(pose.tile/meta.columns)*th,
            tw,th,x,y,tw,th);
          // During the push-in, let the departing shell and carrier fade
          // before the studio film edge crosses them. The PCB stays opaque.
          if(pose.t>.698&&pose.t<.744){
            const width=.25*ease(pose.t,.698,.716);
            const edges=context.createLinearGradient(0,0,W,0);
            edges.addColorStop(0,"transparent");edges.addColorStop(width,"black");
            edges.addColorStop(1-width,"black");edges.addColorStop(1,"transparent");
            context.save();
            context.globalCompositeOperation="destination-in";
            context.fillStyle=edges;context.fillRect(0,0,W,H);
            context.restore();
          }
          const field=ease(pose.t,.26,.28)*(1-ease(pose.t,.322,.345));
          if(field&&pose.magnets){
            context.save();
            context.globalAlpha=field*.92;
            context.strokeStyle="#f9d29c";context.lineWidth=1.65;context.lineCap="round";context.setLineDash([2.5,5.4]);
            for(const magnet of pose.magnets){
              context.beginPath();context.moveTo(...uv(magnet.from));context.lineTo(...uv(magnet.to));context.stroke();
            }
            context.restore();
          }
        }
        if(screw>=0){
          const sx=screw%10*64,sy=Math.floor(screw/10)*128;
          const im=sheets.get(fasteners);
          context.drawImage(im,sx,sy,64,64,432,128,64,64);
          context.drawImage(im,sx,sy+64,64,64,432,544,64,64);
        }
        drawn=pose;drawnSpin=screw;
      }
      if(!pose.battery)return null;
      const [x,y]=project(m,uv(pose.battery));return [x/w,y/h];
    }
    loadManifest();
    return {frame,paint,registration,resize};
  };
})();
