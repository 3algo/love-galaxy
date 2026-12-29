import * as THREE from './assets/vendor/three.module.js';

// Вставьте сюда свои послания. Порядок перемешивается без повторов.
const MESSAGES = [
  'Каждая звезда хранит свою маленькую историю.',
  'Пусть впереди ждёт множество прекрасных открытий.',
  'Даже в огромном космосе есть место для маленьких чудес.',
  'Иногда самые удивительные моменты прячутся совсем рядом.',
  'Это пространство создано для исследования и новых воспоминаний.'
];
// После загрузки собственных файлов launch.mp3 и music.mp3 поставьте true.
const AUDIO_ENABLED = false;
const $ = id => document.getElementById(id);
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const smooth = t => {t=clamp(t,0,1); return t*t*(3-2*t);};
const rand = (a,b)=>a+Math.random()*(b-a);
const TAU=Math.PI*2;
const touch = navigator.maxTouchPoints>0 || matchMedia('(pointer: coarse)').matches;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const cfg = { pixels:touch?650000:1700000, dpr:touch?1:1.5, stars:touch?1500:3000, disk:touch?1800:3900, heart:touch?2000:4200, tunnel:touch?300:620 };
let renderer, camera, scene, tunnelScene, tunnelLines, disk, heart, sky, stars, mode='intro', time=0, stateAt=0, muted=false;
let yaw=.13,pitch=.53,radius=35, targetYaw=yaw,targetPitch=pitch,targetRadius=radius;
let selected=null, saved=null, flight=null, textTimer=null, lastMessage=-1, bag=[], heartHiddenUntil=0;
let frame=0, last=performance.now(), lastInteraction=0;
const look=new THREE.Vector3(0,.65,0), markers=[], bursts=[], pulses=[], meteors=[];
const raycaster=new THREE.Raycaster(), mouse=new THREE.Vector2();
const pointVertex=`
attribute float aSize; attribute vec3 aColor;
varying vec3 vColor; uniform float uScale; uniform float uTime;
void main(){vColor=aColor; vec4 mv=modelViewMatrix*vec4(position,1.);
gl_Position=projectionMatrix*mv;gl_PointSize=clamp(aSize*uScale/max(1.,-mv.z),1.,19.);}
`;
const pointFragment=`
varying vec3 vColor;uniform float uOpacity;
void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;
float g=exp(-r*r*5.)*(1.-smoothstep(.75,1.,r));gl_FragColor=vec4(vColor,g*uOpacity);}
`;
function pointCloud(pos,col,sizes,opacity=1){
 const g=new THREE.BufferGeometry();
 g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
 g.setAttribute('aColor',new THREE.Float32BufferAttribute(col,3));
 g.setAttribute('aSize',new THREE.Float32BufferAttribute(sizes,1));
 const m=new THREE.ShaderMaterial({vertexShader:pointVertex,fragmentShader:pointFragment,
  uniforms:{uScale:{value:1},uOpacity:{value:opacity},uTime:{value:0}},transparent:true,depthWrite:false,blending:THREE.AdditiveBlending});
 const p=new THREE.Points(g,m); p.frustumCulled=false; return p;
}
function updateScales(obj){obj.traverse(o=>{if(o.material?.uniforms?.uScale)o.material.uniforms.uScale.value=renderer.domElement.height*.87;});}
function resize(){
 const w=innerWidth,h=innerHeight,dpr=Math.min(devicePixelRatio||1,cfg.dpr,Math.sqrt(cfg.pixels/Math.max(1,w*h)));
 renderer.setPixelRatio(dpr);renderer.setSize(w,h,false);
 camera.aspect=w/h;camera.updateProjectionMatrix();
 updateScales(scene);updateScales(tunnelScene);
 if(mode==='intro'||mode==='galaxy'){targetRadius=Math.max(targetRadius,fitRadius()); if(mode==='intro')radius=targetRadius; }
}
function fitRadius(){return Math.max(35, Math.min(82, 35/Math.min(1,camera.aspect*1.19)));}
function orbitPosition(r=radius,y=yaw,p=pitch){
 return new THREE.Vector3(r*Math.sin(y)*Math.cos(p),r*Math.sin(p),r*Math.cos(y)*Math.cos(p)).add(look);
}
function orbitCamera(){camera.position.copy(orbitPosition());camera.lookAt(look);}
function fail(err){mode='error';cancelAnimationFrame(frame);clearTimeout(textTimer);$('errorText').textContent=err?.message||String(err);$('error').hidden=false;}
function addColor(arr,c){arr.push(c.r,c.g,c.b);}
function createStars(){
 let p=[],c=[],s=[];const palette=[0xb1c9ff,0x79a4ff,0xf8deff,0xffffff];
 for(let i=0;i<cfg.stars;i++){const a=rand(0,TAU),z=rand(-1,1),r=rand(95,250),k=Math.sqrt(1-z*z);
 p.push(r*k*Math.cos(a),r*z,r*k*Math.sin(a));addColor(c,new THREE.Color(palette[i%4]).multiplyScalar(rand(.55,1.4)));s.push(rand(.28,.98));}
 stars=pointCloud(p,c,s,.95);scene.add(stars);
 // Wide, subtle nebulous glow behind the system.
 const mat=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,uniforms:{},
 vertexShader:'varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
 fragmentShader:`varying vec3 vP;void main(){vec3 n=normalize(vP);float a=exp(-pow((n.y+.16+n.x*.22)*3.8,2.));float b=.5+.5*sin(n.x*7.+sin(n.z*8.)*1.8);vec3 c=vec3(.005,.004,.013)+vec3(.026,.006,.038)*a*b;gl_FragColor=vec4(c,1.);}`});
 sky=new THREE.Mesh(new THREE.SphereGeometry(340,24,16),mat);sky.renderOrder=-10;scene.add(sky);
}
function createDisk(){
 // ALL gas, dust and impulses share one XZ plane and Y rotation axis.
 disk=new THREE.Group();scene.add(disk);
 const gasMat=new THREE.ShaderMaterial({
  uniforms:{uTime:{value:0}},
  vertexShader:`varying vec2 vP;void main(){vP=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`
  varying vec2 vP;uniform float uTime;
  float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
  float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.)),f.x),f.y);}
  float fbm(vec2 p){return noise(p)*.56+noise(p*2.03)*.28+noise(p*4.07)*.11+noise(p*8.1)*.05;}
  void main(){
    float r=length(vP),a=atan(vP.y,vP.x); 
    float inner=smoothstep(2.65,3.05,r),outer=1.-smoothstep(9.5,13.5,r);
    if(inner*outer<.002)discard;
    float spiral=a*3.-r*.92+uTime*.18;
    vec2 uv=vec2(r*2.6+sin(a*3.+r*.4)*.6, a*4.+r*1.5);
    float n=fbm(uv+vec2(0.,uTime*.12));
    float arms=pow(.5+.5*cos(spiral+n*1.8),2.8);
    float fine=.5+.5*sin(r*19.+n*8.+sin(a*5.)*1.2);
    float heat=exp(-(r-3.)*.48);
    float band=(.20+.80*arms)*(.23+.77*n)*(.40+.60*fine);
    float innerRing=exp(-pow((r-3.15)*3.6,2.))*.90;
    float brightness=(band*1.18+innerRing)*inner*outer*(.76+.24*cos(a+.65));
    vec3 outerColor=mix(vec3(.35,.09,.95),vec3(1.,.24,.68),clamp(n+arms*.45,0.,1.));
    vec3 color=mix(outerColor,vec3(1.,.67,.91),heat*.82);
    gl_FragColor=vec4(color,clamp(brightness*1.18,0.,1.));
  }`,
  side:THREE.DoubleSide,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending
 });
 const gas=new THREE.Mesh(new THREE.CircleGeometry(14,100),gasMat);gas.rotation.x=-Math.PI/2;gas.renderOrder=1;disk.add(gas);disk.userData.gas=gas;
 let p=[],c=[],s=[];
 for(let i=0;i<cfg.disk;i++){let r=rand(3.15,13.3),arm=i%3,a=r*.92/3+arm*TAU/3+rand(-.25,.25)*(1+r*.055); if(i%5===0)a=rand(0,TAU);
 p.push(r*Math.cos(a),rand(-.15,.15)*(r/8),r*Math.sin(a));addColor(c,new THREE.Color().setHSL(rand(.75,.95),.85,rand(.48,.82)));s.push(rand(.018,.075));}
 let dust=pointCloud(p,c,s,.7);dust.renderOrder=2;disk.add(dust);
 const coreMat=new THREE.ShaderMaterial({uniforms:{},vertexShader:`varying vec3 vN;varying vec3 vV;void main(){vec4 p=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-p.xyz);gl_Position=projectionMatrix*p;}`,
 fragmentShader:`varying vec3 vN;varying vec3 vV;void main(){float f=1.-max(dot(normalize(vN),normalize(vV)),0.);float rim=pow(f,12.);gl_FragColor=vec4(vec3(.44,.11,.4)*rim,1.);}`});
 const core=new THREE.Mesh(new THREE.SphereGeometry(2.67,48,32),coreMat);scene.add(core);
 for(let i=0;i<3;i++){const mat=new THREE.SpriteMaterial({map:glowTex,color:i===0?0xff98d4:0xae71ff,transparent:true,opacity:.76,depthWrite:false,blending:THREE.AdditiveBlending});const o=new THREE.Sprite(mat);o.scale.set(.55,.55,1);disk.add(o);pulses.push({o,offset:i*TAU/3,r:7+i*2});}
}
let glowTex;
function makeGlow(){const c=document.createElement('canvas');c.width=c.height=64;const ctx=c.getContext('2d');const g=ctx.createRadialGradient(32,32,0,32,32,32);g.addColorStop(0,'rgba(255,255,255,1)');g.addColorStop(.15,'rgba(255,255,255,.8)');g.addColorStop(.5,'rgba(255,255,255,.2)');g.addColorStop(1,'rgba(255,255,255,0)');ctx.fillStyle=g;ctx.fillRect(0,0,64,64);return new THREE.CanvasTexture(c);}
function createHeart(){
 heart=new THREE.Group();heart.position.set(-8.8,5.3,1.2);scene.add(heart);
 // Closed rounded heart volume: every cross-section tapers toward the front and back.
 const p=[],c=[],s=[];
 for(let i=0;i<cfg.heart;i++){
   const a=rand(0,TAU), depth=rand(-1,1);
   const outlineX=16*Math.pow(Math.sin(a),3);
   const outlineY=13*Math.cos(a)-5*Math.cos(2*a)-2*Math.cos(3*a)-Math.cos(4*a);
   const shell=Math.sqrt(1-depth*depth), fill=i%5===0?Math.sqrt(Math.random()):rand(.93,1);
   p.push(outlineX*.15*shell*fill,(outlineY+2.2)*.15*shell*fill,depth*1.12*fill);
   addColor(c,new THREE.Color().setHSL(rand(.86,.96),.88,rand(.58,.88)));
   s.push(rand(.085,.16));
 }
 const shape=pointCloud(p,c,s,1);heart.add(shape);heart.userData.shape=shape;
 createMarker(heart,'heart','♡','Сердце','#ff9edd');
}
function createMarker(obj,type,symbol,label,color){
 const el=document.createElement('button');el.className='marker';el.style.setProperty('--glow',color);el.innerHTML='<span></span><small></small>';el.querySelector('span').textContent=symbol;el.querySelector('small').textContent=label;el.setAttribute('aria-label',label);$('markers').append(el);
 const entry={obj,type,el,label,color,phase:rand(0,TAU),base:obj.position.clone(),active:true};markers.push(entry);
 el.addEventListener('click',()=>{if(mode==='galaxy'&&entry.active)activate(entry);});
 return entry;
}
function createObjects(){
 const positions=[[7.9,3.3,6.5],[3.5,4.2,-9.8],[-7.9,2.1,-8.6],[11,2.2,-2.8],[-4.5,1.1,10.8]];
 positions.forEach((pos,i)=>{
  const g=new THREE.Group();g.position.set(...pos);scene.add(g);
  const col=i%2?0xac78ff:0xf99bdc;
  const shape=new THREE.Mesh(new THREE.OctahedronGeometry(.28,0),new THREE.MeshBasicMaterial({color:col}));g.add(shape);
  const glow=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTex,color:col,transparent:true,opacity:.65,depthWrite:false,blending:THREE.AdditiveBlending}));glow.scale.set(1.8,1.8,1);g.add(glow);
  const e=createMarker(g,'card','✧','Послание '+(i+1),i%2?'#bca7ff':'#ffb4ea'); e.shape=shape;
 });
 [[-12,1.4,2],[8,1.0,-11],[12,3.5,8]].forEach((p,i)=>{
  const g=new THREE.Group();g.position.set(...p);scene.add(g);const colors=[0x68aaff,0xffc174,0x62e6c7];
  const m=new THREE.Mesh(new THREE.IcosahedronGeometry(.52,2),new THREE.MeshBasicMaterial({color:colors[i],wireframe:true}));g.add(m);
  const inner=new THREE.Mesh(new THREE.IcosahedronGeometry(.48,1),new THREE.MeshBasicMaterial({color:colors[i],transparent:true,opacity:.24}));g.add(inner);
  createMarker(g,'planet','✦','Метеорит '+(i+1),['#90c5ff','#ffce8b','#91f9d7'][i]);
 });
}
function makeTunnel(){
 const count=cfg.tunnel,p=new Float32Array(count*6),data=[];
 for(let i=0;i<count;i++){data.push({a:rand(0,TAU),r:rand(1.3,18),z:rand(-145,-2),l:rand(.5,4)});}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(p,3).setUsage(THREE.DynamicDrawUsage));
 const colors=[];for(let i=0;i<count;i++){const c=new THREE.Color().setHSL(rand(.68,.94),.8,rand(.48,.75));addColor(colors,c);addColor(colors,c.clone().multiplyScalar(.12));}
 g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
 tunnelLines=new THREE.LineSegments(g,new THREE.LineBasicMaterial({vertexColors:true,transparent:true,opacity:1,blending:THREE.AdditiveBlending,depthWrite:false}));tunnelLines.frustumCulled=false;tunnelLines.userData.data=data;tunnelScene.add(tunnelLines);
}
function updateTunnel(dt,p){
 const attr=tunnelLines.geometry.attributes.position, data=tunnelLines.userData.data;
 const speed=lerp(18,94,Math.sin(Math.PI*clamp(p,0,1))) * (reduced?.35:1);
 const fade=1-smooth((p-.62)/.38);tunnelLines.material.opacity=fade;
 data.forEach((d,i)=>{d.z+=dt*speed;if(d.z>-.8)d.z-=145;const a=d.a+time*.12;let x=Math.cos(a)*d.r,y=Math.sin(a)*d.r;attr.setXYZ(i*2,x,y,d.z);attr.setXYZ(i*2+1,x,y,d.z-d.l*(speed/30));});attr.needsUpdate=true;
}
function disposeTunnel(){if(!tunnelLines)return;tunnelScene.remove(tunnelLines);tunnelLines.geometry.dispose();tunnelLines.material.dispose();tunnelLines=null;}
function start(){
 if(mode!=='intro')return;mode='tunnel';stateAt=time;makeTunnel();$('intro').classList.add('leaving');$('startButton').disabled=true;setTimeout(()=>$('intro').hidden=true,900);
 if(AUDIO_ENABLED&&!muted){$('flightAudio').volume=.45;$('flightAudio').play().catch(()=>{});}
}
function beginArrival(){disposeTunnel();mode='arrival';stateAt=time;radius=targetRadius=fitRadius()*1.45;yaw=targetYaw=.13;pitch=targetPitch=.53;orbitCamera();
 if(AUDIO_ENABLED&&!muted){$('musicAudio').volume=.35;$('musicAudio').play().catch(()=>{});}
}
function finishArrival(){mode='galaxy';$('hud').hidden=false;$('markers').hidden=false;$('hint').hidden=false;$('veil').style.opacity=0;radius=targetRadius=fitRadius();lastInteraction=time;}
function drawMarkers(){
 const v=new THREE.Vector3(), d=new THREE.Vector3(), core=new THREE.Vector3(); camera.getWorldDirection(d);
 for(const e of markers){e.obj.getWorldPosition(v);const dist=v.clone().sub(camera.position);const front=dist.dot(d)>0;
  // Hide objects genuinely occluded by the core.
  const dir=dist.clone().normalize();const t=core.clone().sub(camera.position).dot(dir);
  const blocked=t>0&&t<dist.length()&&camera.position.clone().addScaledVector(dir,t).length()<2.65;
  v.project(camera);const show=mode==='galaxy'&&e.active&&front&&!blocked&&Math.abs(v.x)<.97&&Math.abs(v.y)<.94&&v.z<1;
  e.el.hidden=!show;if(show){e.el.style.left=clamp((v.x*.5+.5)*innerWidth,39,innerWidth-39)+'px';e.el.style.top=e.type==='heart'?'calc('+((-v.y*.5+.5)*100)+'% + 29px)':(-v.y*.5+.5)*100+'%';}
 }
}
function nextMessage(){if(!bag.length){bag=MESSAGES.map((_,i)=>i);for(let i=bag.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[bag[i],bag[j]]=[bag[j],bag[i]];}if(bag.length>1&&bag[bag.length-1]===lastMessage){[bag[0],bag[bag.length-1]]=[bag[bag.length-1],bag[0]];}}lastMessage=bag.pop();return MESSAGES[lastMessage]||'Здесь будет новое послание.';}
function resetInteraction(){lastInteraction=time;$('hint').style.opacity=0;}
function activate(e){resetInteraction();
 if(e.type==='heart'){explodeHeart(e);return;}
 if(e.type==='planet'){explode(e.obj.position,320);e.active=false;e.obj.visible=false;e.respawn=time+2.5;return;}
 selected=e;saved={yaw,pitch,radius};mode='focus';stateAt=time;
 const point=e.obj.position.clone();const dir=point.clone().sub(look).normalize();dir.y=Math.max(dir.y,.23);dir.normalize();
 flight={from:camera.position.clone(),to:point.clone().addScaledVector(dir,3.8).add(new THREE.Vector3(0,.65,0)),fromLook:look.clone(),toLook:point.clone(),duration:clamp(camera.position.distanceTo(point)/17,1.25,2.7)};
 $('markers').hidden=true;
}
function moveFlight(t){const k=smooth(t);camera.position.copy(flight.from).lerp(flight.to,k);camera.lookAt(flight.fromLook.clone().lerp(flight.toLook,k));}
function showReader(){mode='reading';$('reader').hidden=false;const full=nextMessage();$('messageText').textContent='';let i=0;clearTimeout(textTimer);
 function tick(){if(mode!=='reading')return;$('messageText').textContent=full.slice(0,i);i+=2;if(i<=full.length+1)textTimer=setTimeout(tick,23);else $('messageText').textContent=full;}tick();
}
function closeReader(){
 if(mode!=='reading')return;clearTimeout(textTimer);$('reader').hidden=true;mode='destroy';stateAt=time;selected.base.copy(selected.obj.position);
 if(Math.random()<.5){selected.destroyKind='burst';explode(selected.obj.position,230);selected.obj.visible=false;}else selected.destroyKind='sink';
}
function beginReturn(){
 const old=selected;old.active=false;old.obj.visible=false;old.respawn=time+1.2;old.obj.scale.setScalar(1);old.obj.position.copy(old.base);
 flight={from:camera.position.clone(),to:orbitPosition(saved.radius,saved.yaw,saved.pitch),fromLook:old.base.clone(),toLook:look.clone(),duration:1.85};
 mode='return';stateAt=time;
}
function finishReturn(){yaw=targetYaw=saved.yaw;pitch=targetPitch=saved.pitch;radius=targetRadius=saved.radius;selected=null;mode='galaxy';$('markers').hidden=false;orbitCamera();}
function explode(pos,count,heartBurst=false){
 let p=[],c=[],s=[],velocity=[];const src=heartBurst?heart.userData.shape.geometry.attributes.position:null;
 for(let i=0;i<count;i++){let x=0,y=0,z=0;if(src){const k=i%src.count;x=src.getX(k);y=src.getY(k);z=src.getZ(k);}
 p.push(pos.x+x,pos.y+y,pos.z+z); const v=new THREE.Vector3(rand(-1,1),rand(-1,1),rand(-1,1)).normalize().multiplyScalar(rand(1.5,7));velocity.push(v);
 const color=new THREE.Color().setHSL(heartBurst?rand(.85,.99):rand(0,1),.9,.65);addColor(c,color);s.push(rand(.035,.095));}
 const o=pointCloud(p,c,s,1);scene.add(o);updateScales(o);bursts.push({o,velocity,life:0,duration:heartBurst?2.8:1.9});
}
function explodeHeart(e){explode(heart.position, touch?650:1200,true);e.active=false;heart.visible=false;e.respawn=time+3.6;}
function updateEffects(dt){
 for(let i=bursts.length-1;i>=0;i--){const b=bursts[i];b.life+=dt;const a=b.o.geometry.attributes.position;
 for(let j=0;j<a.count;j++){let v=b.velocity[j];a.setXYZ(j,a.getX(j)+v.x*dt,a.getY(j)+v.y*dt,a.getZ(j)+v.z*dt);v.multiplyScalar(Math.pow(.78,dt));}a.needsUpdate=true;b.o.material.uniforms.uOpacity.value=1-smooth(b.life/b.duration);
 if(b.life>=b.duration){scene.remove(b.o);b.o.geometry.dispose();b.o.material.dispose();bursts.splice(i,1);}}
}
function createMeteor(){
 const g=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3(-3,-1.2,.5)]);const m=new THREE.LineBasicMaterial({color:0xa0bcff,transparent:true,opacity:.5,blending:THREE.AdditiveBlending});const o=new THREE.Line(g,m);o.position.set(rand(-32,-20),rand(7,20),rand(-30,-6));scene.add(o);meteors.push({o,life:0});
}
function updateWorld(dt){
 disk.rotation.y+=dt*.11;disk.userData.gas.material.uniforms.uTime.value=time;
 pulses.forEach(p=>{const a=time*.35+p.offset;p.o.position.set(Math.cos(a)*p.r,.06,Math.sin(a)*p.r);p.o.material.opacity=.35+.4*Math.pow(.5+.5*Math.sin(time*2+p.offset),4);});
 heart.rotation.y=yaw+Math.sin(time*.55)*.27;heart.rotation.x=-pitch*.6;heart.rotation.z=Math.sin(time*.7)*.045;heart.scale.setScalar(1+.045*Math.sin(time*2.2));
 for(const e of markers){if(e.respawn&&time>=e.respawn){e.respawn=0;e.active=true;e.obj.visible=true;e.obj.scale.setScalar(1);if(e.type==='card'){const a=rand(0,TAU),r=rand(8.5,12);e.base.set(Math.cos(a)*r,rand(2,4.5),Math.sin(a)*r);}}
  if(e!==selected&&e.active){e.obj.position.copy(e.base);e.obj.position.y+=Math.sin(time*.8+e.phase)*.22;if(e.shape)e.shape.rotation.y+=dt*.8;}
 }
 if(Math.floor(time/5)!==Math.floor((time-dt)/5)&&mode==='galaxy')createMeteor();
 for(let i=meteors.length-1;i>=0;i--){let m=meteors[i];m.life+=dt;m.o.position.x+=dt*19;m.o.position.y+=dt*7.6;m.o.material.opacity=.65*Math.sin(Math.PI*clamp(m.life/3,0,1));if(m.life>=3){scene.remove(m.o);m.o.geometry.dispose();m.o.material.dispose();meteors.splice(i,1);}}
 updateEffects(dt);
}
function bindControls(){
 const cv=renderer.domElement, pts=new Map();let gesture=null;
 const pinch=()=>{const a=[...pts.values()];return Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y);};
 cv.addEventListener('pointerdown',e=>{if(mode!=='galaxy'||e.button>0)return;cv.setPointerCapture(e.pointerId);pts.set(e.pointerId,{x:e.clientX,y:e.clientY});gesture={moved:pts.size>1};resetInteraction();});
 cv.addEventListener('pointermove',e=>{if(mode!=='galaxy'||!pts.has(e.pointerId))return;const prev=pts.get(e.pointerId);const dx=e.clientX-prev.x,dy=e.clientY-prev.y;const d=pts.size===2?pinch():0;pts.set(e.pointerId,{x:e.clientX,y:e.clientY});if(Math.abs(dx)+Math.abs(dy)>1)gesture.moved=true;
 if(e.shiftKey&&pts.size===1){disk.rotation.y+=dx*.009;return;}
 if(pts.size===2){targetRadius=clamp(targetRadius*Math.exp((d-pinch())*.004),10,82);}else if(pts.size===1){targetYaw-=dx*.005;targetPitch=clamp(targetPitch+dy*.004,.16,.98);}
 });
 function end(e){
 if(!pts.has(e.pointerId))return;
 const tap=e.type==='pointerup'&&mode==='galaxy'&&pts.size===1&&!gesture?.moved;
 pts.delete(e.pointerId);
 if(tap){const v=new THREE.Vector3();let best=null,dist=Infinity;
 for(const entry of markers){if(!entry.active||entry.el.hidden)continue;entry.obj.getWorldPosition(v);v.project(camera);
 const d=Math.hypot((v.x*.5+.5)*innerWidth-e.clientX,(-v.y*.5+.5)*innerHeight-e.clientY);
 if(d<(entry.type==='heart'?52:25)&&d<dist){best=entry;dist=d;}}
 if(best)activate(best);}
}
 cv.addEventListener('pointerup',end);cv.addEventListener('pointercancel',end);cv.addEventListener('lostpointercapture',end);
 let trailTime=0;
 cv.addEventListener('pointermove',e=>{if(e.pointerType!=='mouse'||mode!=='galaxy'||reduced||e.buttons||performance.now()-trailTime<65)return;trailTime=performance.now();
 const spark=document.createElement('i');spark.className='cursor-spark';spark.style.left=e.clientX+'px';spark.style.top=e.clientY+'px';document.body.append(spark);setTimeout(()=>spark.remove(),650);});
 cv.addEventListener('wheel',e=>{if(mode!=='galaxy')return;e.preventDefault();targetRadius=clamp(targetRadius*Math.exp(e.deltaY*.001),10,82);resetInteraction();},{passive:false});
 $('reset').addEventListener('click',()=>{if(mode==='galaxy'){targetYaw=.13;targetPitch=.53;targetRadius=fitRadius();}});
 $('closeCard').addEventListener('click',closeReader);
 $('sound').addEventListener('click',()=>{if(!AUDIO_ENABLED){$('hint').textContent='Добавьте свои аудиофайлы в assets/audio и включите AUDIO_ENABLED в script.js.';$('hint').style.opacity=1;return;}muted=!muted;$('sound').setAttribute('aria-pressed',String(!muted));if(muted){$('musicAudio').pause();$('flightAudio').pause();}else if(mode==='galaxy'||mode==='reading')$('musicAudio').play().catch(()=>{});});
 document.addEventListener('keydown',e=>{if(mode==='reading'&&e.key==='Escape')closeReader();if(mode==='galaxy'){if(e.key==='ArrowLeft')targetYaw+=.15;if(e.key==='ArrowRight')targetYaw-=.15;if(e.key==='ArrowUp')targetPitch=clamp(targetPitch+.08,.16,.98);if(e.key==='ArrowDown')targetPitch=clamp(targetPitch-.08,.16,.98);}});
 cv.addEventListener('webglcontextlost',e=>{e.preventDefault();fail(new Error('Графический контекст потерян. Закройте лишние вкладки и перезагрузите страницу.'));});
}
function animate(now){
 if(mode==='error')return;
 const elapsed=Math.max(0,(now-last)/1000);const dt=Math.min(elapsed,.12);last=now;time+=Math.min(elapsed,.5);
 if(mode==='intro'){orbitCamera();camera.position.set(0,0,0);camera.lookAt(0,0,-1);disk.visible=false;heart.visible=false;for(const e of markers)e.obj.visible=false;renderer.render(scene,camera);}
 else if(mode==='tunnel'){
  const p=clamp((time-stateAt)/(reduced?2:5.2),0,1);camera.position.set(0,0,0);camera.lookAt(0,0,-1);updateTunnel(dt,p);$('veil').style.opacity=smooth((p-.75)/.25);renderer.render(tunnelScene,camera);
  if(p>=1){disk.visible=true;heart.visible=true;for(const e of markers)e.obj.visible=true;beginArrival();}
 }else{
  if(mode==='arrival'){const p=clamp((time-stateAt)/2.4,0,1);radius=lerp(fitRadius()*1.45,fitRadius(),smooth(p));orbitCamera();$('veil').style.opacity=1-smooth(p);if(p>=1)finishArrival();}
  if(mode==='galaxy'){const k=1-Math.exp(-dt*9);yaw=lerp(yaw,targetYaw,k);pitch=lerp(pitch,targetPitch,k);radius=lerp(radius,targetRadius,k);orbitCamera();}
  if(mode==='focus'){const p=clamp((time-stateAt)/flight.duration,0,1);moveFlight(p);if(p>=1)showReader();}
  if(mode==='destroy'){const p=clamp((time-stateAt)/1.05,0,1);if(selected.destroyKind==='sink'){const k=smooth(p),v=selected.base.clone();v.applyAxisAngle(new THREE.Vector3(0,1,0),k*3.8).multiplyScalar(1-k);selected.obj.position.copy(v);selected.obj.scale.setScalar(Math.max(.01,1-k));}if(p>=1)beginReturn();}
  if(mode==='return'){const p=clamp((time-stateAt)/flight.duration,0,1);moveFlight(p);if(p>=1)finishReturn();}
  if(AUDIO_ENABLED&&!$('flightAudio').paused&&mode==='arrival'){$('flightAudio').volume=Math.max(0,$('flightAudio').volume-dt*.2);if($('flightAudio').volume===0)$('flightAudio').pause();}
  updateWorld(dt);renderer.render(scene,camera);drawMarkers();
 }
 frame=requestAnimationFrame(animate);
}
try{
 if(AUDIO_ENABLED){$('flightAudio').src='./assets/audio/launch.mp3';$('musicAudio').src='./assets/audio/music.mp3';}
 scene=new THREE.Scene();scene.background=new THREE.Color(0x030207);tunnelScene=new THREE.Scene();tunnelScene.background=new THREE.Color(0x030207);camera=new THREE.PerspectiveCamera(52,1,.1,720);
 renderer=new THREE.WebGLRenderer({antialias:false,alpha:false,powerPreference:touch?'low-power':'default'});renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.setClearColor(0x030207);
 $('universe').append(renderer.domElement);glowTex=makeGlow();createStars();createDisk();createHeart();createObjects();resize();radius=targetRadius=fitRadius();bindControls();window.addEventListener('resize',resize);$('startButton').addEventListener('click',start);$('startButton').disabled=false;$('loading').textContent='';frame=requestAnimationFrame(animate);
}catch(err){console.error(err);fail(err);}
