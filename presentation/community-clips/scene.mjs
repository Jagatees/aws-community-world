import * as THREE from './three.module.min.js';

const canvas = document.querySelector('canvas');
const ctx = canvas.getContext('2d', { alpha:false });
const orange = '#ffac38', white = '#f3f9ff', pale = '#aec7df';
const rad = Math.PI/180, tau = Math.PI*2;
const clamp = x => Math.max(0,Math.min(1,x));
const ease = x => {x = clamp(x);return x*x*(3-2*x);};
const rise = x => 1-Math.pow(1-clamp(x),3);
const mix = (a,b,f) => a + (b-a)*f;
const angle = (a,b,f) => a+(((b-a+540)%360)-180)*f;
const num = x => x.toLocaleString('en-US');
const photos = new Map();
let data, W, H, tall, shorts, top, bottom, margin, span, sceneFrames, bg;
const renderer = new THREE.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
renderer.setSize(1280,1280);
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1,1,1,-1,.1,10);
camera.position.z = 4;
const sphere = new THREE.SphereGeometry(1,160,100);
const loader = new THREE.TextureLoader();
let globe;
async function createGlobe() {
  const [day,night]=await Promise.all(['earth-blue-marble.jpg','earth-night.jpg'].map(name=>loader.loadAsync('/'+name)));
  const surface=new THREE.ShaderMaterial({
    uniforms:{ day:{value:day},night:{value:night} },
    vertexShader:`
      varying vec2 st;
      varying vec3 N;
      void main(){
        st = uv;
        N = normalMatrix * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader:`
      uniform sampler2D day, night;
      varying vec2 st;
      varying vec3 N;
      void main(){
        vec3 n=normalize(N);
        float d=dot(normalize(vec3(-.56,.79,.22)),n);
        float edge=pow(1.-max(n.z,0.),3.);
        vec3 land=texture2D(day,st).rgb;
        vec3 lights=texture2D(night,st).rgb;
        float l=dot(land,vec3(.28,.56,.16));
        vec3 sea=mix(land*vec3(.74,1.08,1.28),vec3(.02,.28,.49)+vec3(.37,.7,.75)*l,.31);
        vec3 lit=sea*(.75+.52*max(d,0.)) + vec3(.018,.045,.092);
        vec3 dark=vec3(.015,.052,.123)+land*.30+lights*vec3(1.,.76,.44)*1.38;
        vec3 color=mix(dark,lit,smoothstep(-.19,.33,d));
        color+=vec3(.07,.29,.61)*edge+vec3(.46,.74,.98)*pow(edge,4.);
        gl_FragColor=vec4(color,1.);
      }`
  });
  globe = new THREE.Mesh(sphere,surface);
  scene.add(globe);
}
function circle(x,y,r,fill,stroke,width=1) {
  ctx.beginPath();ctx.arc(x,y,Math.max(0,r),0,tau);
  if(fill){ctx.fillStyle=fill;ctx.fill();}
  if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}
}
function line(x,y,a,b,color,width=1) {
  ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(a,b);ctx.stroke();
}
function round(x,y,w,h,r,fill,stroke) {
  ctx.beginPath();ctx.roundRect(x,y,w,h,r);
  if(fill){ctx.fillStyle=fill;ctx.fill();}
  if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1.5;ctx.stroke();}
}
function font(size,weight,mono=false) {
  ctx.font = weight+' '+size+'px '+(mono?'Consolas, monospace':'"Segoe UI", Arial, sans-serif');
  ctx.letterSpacing = (mono?size*.082:-size*.034)+'px';
}
function text(str,x,y,size,color=white,weight=700,align='left',max=2000,mono=false) {
  str=String(str);
  font(size,weight,mono);
  if(ctx.measureText(str).width>max)font(size*max/ctx.measureText(str).width,weight,mono);
  ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='alphabetic';ctx.fillText(str,x,y);
}
function lines(name,w,size,weight=700) {
  font(size,weight);
  const parts=name.split(' '), result=[];
  let line='';
  for(const word of parts) {
    if(line && ctx.measureText(line+' '+word).width>w){result.push(line);line='';}
    line+=(line?' ':'')+word;
  }
  return result.concat(line);
}
function imageCover(image,x,y,w,h) {
  const ratio=Math.max(w/image.width,h/image.height);
  const sw=w/ratio,sh=h/ratio;
  ctx.drawImage(image,(image.width-sw)/2,(image.height-sh)/2,sw,sh,x,y,w,h);
}
function portrait(face,x,y,r,color,time) {
  const avatar=photos.get(face.asset);
  ctx.save();
  circle(x,y,r+7,'#061626',color,3);
  ctx.save();
  circle(x,y,r,'#182c48');ctx.clip();
  if(avatar)imageCover(avatar,x-r,y-r,r*2,r*2);
  else {
    const initials=face.name.split(' ').filter(Boolean).map(s=>s[0]).filter((_,i,a)=>!i||i===a.length-1).join('');
    text(initials,x,y+r*.28,r*.8,color,800,'center',r*1.66);
  }
  ctx.restore();
  ctx.beginPath();ctx.arc(x,y,r+15,time,time+1.15);
  ctx.strokeStyle=color+'91';ctx.lineWidth=3;ctx.stroke();
  ctx.restore();
}
function tag(str,x,y,color,size=25) {
  font(size,700,true);
  const w=ctx.measureText(str).width+36;
  round(x-w/2,y-size*.9,w,size*1.55,10,color);
  text(str,x,y+size*.21,size,'#071421',700,'center',w,true);
}
function buildBackground(){
  const b=document.createElement('canvas');b.width=W;b.height=H;
  const c=b.getContext('2d');
  c.fillStyle='#040b18';c.fillRect(0,0,W,H);
  const fog = c.createRadialGradient(W*.74,H*.34,1,W*.74,H*.34,W*1.03);
  fog.addColorStop(0,'#103258');fog.addColorStop(.65,'#061326');fog.addColorStop(1,'#040b16');
  c.fillStyle=fog;c.fillRect(0,0,W,H);
  let seed=92;
  const random=()=>{seed=seed*16807%2147483647;return seed/2147483647;};
  for(let i=0;i<920;i++) {
    c.fillStyle='rgba(187,225,255,'+(.07+random()**4*.57)+')';
    const s=.6+random()**7*2.2;c.fillRect(random()*W,random()*H,s,s);
  }
  return b;
}
function globePose(ch) {
  const target=ch.target;
  let lng=target?.lng || 9, lat=target?.lat || 19;
  let x=tall?W*.5:W*.759, y=tall?top+span*.70:H*.5, r=tall?Math.min(426,span*.33):518, opacity=1;
  if(ch.type==='intro') {lng=55;lat=17;r*=1.04;}
  if(ch.type==='groups'){lng=70;lat=18;}
  if(ch.type==='campus'){r*=tall?.91:1.10;if(tall)y+=38;}
  if(ch.type==='single'&&tall){r*=.84;y+=shorts?42:75;}
  if(ch.type==='gallery'){
    lng=ch.key==='golden-jackets'?-50:15;lat=ch.key==='golden-jackets'?-17:32;
    x=W*.5;y=H*1.18;r=W*.68;opacity=.34;
  }
  if(ch.type==='demo'){opacity=.12;x=W*.50;y=H*.7;}
  if(ch.type==='outro'){lng=18;lat=20;r*=.95;}
  return {x,y,r,lng,lat,opacity};
}
function globeAt(ch,previous,p,t){
  const a=globePose(previous), b=globePose(ch);
  const u=ease(p/.265);
  const x=mix(a.x,b.x,u), y=mix(a.y,b.y,u);
  const lng=angle(a.lng+(previous===ch?-7:7),b.lng-7,u)+p*14, lat=mix(a.lat,b.lat,u);
  const r=mix(a.r,b.r,u)*(1-.11*Math.sin(u*Math.PI))*(1+.012*Math.sin(t*1.2));
  globe.rotation.set(lat*rad,(-90-lng)*rad,0);
  renderer.render(scene,camera);
  ctx.save();
  ctx.globalAlpha=mix(a.opacity,b.opacity,u);
  const glow=ctx.createRadialGradient(x,y,r*.93,x,y,r*1.29);
  glow.addColorStop(0,'#40a1ffab');glow.addColorStop(.27,'#2571f948');glow.addColorStop(1,'#3475ff00');
  circle(x,y,r*1.29,glow);
  ctx.save();ctx.translate(x,y);ctx.rotate(-.28);
  for (let i=0;i<3;i++){
    ctx.beginPath();ctx.ellipse(0,0,r*(1.27+i*.1),r*(.39+i*.095),i*.20,0,tau);
    ctx.lineWidth=1.5;ctx.strokeStyle='#aed6ff38';ctx.stroke();
  }
  ctx.restore();
  ctx.drawImage(renderer.domElement,x-r,y-r,r*2,r*2);
  circle(x,y,r,null,'#70cfff80',2);
  function project(phi,lambda) {
    const s=Math.sin(phi*rad),c=Math.cos(phi*rad),l=(lambda-lng)*rad;
    const z=c*Math.cos(l);
    return [x+r*c*Math.sin(l),y-r*(s*Math.cos(lat*rad)-z*Math.sin(lat*rad)),s*Math.sin(lat*rad)+z*Math.cos(lat*rad)];
  }
  for (let i=0;i<data.pins.length;i++) {
    const [px,py,z]=project(...data.pins[i]);
    if(z<.04)continue;
    const k=clamp(z*4)*(.76+.24*Math.sin(3*t+i));
    if(i%7===0)circle(px,py,10*k,'#ffb33f48');
    circle(px,py,k*(i%7===0?4.6:3.4),i%7===0?'#fff3b4':'#ffb750');
  }
  if(ch.target&&(ch.target.lat||ch.target.lng)){
    const [px,py,z]=project(ch.target.lat,ch.target.lng);
    if(z>.1) {
      const pulse=(2*p)%1;
      circle(px,py,36+pulse*70,null,ch.color+Math.round(240*(1-pulse)).toString(16).padStart(2,'0'),4);
      circle(px,py,25,'#031832',ch.color,5);
      circle(px,py,12,ch.color);
      tag('NEW',px,py-66,ch.color);
    }
  }
  ctx.restore();
}
function brand(time,index,p) {
  const y=top-37;
  if(!tall){
    const shadow=ctx.createLinearGradient(0,0,0,176);
    shadow.addColorStop(0,'#051022e6');shadow.addColorStop(1,'#05102200');
    ctx.fillStyle=shadow;ctx.fillRect(0,0,W,176);
  }
  ctx.save();ctx.translate(margin+26,y);ctx.rotate(-.32);
  circle(0,0,25,null,orange,3.6);
  ctx.beginPath();ctx.ellipse(0,0,11,25,0,0,tau);ctx.strokeStyle=orange;ctx.lineWidth=2.2;ctx.stroke();
  ctx.beginPath();ctx.ellipse(0,0,34,9,-.14,0,tau);ctx.strokeStyle=orange;ctx.stroke();
  circle(32,-4,4.5,white);ctx.restore();
  text('AWS Globe',margin+72,y+15,42,white,750);
  text(data.title.toUpperCase(),W-margin,y+10,28,pale,600,'right',W*.44,true);
  const count=data.chapters.length;
  const slot=(W-margin*2+7)/count;
  for(let i=0;i<count;i++){
    const left=margin+i*slot;
    line(left,bottom+25,left+slot-7,bottom+25,'#5c85a855',4);
    if(i<=index)line(left,bottom+25,left+(slot-7)*(i<index?1:p),bottom+25,orange,4);
  }
  if(index===data.chapters.length-1) {
    text('Night map adapted from Solar System Scope   /   CC BY 4.0',W/2,bottom+70,26,pale,600,'center',W-margin*2);
  } else {
    text('AWSGLOBE.COM',margin,bottom+70,23,pale,700,'left',420,true);
    text('DIRECTORY PREVIEW',W-margin,bottom+70,23,pale,600,'right',470,true);
  }
}
function reveal(p,delay,fn){
  const ratio=rise((p-delay)/.17);
  if(ratio<=0)return;
  ctx.save();ctx.globalAlpha*=ratio;ctx.translate(0,42*(1-ratio));fn();ctx.restore();
}
function headlines(ch,p,time) {
  const x=tall?W/2:margin, align=tall?'center':'left', mw=tall?W-2*margin:955;
  const y=tall?top+span*.17:H*.49;
  const label=(str,dy)=>text(str.toUpperCase(),x,dy,32,ch.color,700,align,mw,true);
  const title=(str,dy,size=90,color=white)=>text(str,x,dy,size,color,800,align,mw);
  const note=(str,dy)=>text(str,x,dy,tall?43:46,pale,500,align,mw);
  if(ch.type==='intro'){
    {
      label('This month on the globe',y-(tall?110:225));
      title(num(data.count),y+(tall?75:68),(tall?232:355)*(.85+.15*rise(p/.20)),ch.color);
    }
    title(data.count===1?'new listing':'new listings',y+(tall?173:188),tall?89:112);
  } else if(ch.type==='single'){
    const r=tall?118:174, ax=tall?W/2:margin+r+15, ay=tall?top+span*.16:324;
    reveal(p,0,()=>{
      portrait(ch.face,ax,ay,r,ch.color,time);
      tag('NEW',ax,ay+r-3,ch.color,28);
    });
    const nameY=tall?ay+r+111:680;
    reveal(p,.058,()=>title(ch.face.name,nameY,110));
    reveal(p,.096,()=>{
      const category=({'heroes':'AWS Hero','community-builders':'AWS Community Builder','golden-jackets':'Golden Jacket','aws-ambassadors':'AWS Ambassador','kiro-ambassadors':'Kiro Ambassador'})[ch.key];
      label(category,nameY+(tall?56:81));
      note([ch.face.tag,ch.face.place].filter(Boolean).join('   /   '),nameY+(tall?112:163));
    });
  } else if(ch.type==='groups') {
    reveal(p,0,()=>{title(num(ch.count),y+(tall?-12:-48),tall?181:240,ch.color);});
    reveal(p,.04,()=>title(ch.label,y+(tall?72:55),tall?80:85));
    if(ch.countries)reveal(p,.09,()=>note('in '+num(ch.countries)+(ch.countries===1?' country':' countries and regions'),y+(tall?135:134)));
    if(!tall)ch.regions.forEach(({name,n},i)=>{
      const ty=y+222+58*i;
      reveal(p,.12+.036*i,()=>{
        text(name,x,ty,34,white,600,'left',235);
        round(x+254,ty-21,375*rise((p-.1-i*.04)/.30)*n/ch.regions[0].n,11,5,ch.color);
        text(n,x+735,ty,36,white,700,'right');
      });
    });
  } else if(ch.type==='campus') {
    const cy=tall?top+span*.13:H*.32;
    reveal(p,0,()=>label(ch.key==='cloud-clubs'?'Student group spotlight':'User group spotlight',cy-42));
    const size=tall?81:91;
    let rows=lines(ch.name,mw,size,800);
    if(rows.length>2) rows=[rows[0],rows.slice(1).join(' ')];
    rows.forEach((l,i)=>reveal(p,.035*i+.025,()=>title(l,cy+70+i*size,size)));
    const dy=cy+77+(rows.length-1)*size;
    reveal(p,.07,()=>note(ch.place,dy+63));
    if(ch.face)reveal(p,.125,()=>{
      const by=dy+(tall?189:224);
      const bx=tall?W*.5-308:x+86;
      portrait(ch.face,bx,by,76,ch.color,time);
      text('GROUP LEADER',bx+113,by-13,27,ch.color,700,'left',460,true);
      text(ch.face.name,bx+113,by+45,49,white,700,'left',tall?519:692);
    });
  }
}
function gallery(ch,p,t) {
  const count=ch.faces.length;
  const titleY=top+span*(tall?.124:.185);
  const kicker=ch.sample?'SELECTED PROFILES':ch.region?'WELCOME  /  '+ch.region.toUpperCase():'WELCOME TO AWS GLOBE';
  reveal(p,0,()=>{
    text(kicker,W/2,titleY-(tall?86:101),30,ch.color,700,'center',W-2*margin,true);
    text(num(ch.count)+' '+ch.label,W/2,titleY,tall?80:97,white,800,'center',W-2*margin);
  });
  const cols=tall?2:count;
  const rows=Math.ceil(count/cols);
  const step=tall?Math.min((bottom-titleY-20)/rows,shorts?524:424):span*.75;
  const slot=tall?429:Math.min((W-2*margin)/count,640);
  const r=tall?Math.min(step*.257,136):Math.min(slot*.361,177);
  for(let i=0;i<count;i++){
    const row=Math.floor(i/cols), col=i%cols, thisRow=Math.min(cols,count-row*cols);
    const x=W*.5+(col-(thisRow-1)/2)*slot;
    const y=tall?titleY+(bottom-titleY)*.5+step*(row-(rows-1)/2)-41:top+span*.54;
    const face=ch.faces[i];
    reveal(p,.02+.032*i,()=>{
      portrait(face,x,y,r,ch.color,t*.75+i);
      const nameSize=tall?Math.min(44,step*.099):Math.min(53,slot*.109);
      let parts=lines(face.name,slot*.92,nameSize,750);
      if(parts.length>2 && tall) parts=[parts[0],parts.slice(1).join(' ')];
      const baseline=y+r+(tall?step*.19:83);
      parts.forEach((name,j)=>text(name,x,baseline+j*nameSize*1.1,nameSize,white,750,'center',slot*.92));
      if((!tall||count<=2)&&face.place) {
        text(face.place.split(',')[0],x,baseline+parts.length*nameSize*1.1+15,31,pale,500,'center',slot*.93);
      }
    });
  }
}
function demo(p) {
  const shot=photos.get('/demo.png');
  const headlineY=top+span*(tall?.14:.116);
  if(tall)text('Find the NEW badges',W/2,headlineY,74,white,800,'center',W-margin*2);
  else {
    text('Find the',margin,405,96,white,800);
    text('NEW',margin,551,146,orange,800);
    text('badges',margin,664,106,white,800);
    text('Open “New this month”',margin,766,40,pale,600);
  }
  const height=tall?span*.665:span*.93;
  const width=tall?W-2*margin:height*1.53;
  const x=tall?(W-width)/2:W-margin-width,y=tall?headlineY+61:(H-height)/2;
  ctx.save();
  round(x,y,width,height,28,'#09131e');ctx.clip();
  const scale=Math.max(width/shot.width,height/shot.height)*(1+.22*ease(p));
  const sw=width/scale,sh=height/scale;
  const tx=(shot.width-sw)*(.48+.52*ease((p-.1)/.7)),ty=(shot.height-sh)*.26;
  ctx.drawImage(shot,tx,ty,sw,sh,x,y,width,height);
  ctx.restore();
  round(x,y,width,height,28,null,'#7aa4ca99');
  if(tall)text('Open “New this month”',W/2,y+height+74,41,pale,600,'center',W-margin*2);
}
function outro(p) {
  const x=tall?W*.5:margin, y=tall?top+span*.135:H*.376, align=tall?'center':'left';
  const max=tall?W-margin*2:1020;
  reveal(p,0,()=>text('Find your',x,y,tall?91:126,white,800,align,max));
  reveal(p,.035,()=>text('community.',x,y+(tall?100:132),tall?106:140,white,800,align,max));
  reveal(p,.07,()=>text(num(data.total)+' entries across 7 directories',x,y+(tall?176:231),46,pale,550,align,max));
  reveal(p,.12,()=>{
    const base=y+(tall?289:391),w=590;
    const left=tall?x-w/2:x;
    round(left,base-79,w,107,54,orange);
    text('awsglobe.com',left+47,base,62,'#071526',800,'left',410);
    const ax=left+w-76+8*Math.sin(p*9);
    line(ax-32,base-25,ax+23,base-25,'#071526',7);
    line(ax,base-48,ax+24,base-24,'#071526',7);
    line(ax,base-2,ax+24,base-26,'#071526',7);
  });
}
function draw(frame) {
  const index=Math.floor(frame/sceneFrames), p=frame/sceneFrames-index, t=frame/30;
  const ch=data.chapters[index], prev=data.chapters[Math.max(0,index-1)];
  ctx.setTransform(canvas.width/W,0,0,canvas.height/H,0,0);
  ctx.drawImage(bg,0,0);
  globeAt(ch,prev,p,t);
  const gradient=tall?ctx.createLinearGradient(0,top,0,H):ctx.createLinearGradient(0,0,W,0);
  const dark=ch.type==='gallery'||ch.type==='demo';
  gradient.addColorStop(0,'#030d1ee8');gradient.addColorStop(tall?.28:.37,'#051125e0');gradient.addColorStop(tall?.57:.61,dark?'#05112583':'#05112500');
  gradient.addColorStop(1,dark?'#051125ba':'#030a1660');
  ctx.fillStyle=gradient;ctx.fillRect(0,0,W,H);
  ctx.save();
  const enter=index===0?1:ease(p/.087);
  const exit=index===data.chapters.length-1?0:ease((p-.886)/.114);
  ctx.globalAlpha=enter*(1-exit);
  ctx.translate(-48*exit,0);
  if(ch.type==='gallery') gallery(ch,p,t);
  else if(ch.type==='outro')outro(p);
  else if(ch.type==='demo')demo(p);
  else headlines(ch,p,t);
  ctx.restore();
  brand(t,index,p);
}
window.startFilm=async input=>{
  data=input;
  await createGlobe();
  const allFaces=data.chapters.flatMap(ch=>ch.faces||[ch.face]).filter(face=>face?.asset);
  await Promise.all([...allFaces.map(face=>face.asset),'/demo.png'].map(async src=>{
    const image = new Image();image.src=src;await image.decode();photos.set(src,image);
  }));
};
window.setLayout=config=>{
  canvas.width=config.width;canvas.height=config.height;sceneFrames=config.sceneFrames;
  tall=config.height>config.width;shorts=config.format==='shorts';
  W=tall?1080:1920;H=tall?config.height:1080;
  top=shorts?202:tall?131:112;
  bottom=H-(shorts?305:tall?134:118);
  margin=shorts?108:tall?72:108;
  span=bottom-top;
  bg=buildBackground();
};
window.proofFrame=frame=>{draw(frame);return canvas.toDataURL('image/jpeg',.94).split(',')[1];};
window.renderFilm=async frames=>{
  let sending;
  for(let f=0;f<frames;f++){
    draw(f);
    const jpg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.95));
    if(sending && !(await sending).ok)throw Error('Frame upload failed');
    sending=fetch('/frame',{method:'POST',body:jpg});
    if(f%300===0)console.log('Rendered frame '+f+' / '+frames);
  }
  if(sending && !(await sending).ok) throw Error('Final frame upload failed');
};
