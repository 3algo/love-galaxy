import * as THREE from "./assets/vendor/three.module.js";
const MUSIC_FILE = "./assets/audio/ambient.mp3";
const $ = (id) => document.getElementById(id),
  V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rand = (a, b) => a + Math.random() * (b - a),
  clamp = THREE.MathUtils.clamp,
  lerp = THREE.MathUtils.lerp,
  TAU = Math.PI * 2;
const smooth = (t) => {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
};
const touch =
    matchMedia("(pointer:coarse)").matches &&
    !matchMedia("(any-pointer:fine)").matches,
  reduced = matchMedia("(prefers-reduced-motion:reduce)").matches;
const CFG = {
  pixels: touch ? 480000 : 1900000,
  dpr: touch ? 1 : 1.4,
  stars: touch ? 5000 : 10800,
  tunnel: touch ? 420 : 900,
};
const palette = [0xff89cd, 0xd5b4ff, 0x96baff, 0xffe8ff, 0xb0e8ff];

let renderer,
  scene,
  tunnelScene,
  camera,
  sky,
  tunnelLines,
  audioCtx,
  frame,
  stateAt = 0,
  time = 0,
  last = performance.now(),
  mode = "intro",
  muted = false,
  duckVolume = 0,
  duckUntil = 0;
const skyObjects = new THREE.Group(),
  tunnelData = [];
function fail(e) {
  mode = "error";
  cancelAnimationFrame(frame);
  $("veil").style.opacity = 0;
  $("errorText").textContent = e?.message || String(e);
  $("error").hidden = false;
}
function color(hex, scale = 1) {
  return new THREE.Color(hex).multiplyScalar(scale);
}
function pushColor(c, x) {
  c.push(x.r, x.g, x.b);
}
const noiseGLSL = `
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}
float nz(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.)),f.x),f.y);}
float fb(vec2 p){return .53*nz(p)+.26*nz(p*2.03)+.13*nz(p*4.09)+.06*nz(p*8.17);}
`;
function pointCloud(p, c, s, opacity = 1, opts = {}) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("aColor", new THREE.Float32BufferAttribute(c, 3));
  g.setAttribute("aSize", new THREE.Float32BufferAttribute(s, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uScale: { value: 1 },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
      uSpin: { value: opts.spin || 0 },
      uCollapse: { value: 0 },
    },
    vertexShader: `attribute vec3 aColor;attribute float aSize;varying vec3 vColor;uniform float uScale,uTime,uSpin,uCollapse;
 void main(){vec3 p=position;float r=length(p.xz);float ang=uTime*uSpin/(.7+r*.055);mat2 rot=mat2(cos(ang),-sin(ang),sin(ang),cos(ang));p.xz=rot*p.xz;if(uCollapse>0.){
 float t=position.x*7.+position.z*3.;float f=.5+.5*fract(position.z*5.);
 vec3 shape=vec3(16.*pow(abs(sin(t)),3.)*sign(sin(t)),13.*cos(t)-5.*cos(2.*t)-2.*cos(3.*t)-cos(4.*t),position.y*6.);
 p=mix(p,vec3(0.,12.,0.)+.83*f*shape,uCollapse/.72);}vColor=aColor;vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp(aSize*uScale/max(1.,-mv.z),1.,${opts.soft ? "60." : "18."});}`,
    fragmentShader: `varying vec3 vColor;uniform float uOpacity;void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;float g=${opts.soft ? "exp(-r*r*4.)" : "exp(-r*r*6.)"}*(1.-smoothstep(.70,1.,r));gl_FragColor=vec4(vColor,g*uOpacity);}`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const out = new THREE.Points(g, m);
  out.frustumCulled = false;
  return out;
}
function scales(obj) {
  obj.traverse((o) => {
    if (o.material?.uniforms?.uScale)
      o.material.uniforms.uScale.value = renderer.domElement.height * 0.91;
  });
}
function resize() {
  const w = innerWidth,
    h = innerHeight;
  renderer.setPixelRatio(
    scaleBudget *
      Math.min(
        devicePixelRatio || 1,
        hd ? 2 : CFG.dpr,
        Math.sqrt((hd ? 3686400 : CFG.pixels) / (w * h)),
      ),
  );
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  dirty = true;
  painted = false;
  sizeWorld();
  scales(scene);
  scales(tunnelScene);
}
function createSky() {
  const p = [],
    c = [],
    s = [];
  for (let i = 0; i < CFG.stars; i++) {
    const a = rand(0, TAU),
      y = rand(-1, 1),
      r = rand(105, 430),
      k = Math.sqrt(1 - y * y);
    p.push(r * k * Math.cos(a), r * y, r * k * Math.sin(a));
    pushColor(c, color(palette[i % 5], rand(0.4, 1.6)));
    s.push(i % 31 === 0 ? rand(1.6, 3.2) : rand(0.45, 1.65));
  }
  skyObjects.add(pointCloud(p, c, s, 0.95));
  p.length = c.length = s.length = 0;
  for (let i = 0; i < 100; i++) {
    const v = V(rand(-1, 1), rand(-0.6, 0.6), rand(-1, 1))
      .normalize()
      .multiplyScalar(180);
    p.push(v.x, v.y, v.z);
    pushColor(c, color(i % 3 ? 0x92baff : 0xeeb2ff));
    s.push(rand(3, 8));
  }
  skyObjects.add(pointCloud(p, c, s, 0.26, { soft: true }));
  const g = new THREE.SphereGeometry(530, 40, 24);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader:
      "varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `varying vec3 vP;${noiseGLSL}void main(){vec3 d=normalize(vP);vec2 q=vec2(d.x+.48*d.z,d.y-.16*d.z);q=mat2(.89,.46,-.46,.89)*q;
 float n=fb(q*4.1+1.4),w=fb(q*13.+n*3.),l=fb(q*32.+w*2.);
 float v=n*.52+w*.32+l*.16;
 float b=exp(-abs(q.y+.32+n*.31)*5.0);
 float field=pow(max(0.,v-.25),2.)*(.40+2.4*b);
 vec3 col=vec3(.003,.004,.016)+field*mix(vec3(.10,.27,.70),vec3(.59,.13,.49),smoothstep(.3,.85,n))+
 vec3(.035,.06,.16)*b*w+vec3(.075,.05,.2)*pow(max(0.,v-.48),.75);
gl_FragColor=vec4(col,1.);}`,
  });
  sky = new THREE.Mesh(g, m);
  sky.renderOrder = -20;
  skyObjects.add(sky);
  // Distant tiny galaxies are separate flattened point systems in real space.
  for (let j = 0; j < 4; j++) {
    const pp = [],
      cc = [],
      ss = [];
    for (let i = 0; i < 240; i++) {
      const r = rand(0.1, 9),
        a = r * 0.47 + (i % 2) * Math.PI + rand(-0.36, 0.36);
      pp.push(r * Math.cos(a), r * Math.sin(a) * 0.5, rand(-0.15, 0.15));
      pushColor(cc, color(j % 2 ? 0xb39aff : 0x87b9ff, rand(0.35, 1)));
      ss.push(rand(0.22, 0.7));
    }
    const g = pointCloud(pp, cc, ss, 0.7);
    g.position.set(
      Math.cos(j * 1.7 + 0.7) * 210,
      rand(-70, 70),
      Math.sin(j * 1.7 + 0.7) * 210,
    );
    g.rotation.set(rand(-0.8, 0.8), rand(-0.7, 0.7), rand(-1, 1));
    skyObjects.add(g);
  }
  scene.add(skyObjects);
}
// Locked view. Coordinates are measured in units of the apparent shadow radius.
const space = new THREE.Scene(),
  fixed = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
fixed.position.z = 1;
const horizon = new THREE.ShaderMaterial({
  depthTest: false,
  depthWrite: false,
  uniforms: {
    skyTex: { value: null },
    high: { value: false },
    grainTex: { value: null },
    clock: { value: 0 },
    aspect: { value: 1 },
  },
  vertexShader: `varying vec2 screen;
    void main(){screen=vec2(uv.x,1.-uv.y);gl_Position=vec4(position.xy,0.,1.);}`,
  fragmentShader: `
 varying vec2 screen;
 uniform float clock,aspect; uniform bool high; uniform sampler2D skyTex,grainTex;
 float hash(vec2 p){
   vec3 a=fract(p.xyx*vec3(.1031,.1030,.0973));
   a+=dot(a,a.yzx+33.33);
   return fract((a.x+a.y)*a.z);
 }
 float n(vec2 p){
   vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
   return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
              mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
 }
 float fog(vec2 p){return .50*n(p)+.27*n(p*2.1)+.15*n(p*4.3)+.08*n(p*8.8);}
 float gauss(float x){return exp(-x*x);}
 float gas(vec2 p){
   float eddy=fog(p*vec2(.86,.32));
   float vein=fog(p*vec2(1.8,2.9)+eddy*2.6);
   float dust=n(p*vec2(4.,23.)+vein*3.);
   return .13+2.8*pow(.45*eddy+.42*vein+.13*dust,2.);
 }
 float stars(vec2 p){
   vec2 id=floor(p);
   float power=hash(id+6.);
   vec2 pt=fract(p)-.18-.64*vec2(hash(id),hash(id+1.34));
   float d=length(pt);
   return smoothstep(.94,1.,power)*(.27*gauss(d/.028)+.05*gauss(d/.09));
 }
 void main(){
   float portrait=1.-smoothstep(.55,1.75,aspect);
   vec2 center=vec2(.5);
   vec2 p=(screen-center)*vec2(aspect,1.)/min(.223,aspect*.261);
   float r=length(p), t=clock*.078;
   vec2 q=vec2(.941*p.x-.338*p.y,.338*p.x+.941*p.y);
   float x=q.x,y=q.y;
   float angle=atan(y,-x);
   float shade=smoothstep(.993,1.012,r);
   vec3 bg=vec3(.006,.012,.018)+vec3(.026,.069,.105)*fog(p*2.3)*gauss((p.y+.57)*1.35);
   bg+=vec3(.76,.85,1.)*(stars(p*17.)+stars(p*35.)*.45);
   if(high)bg=texture2D(skyTex,vec2(screen.x,1.-screen.y)).rgb;
   vec3 c=bg*shade;
   // Slowly shearing luminous material bends into a brighter upper and a compressed lower arc.
   float top=1.-smoothstep(-.32,.76,y);
   float flare=exp(-abs(y)*3.9)*smoothstep(.12,1.,-x);
   float band=r-1.19-.19*top-.49*flare;
   float thickness=.114+.10*top+.22*flare;
   float swirl=fog(vec2(y*4.+t,x*6.));
   float strand=gas(vec2((angle*.68+sin(angle)*.32)*4.+t,band*13.+swirl*.9));
   strand=mix(strand,1.,smoothstep(2.95,3.14,abs(angle)));
   if(high){
     float warp=texture2D(grainTex,vec2(angle*5.+t,band*48.+swirl*3.)/256.).r;
     float hair=texture2D(grainTex,vec2(angle*9.+t*2.,band*231.+warp*2.2+swirl*3.)/256.).r;
     strand*=mix(1.,.48+.55*warp+.55*hair,1.-smoothstep(2.7,3.1,abs(angle)));
     band+=.013*(warp-.5);
   }
   float ribbon=gauss(band/thickness);
   float glow=gauss(band/(thickness*2.2));
   float reflected=.46+.54*smoothstep(-1.,-.24,p.x);
   vec3 gold=vec3(1.,.385,.135),pearl=vec3(1.,.88,.62);
   c+=shade*(mix(gold,pearl,ribbon)*ribbon*4.8*(.55+strand*.52)
       +gold*glow*strand*.69+vec3(.95,.61,.43)*.44*gauss(band/.56));
   c+=vec3(1.,.93,.79)*reflected*(gauss((r-1.)/.009)*2.7+.75*gauss((r-1.)/.031));
   // Projected foreground flow. Its hot core narrows at the junction with the arc.
   float far=smoothstep(1.,4.1,-x);
   float v=y-.153-.04*max(0.,-x-1.)+.085*gauss((x+1.75)/.57);
   float w=max(.09,.185+.017*x+.028*far);
   float curls=fog(vec2(x*4.4-t*3.,v*9.));
   float stream=gas(vec2(x*2.8-t*2.5,(v+.025*sin(2.*x+t)+.04*curls)*15.));
   stream*=.35+1.27*curls;
   if(high){
     float k=x*5.-t*4.;
     float wisp=texture2D(grainTex,vec2(k,v*76.+curls*3.)/256.).r;
     float fibre=texture2D(grainTex,vec2(k*1.47,v*294.+curls*5.+wisp*2.)/256.).r;
     stream*=.33+.78*wisp+.61*fibre;
     v+=.02*(wisp-.5);
   }
   float hot=gauss(v/w);
   float fall=1.-smoothstep(1.16,3.64,-x);
   float diffuse=gauss((v-.105)/.25);
   vec3 plasma=mix(gold,pearl,hot*fall);
   c+=plasma*(hot*fall*fall*5.45*(.54+.60*stream)+diffuse*stream*(1.-far)*.70);
   c+=gold*gauss((v-.19)/.39)*stream*.35*(1.-smoothstep(1.6,4.5,-x));
   c+=vec3(1.,.70,.37)*gauss(v/.44)*fall*.51;
   c+=vec3(.32,.37,.435)*gauss((r-1.12)/.89)*(.5+.5*gauss((p.y+.33)/.95));
   c+=vec3(.25,.28,.355)*gauss((p.x-.46)/1.83)*gauss((p.y+.24)/.97);
   c+=vec3(.04,.095,.125)*gauss((p.x+1.56)/1.12)*gauss((p.y+.69)/1.26);
   if(high){
     c*=vec3(.86,.837,.83);
     gl_FragColor=vec4(c,1.);
     return;
   }
   vec3 result=1.-exp(-c);
   result+=.015*(hash(gl_FragCoord.xy)-.5);
   float arcMask=shade*glow*(1.-smoothstep(2.72,3.1,abs(angle)));
   float diskMask=fall*gauss(v/.35);
   gl_FragColor=vec4(result,.5+.5*(diskMask-arcMask));
 }`,
});
space.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), horizon));
// The fixed camera lets us cache the horizon, stars, glow and filament masks.
// Only local gas emission is animated. The underlying image stays in place.
let cache,
  dirty = true,
  painted = false,
  lastDraw = -Infinity;
const field = new THREE.Scene();
const samples = new Uint8Array(256 * 256);
let seed = 211;
for (let i = 0; i < samples.length; i++) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  samples[i] = seed >>> 24;
}
const turbulence = new THREE.DataTexture(samples, 256, 256, THREE.RedFormat);
turbulence.wrapS = turbulence.wrapT = THREE.RepeatWrapping;
turbulence.magFilter = turbulence.minFilter = THREE.LinearFilter;
turbulence.needsUpdate = true;
const emission = new THREE.ShaderMaterial({
  depthTest: false,
  depthWrite: false,
  uniforms: {
    base: { value: null },
    noiseMap: { value: turbulence },
    seconds: { value: 0 },
    aspect: { value: 1 },
  },
  vertexShader: `varying vec2 coord,plane;
 uniform float aspect;
 void main(){
   coord=uv;
   float k=1.-smoothstep(.55,1.75,aspect);
   vec2 center=vec2(.5);
   vec2 p=(vec2(uv.x,1.-uv.y)-center)*vec2(aspect,1.)/min(.223,aspect*.261);
   plane=vec2(.941*p.x-.338*p.y,.338*p.x+.941*p.y);
   gl_Position=vec4(position.xy,0.,1.);
 }`,
  fragmentShader: `varying vec2 coord,plane;
 uniform sampler2D base,noiseMap; uniform vec4 framing;
 uniform float seconds;
 float noiseAt(vec2 p){return texture2D(noiseMap,p/256.).r-.5;}
 void main(){
   vec2 shifted=(coord-.5-framing.xy)/framing.z+.5;float twist=smoothstep(1.3,8.,framing.z)*length(shifted-.5)*5.;shifted=mat2(cos(twist),sin(twist),-sin(twist),cos(twist))*(shifted-.5)+.5; vec4 raw=texture2D(base,shifted);
   float mask=raw.a*2.-1.;
   float x=plane.x, y=plane.y;
   float s=seconds*.19;
   vec2 disk=vec2(x*4.-s*2.,y*73.+.6*sin(x*2.-s));
   float angle=atan(y,-x);
   vec2 arc=vec2(angle*4.+s,length(plane)*64.);
   vec2 uv=mask<0.?arc:disk;
   float broad=noiseAt(uv*vec2(.58,.31));
   float fine=noiseAt(uv*vec2(2.,2.6)+vec2(s,broad*2.));
   float energy=abs(mask)*(.92*broad+.62*fine);
   vec3 rgb=raw.rgb;
   gl_FragColor=vec4((rgb+rgb*(1.-rgb)*energy)*framing.w*(1.-smoothstep(.458,.50,max(abs(shifted.x-.5),abs(shifted.y-.5)))),1.);
 }`,
});
field.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), emission));
// Static sky: integrate translucent dust along the view ray once per viewport.
const geometry = new THREE.PlaneGeometry(2, 2);
function pass(fragment, uniforms = {}) {
  const stage = new THREE.Scene();
  const material = new THREE.ShaderMaterial({
    uniforms,
    depthWrite: false,
    depthTest: false,
    vertexShader:
      "varying vec2 st;void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader: "varying vec2 st;\n" + fragment,
  });
  stage.add(new THREE.Mesh(geometry, material));
  return { stage, u: uniforms };
}
const backdrop = pass(
  `
 uniform float aspect;
 uniform sampler2D noiseTex;
 float rnd(vec2 p){vec3 h=fract(p.xyx*vec3(.1031,.103,.0973));h+=dot(h,h.yzx+33.33);return fract((h.x+h.y)*h.z);}
 float cloud(vec3 p){
   vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
   vec2 u=i.xy+vec2(31.,67.)*i.z+f.xy+.5;
   return mix(texture2D(noiseTex,u/256.).r,texture2D(noiseTex,(u+vec2(31.,67.))/256.).r,f.z);
 }
 float mist(vec3 p){
   float v=0.,w=.52;
   for(int i=0;i<5;i++){v+=w*cloud(p);p.xy=mat2(1.61,1.24,-1.24,1.61)*p.xy;p.z=p.z*2.04+3.;w*=.49;}
   return v;
 }
 vec3 sparks(vec2 p,float size){
   vec2 cell=floor(p),q=fract(p)-.2-.6*vec2(rnd(cell),rnd(cell+3.));
   float id=rnd(cell+29.);
   float width=max(.012*size,.5*length(fwidth(p)));
   float k=length(q)/width;
   vec3 tint=mix(vec3(.37,.62,1.),vec3(1.,.84,.64),rnd(cell-9.));
   return tint*smoothstep(.79,1.,id)*(exp(-k*k)*(.34+1.45*smoothstep(.975,1.,id))+.07*exp(-k*.48));
 }
 void main(){
   float f=1.-smoothstep(.55,1.75,aspect);
   vec2 center=vec2(.5);
   vec2 p=(vec2(st.x,1.-st.y)-center)*vec2(aspect,1.)/min(.223,aspect*.261);
   float r=max(.99,length(p));
   // Thin-lens approximation: contract radial coordinates near the photon ring.
   vec2 ray=p*(1.-.94/(r*r));
   vec3 color=vec3(.003,.006,.011);
   float optical=1.;
   float diagonal=ray.y+.58*ray.x+1.07;
   for(int i=0;i<10;i++){
     float z=float(i)*.16;
     vec3 pos=vec3(ray*(1.7+.12*z),z+5.);
     float curl=cloud(pos*1.4);
     float d=mist(pos*2.5+vec3(curl*2.,curl,0.));
     float a=max(0.,d-.39)*.28*exp(-abs(diagonal+.7*curl-.33+z*.21)*2.8);
     vec3 dust=mix(vec3(.09,.17,.37),vec3(.46,.21,.37),smoothstep(.36,.74,curl));
     color+=optical*a*dust;optical*=1.-a;
   }
   color+=optical*(sparks(ray*12.,1.45)+.62*sparks(ray*23.,1.9)+.36*sparks(ray*46.,2.));
   gl_FragColor=vec4(color,1.);
 }`,
  { aspect: { value: 1 }, noiseTex: { value: turbulence } },
);
const blur = pass(
  `
 uniform sampler2D src;uniform vec2 delta;uniform float start;
 void main(){
   vec3 s=texture2D(src,st).rgb*.227027;
   s+=(texture2D(src,st+1.3846*delta).rgb+texture2D(src,st-1.3846*delta).rgb)*.316216;
   s+=(texture2D(src,st+3.2308*delta).rgb+texture2D(src,st-3.2308*delta).rgb)*.07027;
   if(start>.5)s=max(s-.93,0.);
   gl_FragColor=vec4(s,1.);
 }`,
  {
    src: { value: null },
    delta: { value: new THREE.Vector2() },
    start: { value: 0 },
  },
);
const framing = { value: new THREE.Vector4(0, 0, 1, 1) };
const finish = pass(
  `
 uniform sampler2D src,halo,wide; uniform vec4 framing;
 void main(){
   vec2 uv=(st-.5-framing.xy)/framing.z+.5;float twist=smoothstep(1.3,8.,framing.z)*length(uv-.5)*5.;uv=mat2(cos(twist),sin(twist),-sin(twist),cos(twist))*(uv-.5)+.5;
 vec3 lum=texture2D(src,uv).rgb+.085*texture2D(halo,uv).rgb+.064*texture2D(wide,uv).rgb;
 float edge=max(abs(uv.x-.5),abs(uv.y-.5));
   float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))))-.5;
   gl_FragColor=vec4((1.-exp(-lum*framing.w)+grain*.012)*(1.-smoothstep(.458,.50,edge)),1.);
 }`,
  {
    framing,
    src: { value: null },
    halo: { value: null },
    wide: { value: null },
  },
);
emission.uniforms.framing = framing;
let targets = [],
  hd = false,
  capable = false,
  manual = false;
function target(i, w, h) {
  if (!targets[i])
    targets[i] = new THREE.WebGLRenderTarget(w, h, {
      depthBuffer: false,
      type: i === 0 ? THREE.UnsignedByteType : THREE.HalfFloatType,
    });
  else targets[i].setSize(w, h);
  return targets[i];
}
function releaseHD() {
  for (const buffer of targets) buffer.dispose();
  targets = [];
  horizon.uniforms.skyTex.value = null;
}
function selectQuality(value) {
  hd = value && capable;
  if (!hd) releaseHD();
  if (cache) {
    cache.dispose();
    cache = null;
  }
  $("quality").setAttribute("aria-pressed", String(hd));
  $("quality").textContent = hd ? "HD" : "ECO";
  slow = fast = 0;
  scaleBudget = 1;
  resize();
}
function drawCinema(now) {
  const w = renderer.domElement.width,
    h = renderer.domElement.height;
  if (dirty) {
    backdrop.u.aspect.value = camera.aspect;
    const skyMap = target(0, w, h);
    renderer.setRenderTarget(skyMap);
    renderer.render(backdrop.stage, fixed);
    horizon.uniforms.skyTex.value = skyMap.texture;
    dirty = false;
  }
  const hdr = target(1, w, h);
  horizon.uniforms.high.value = true;
  horizon.uniforms.clock.value = calm ? 0 : gasTime;
  horizon.uniforms.aspect.value = camera.aspect;
  renderer.setRenderTarget(hdr);
  renderer.render(space, fixed);
  let source = hdr;
  // Downsample before separable bloom to bound bandwidth at QHD.
  for (let i = 0; i < 4; i++) {
    const factor = i < 2 ? 4 : 16;
    const dest = target(2 + i, Math.ceil(w / factor), Math.ceil(h / factor));
    blur.u.delta.value.set(
      i % 2 ? 0 : 1 / dest.width,
      i % 2 ? 1 / dest.height : 0,
    );
    blur.u.src.value = source.texture;
    blur.u.start.value = i === 0 ? 1 : 0;
    renderer.setRenderTarget(dest);
    renderer.render(blur.stage, fixed);
    source = dest;
  }
  finish.u.src.value = hdr.texture;
  finish.u.halo.value = targets[3].texture;
  finish.u.wide.value = targets[5].texture;
  renderer.setRenderTarget(null);
  renderer.render(finish.stage, fixed);
}
function drawSpace(now) {
  if (hd) {
    drawCinema(now);
    return;
  }
  horizon.uniforms.high.value = false;

  if (dirty) {
    const w = renderer.domElement.width,
      h = renderer.domElement.height;
    if (!cache)
      cache = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
    else cache.setSize(w, h);
    horizon.uniforms.clock.value = 0;
    horizon.uniforms.aspect.value = camera.aspect;
    renderer.setRenderTarget(cache);
    renderer.render(space, fixed);
    renderer.setRenderTarget(null);
    emission.uniforms.base.value = cache.texture;
    emission.uniforms.aspect.value = camera.aspect;
    dirty = false;
  }
  lastDraw = now;
  emission.uniforms.seconds.value = calm ? 0 : gasTime;
  renderer.render(field, fixed);
}

function makeTunnel() {
  const count = CFG.tunnel,
    p = new Float32Array(count * 6),
    g = new THREE.BufferGeometry();
  g.setAttribute(
    "position",
    new THREE.BufferAttribute(p, 3).setUsage(THREE.DynamicDrawUsage),
  );
  const colors = [];
  for (let i = 0; i < count; i++) {
    tunnelData.push({
      a: rand(0, TAU),
      r: rand(1.1, 20),
      z: rand(-145, -2),
      l: rand(0.6, 5),
    });
    const col = color(palette[i % 5]);
    pushColor(colors, col);
    pushColor(colors, col.clone().multiplyScalar(0.05));
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  tunnelLines = new THREE.LineSegments(
    g,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  tunnelLines.frustumCulled = false;
  tunnelScene.add(tunnelLines);
}
function updateTunnel(dt, p) {
  const a = tunnelLines.geometry.attributes.position,
    speed = lerp(20, 125, Math.sin(Math.PI * p)) * (reduced ? 0.4 : 1);
  tunnelLines.material.opacity = 1 - smooth((p - 0.68) / 0.32);
  tunnelData.forEach((d, i) => {
    d.z += dt * speed;
    if (d.z > -0.7) d.z -= 145;
    const a0 = d.a + time * 0.1,
      x = Math.cos(a0) * d.r,
      y = Math.sin(a0) * d.r;
    a.setXYZ(i * 2, x, y, d.z);
    a.setXYZ(i * 2 + 1, x, y, d.z - (d.l * speed) / 25);
  });
  a.needsUpdate = true;
}
const soundBuffers = {};
function initAudio() {
  if (audioCtx) return;
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    audioCtx.resume().catch(() => {});
    for (const name of ["comet", "open", "sink", "burst"])
      fetch("./assets/audio/" + name + ".mp3")
        .then((r) => {
          if (!r.ok) throw Error();
          return r.arrayBuffer();
        })
        .then((b) => audioCtx.decodeAudioData(b))
        .then(
          (b) => (
            (soundBuffers[name] = b),
            name === "comet" && mode === "tunnel" && sfx("comet")
          ),
        )
        .catch(() => {});
  } catch {}
}
function sfx(name) {
  duckVolume = name === "burst" ? 0.12 : 0.15;
  duckUntil = time + 2.6;
  if (muted || !audioCtx || !soundBuffers[name]) return;
  try {
    const s = audioCtx.createBufferSource(),
      g = audioCtx.createGain();
    s.buffer = soundBuffers[name];
    g.gain.value = 0.23;
    s.connect(g).connect(audioCtx.destination);
    s.start();
  } catch {}
}
function audioUpdate(dt) {
  const a = $("musicAudio");
  let goal = selected ? 0.09 : time < duckUntil ? duckVolume : 0.2;
  if (muted) goal = 0;
  a.volume = lerp(a.volume, goal, 1 - Math.exp(-dt * 2.4));
}
function start() {
  if (mode !== "intro") return;
  initAudio();
  const a = $("musicAudio");
  a.src = MUSIC_FILE;
  a.volume = 0;
  a.play().catch(() => {});
  makeTunnel();
  mode = "tunnel";
  stateAt = time;
  $("intro").classList.add("leaving");
  $("startButton").disabled = true;
  setTimeout(() => ($("intro").hidden = true), 850);
}
$("sound").onclick = () => {
  muted = !muted;
  $("musicAudio").muted = muted;
  if (muted) audioCtx?.suspend().catch(() => {});
  $("sound").setAttribute("aria-pressed", String(!muted));
  $("sound").textContent = muted ? "♪" : "♫";
  if (!muted) {
    initAudio();
    audioCtx?.resume().catch(() => {});
    $("musicAudio")
      .play()
      .catch(() => {});
  }
};
let scaleBudget = 1,
  slow = 0,
  fast = 0;
document.addEventListener("visibilitychange", () => {
  last = performance.now();
  if (document.hidden) {
    $("musicAudio").pause();
    audioCtx?.suspend().catch(() => {});
  } else if (!muted && mode !== "intro") {
    $("musicAudio")
      .play()
      .catch(() => {});
    audioCtx?.resume().catch(() => {});
  }
});
// Adventure clock and camera
let phase = "roam",
  since = 0,
  selected = null,
  calm = reduced,
  gasTime = 0,
  startWorld = null;
const fx = $("dust"),
  pen = fx.getContext("2d"),
  pointer = { x: -500, y: -500, active: false },
  gaze = { x: 0, y: 0 };
const actors = new THREE.Scene(),
  lens = new THREE.PerspectiveCamera(50, 1, 0.1, 180);
let W,
  H,
  D,
  CX,
  CY,
  zoom = 1,
  warp = 0,
  darkness = 0,
  spinRate = 1;
const progress = new Set(),
  slots = [],
  motes = [],
  starscape = [];
function sizeWorld() {
  W = innerWidth;
  H = innerHeight;
  D = Math.min(W, H);
  const ratio = Math.min(1.4, devicePixelRatio, Math.sqrt(3000000 / (W * H)));
  fx.width = W * ratio;
  fx.height = H * ratio;
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  lens.aspect = W / H;
  lens.updateProjectionMatrix();
}
function setup() {
  sizeWorld();
  window.addEventListener("pointermove", (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.active = true;
  });
  const reset = () => {
    pointer.active = false;
    pointer.x = pointer.y = -500;
  };
  document.documentElement.onpointerleave = reset;
  window.addEventListener("blur", reset);
  window.addEventListener("pointercancel",reset);
  window.addEventListener("pointerdown",e=>{pointer.active=true;pointer.x=e.clientX;pointer.y=e.clientY});
  window.addEventListener("pointerup", (e) => {
    if (e.pointerType !== "mouse") reset();
  });
  const quiet = () => {
    document.body.classList.toggle("quiet", calm);
    $("quiet").setAttribute("aria-pressed", String(calm));
    $("quiet").title = calm
      ? "Вернуть движение"
      : "Уменьшить движение и вспышки";
  };
  $("quiet").onclick = () => {
    calm = !calm;
    quiet();
  };
  quiet();
  for (let i = 0; i < (touch ? 420 : 1150); i++)
    motes.push({
      a: rand(0, TAU),
      r: rand(0.32, 1.13),
      dy: rand(-0.06, 0.06),
      x: 0,
      y: 0,
      s: rand(0.3, 1.3),
      disk: i % 3 !== 0,
    });
  for (let i = 0; i < 420; i++)
    starscape.push({
      x: Math.random(),
      y: Math.random(),
      s: rand(0.2, 1),
      a: rand(0, TAU),
    });
  if (typeof prepareActors === "function") prepareActors();
}
function change(state) {
  phase = state;
  since = time;
}
function cam(dt) {
  const on = phase === "roam" && pointer.active && !calm,
    k = 1 - Math.exp(-dt * 4);
  gaze.x = lerp(
    gaze.x,
    on ? (clamp((pointer.x * 2) / W - 1, -1, 1) * Math.PI) / 60 : 0,
    k,
  );
  gaze.y = lerp(
    gaze.y,
    on ? (clamp((pointer.y * 2) / H - 1, -1, 1) * Math.PI) / 90 : 0,
    k,
  );
  lens.rotation.set(-gaze.y, -gaze.x, 0, "YXZ");
  const shift = (H * 0.5) / Math.tan((25 * Math.PI) / 180);
  CX = W / 2 - shift * Math.tan(gaze.x);
  CY = H / 2 - shift * Math.tan(gaze.y);
  framing.value.set(
    CX / W - 0.5,
    0.5 - CY / H,
    zoom * 1.24,
    1 + Math.max(0, 1 - zoom) * 1.6,
  );
}
function halo(x, y, r, c, a) {
  if (r <= 0 || a <= 0) return;
  const g = pen.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, c);
  g.addColorStop(1, c + "00");
  pen.globalAlpha = clamp(a, 0, 1);
  pen.fillStyle = g;
  pen.fillRect(x - r, y - r, 2 * r, 2 * r);
}
function dot(x, y, r, c, a) {
  pen.globalAlpha = clamp(a, 0, 1);
  pen.fillStyle = c;
  pen.fillRect(x - r * 0.5, y - r * 0.5, r, r);
}
function line(x, y, x1, y1, w, c, a) {
  pen.globalAlpha = clamp(a, 0, 1);
  pen.lineWidth = w;
  pen.strokeStyle = c;
  pen.beginPath();
  pen.moveTo(x, y);
  pen.lineTo(x1, y1);
  pen.stroke();
}
function dust(dt) {
  for (const p of starscape) {
    const x = p.x * W + (CX - W / 2) * p.s * 0.33,
      y = p.y * H + (CY - H / 2) * p.s * 0.33;
    if (Math.hypot(x - CX, y - CY) < D * 0.27 * zoom && phase !== "dive")
      continue;
    const bright = (phase==="heart"?smooth((time-since)/1.35):1)*p.s * (0.44 + 0.26 * Math.sin(p.a + time * 0.85));
    if (warp > 0.01)
      line(
        x,
        y,
        x + (x - CX) * warp * p.s,
        y + (y - CY) * warp * p.s,
        p.s,
        "#bad8ff",
        bright,
      );
    else dot(x, y, 0.5 + p.s, "#c3daff", bright);
  }
  if (zoom < 0.25 || phase === "heart") return;
  const R = Math.min(H * 0.274, W * 0.325) * zoom;
  for (const p of motes) {
    p.a += (dt * (p.disk ? 0.12 : 0.056) * spinRate) / (0.4 + p.r);
    p.r -= (dt * 0.016 * spinRate) / (0.2 + p.r);
    if (p.r < 0.29) p.r = 1.13;
    const u = Math.cos(p.a) * p.r * 3.42,
      v = Math.sin(p.a) * p.r * (p.disk ? 0.29 : 1.71) + p.dy;
    const x = CX + R * (0.941 * u + 0.338 * v),
      y = CY + R * (0.941 * v - 0.338 * u);
    const dx = x - pointer.x,
      dy = y - pointer.y,
      d = Math.hypot(dx, dy) || 1;
    const force = pointer.active
      ? Math.max(0, 1 - d / 85) ** 2 * (p.disk ? 42 : 96)
      : 0;
    const k = 1 - Math.exp(-dt * (force ? 13 : 3.6));
    p.x = lerp(p.x, ((dx - 0.12 * dy) * force) / d, k);
    p.y = lerp(p.y, ((dy + 0.12 * dx) * force) / d, k);
    let alpha = smooth((1.13 - p.r) * 9) * smooth((p.r - 0.29) * 12);
    if (Math.hypot(u, v) < 1 && v < 0) alpha = 0;
    dot(x + p.x, y + p.y, p.s, p.disk ? "#ffdaaf" : "#bccdff", alpha * 0.67);
  }
}
function journey(now, dt) {
  if (startWorld === null) {
    startWorld = time;
    since = time;
  }
  const step = calm ? dt * 0.36 : dt;
  if (typeof finale === "function") finale(time - since, dt);
  gasTime += dt * spinRate;
  cam(dt);
  if (phase === "heart") {
    renderer.setRenderTarget(null);
    renderer.setClearColor(0x03020a);
    renderer.clear();
  } else drawSpace(now);
  pen.clearRect(0, 0, W, H);
  pen.globalCompositeOperation = "lighter";
  dust(step);
  if (typeof comets === "function") comets(step);
  if (typeof updateActors === "function") updateActors(dt);
  if (typeof renderFinal === "function") renderFinal(time - since);
  pen.globalAlpha = 1;
}

// Bounded flight paths and sparks
const trails = [],
  fireworks = [],
  spectrum = ["#ffb89d", "#98e7ff", "#ee9aff", "#ffe091", "#80f1df", "#b2a7ff"];
let cosmos = 0,
  nextFly = 0,
  nextPair = 6,
  pairID = 0,
  collisions = 0;
function launch(side, life, goal, group = 0) {
  const x = side ? 1.15 : -0.15,
    y = rand(-0.1, 1.1);
  trails.push({
    x,
    y,
    start: cosmos,
    life,
    goal,
    group,
    arc: rand(-0.22, 0.22),
    size: rand(1.6, 3.4),
    color: spectrum[++pairID % 6],
  });
}
function path(c, t) {
  const u = t * (0.76 + 0.24 * t),
    bend = u * (1 - u);
  return [
    (lerp(c.x, c.goal[0], u) + (0.5 - c.x) * bend * 0.23) * W,
    (lerp(c.y, c.goal[1], u) + bend * (c.arc * 3 + 0.5 - c.y)) * H,
  ];
}
function explode(x, y, colors, kind = "burst", count = 145) {
  if (fireworks.length >= 9) fireworks.shift();
  fireworks.push({
    x,
    y,
    kind,
    at: time,
    colors,
    points: Array.from({ length: count }, (_, i) => ({
      a: rand(0, TAU),
      r: rand(0.1, 1),
      z: rand(0.24, 1),
      lag: Math.random() * 0.28,
      c: colors[i % colors.length],
    })),
  });
}
function wave(x, y, r, color, a) {
  pen.beginPath();
  pen.globalAlpha = clamp(a, 0, 1);
  pen.strokeStyle = color;
  pen.lineWidth = 1.3;
  pen.arc(x, y, r, 0, TAU);
  pen.stroke();
}
function comets(dt) {
  cosmos += dt;
  if (!["approach", "question", "letter", "dive", "heart"].includes(phase)) {
    if (cosmos >= nextFly && trails.length < 5) {
      const side = Math.random() < 0.5;
      launch(side, rand(17, 23), [side ? -0.13 : 1.13, rand(0.03, 0.97)]);
      nextFly = cosmos + rand(4, 7);
    }
    if (cosmos >= nextPair && trails.length <= 5) {
      const end = [rand(0.12, 0.88), Math.random() < 0.5 ? 0.2 : 0.8];
      launch(false, 10, end, nextPair);
      launch(true, 10, end, nextPair);
      nextPair = cosmos + rand(17, 25);
    }
  }
  for (let i = trails.length - 1; i >= 0; i--) {
    const c = trails[i],
      t = (cosmos - c.start) / c.life,
      [x, y] = path(c, t);
    if (t >= 1) {
      const other = trails.find(
        (b) => c.group && b !== c && b.group === c.group,
      );
      if (other) {
        collisions++;
        explode(x, y, [c.color, other.color, "#fff1df"]);
        if (!selected) sfx("burst");
      }
      trails.splice(i, 1);
      continue;
    }
    let [a, b] = [x, y];
    for (let j = 1; j <= 24; j++) {
      const [u, v] = path(c, t - j * 0.004);
      line(
        a,
        b,
        u,
        v,
        c.size * (1 - j / 26),
        c.color,
        0.57 * (1 - j / 25) ** 2,
      );
      a = u;
      b = v;
    }
    halo(x, y, c.size * 6, c.color, 0.48);
    halo(x, y, c.size * 1.5, "#ffffff", 1);
  }
  for (let i = fireworks.length - 1; i >= 0; i--) {
    const f = fireworks[i],
      q = (time - f.at) / 4;
    if (q >= 1) {
      fireworks.splice(i, 1);
      continue;
    }
    {
      halo(
        f.x,
        f.y,
        D * 0.12,
        f.colors[0],
        (calm ? 0.1 : 0.42) * Math.exp(-14 * q),
      );
      wave(f.x, f.y, D * 0.24 * Math.sqrt(q), f.colors[0], 0.48 * (1 - q) ** 5);
    }
    for (const p of f.points) {
      const u = clamp((q - p.lag * 0.45) / 0.87, 0, 1),
        k = smooth((u - 0.55) / 0.45);
      const angle = p.a + u * 0.42,
        r =
          0.18 *
          D *
          p.r *
          (1 - (1 - u) ** 5) *
          (1 - k);
      const a = 1.2 * k,
        dx = f.x - CX,
        dy = f.y - CY;
      const x =
          CX +
          (dx * Math.cos(a) - dy * Math.sin(a)) * (1 - k) +
          r * Math.cos(angle),
        y =
          CY +
          (dx * Math.sin(a) + dy * Math.cos(a)) * (1 - k) +
          r * Math.sin(angle) * p.z;
      const l = 16 * (1 - u) ** 4;
      line(
        x,
        y,
        x + l * Math.cos(angle),
        y + l * Math.sin(angle),
        1.3,
        p.c,
        (1 - u) * 0.8,
      );
      dot(x, y, 2 * p.z, p.c, 1 - u);
    }
  }
}

// Planet surfaces in object space. Continuous noise replaces fixed-resolution maps.
const orbGeo = new THREE.SphereGeometry(1, 96, 64);
function planet(id) {
  const g = new THREE.Group();
  const shades = [
    ["#052468", "#66b675"],
    ["#612718", "#ef996a"],
    ["#501789", "#df94ff"],
    ["#1a658a", "#ccf6ff"],
    ["#095051", "#6ef6bd"],
    ["#ab5317", "#fff0a3"],
  ][id];
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      sea: { value: color(shades[0]) },
      land: { value: color(shades[1]) },
      kind: { value: id },
      sun: { value: V(1, 1, 0.45) },
      tick: { value: 0 },
      mapN: { value: turbulence },
    },
    vertexShader: `varying vec3 local,N;void main(){local=position;N=normalMatrix*normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec3 local,N; uniform sampler2D mapN; uniform vec3 sea,land,sun; uniform float kind,tick;
 float n(vec3 p){vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); vec2 q=i.xy+f.xy+i.z*vec2(37.,17.)+.5;return mix(texture2D(mapN,q/256.).r,texture2D(mapN,(q+vec2(37.,17.))/256.).r,f.z);}
 float fbm(vec3 p){float v=0.,a=.52;for(int j=0;j<7;j++){v+=a*n(p);p=p*2.04+8.7;a*=.51;}return v;}
 void main(){vec3 p=normalize(local),norm=normalize(N);
 float u=fbm(3.*p+kind*7.), h=fbm(p*7.+u*1.6);
 float band=sin(p.y*66.+h*6.+u*4.);
 float f=smoothstep(.32,.72,u*.68+h*.32);
 vec3 c=mix(sea,land,f);
 if(kind<.5){c=mix(sea*(.5+h),mix(land,vec3(.63,.45,.18),h),smoothstep(.51,.54,u*.7+h*.3));c+=.7*smoothstep(.82,.97,abs(p.y)+h*.11);}
 else if(kind<1.5){float pit=n(p*22.);c*=.65+h*.65+.22*smoothstep(.73,.8,pit)-.46*smoothstep(.8,.87,pit);}
 else if(kind==3.)c+=.53*pow(1.-abs(2.*h-1.),24.);
 else c*=.92+.18*band+.12*sin(p.y*150.+7.*u);
 float cloud=fbm(p*5.+vec3(tick*.03,u,0.));
 c=mix(c,vec3(1.),smoothstep(.49,.75,cloud)*(kind==0.?.85:.26));
 float l=dot(norm,normalize(sun));float rim=pow(1.-abs(norm.z),3.);
 c*=.052+.96*max(l,0.);c+=rim*(.15+max(0.,l)*.75)*mix(land,vec3(.4,.66,1.),.45);
 if(kind==0.)c+=vec3(1.,.53,.09)*smoothstep(.81,.95,n(p*160.))*smoothstep(.52,.6,u)*(1.-smoothstep(-.32,0.,l));
 gl_FragColor=vec4(sqrt(max(c,0.)),1.);}`,
  });
  const body = new THREE.Mesh(orbGeo, mat);
  g.add(body);
  if (id === 4 || id === 5) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.25, id === 4 ? 1.95 : 1.53, 128, 28),
      new THREE.ShaderMaterial({
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        vertexShader:
          "varying float r;void main(){r=length(position.xy);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
        fragmentShader:
          "varying float r;void main(){gl_FragColor=vec4(.96,.86,.68,(.38+.24*sin(r*130.)+.13*sin(r*49.))*smoothstep(.0,.04,abs(r-1.44)));}",
      }),
    );
    ring.rotation.set(1.21, 0.28, -0.3);
    g.add(ring);
  }
  return g;
}
const stones = [];
function prepareActors() {
  actors.add(new THREE.HemisphereLight(0xf2ecff, 0x433c5c, 1.6));
  const light = new THREE.DirectionalLight(0xffedc4, 2.8);
  light.position.set(-3, 2, 4);
  actors.add(light);
  for (let i = 0; i < 12; i++) {
    const o = new THREE.Mesh(
      new THREE.DodecahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: 0x675e60, flatShading: true }),
    );
    actors.add(o);
    stones.push({ o, r: rand(0.22, 1.15), a: rand(0, TAU), z: rand(10, 19) });
  }
  if (typeof initStory === "function") initStory();
}
function worldPos(x, y, d) {
  const scale = (2 * d * Math.tan((25 * Math.PI) / 180)) / H;
  return V((x - W / 2) * scale, (H / 2 - y) * scale, -d);
}
function updateActors(dt) {
  for (const b of stones) {
    b.r -= (dt * 0.013) / (b.r + 0.2);
    if (b.r < 0.2) b.r = 1.15;
    b.a += (dt * 0.07) / b.r;
    b.o.rotation.x += dt * 0.13;
    const u = D * b.r * Math.cos(b.a);
    b.o.position.copy(
      worldPos(
        W * 0.5 + u,
        H * 0.5 - u * 0.36 + Math.sin(b.a) * D * 0.25 * b.r,
        b.z,
      ),
    );
    b.o.scale.setScalar(
      0.073 * (D / H) * smooth((b.r - 0.2) * 8) * smooth((1.15 - b.r) * 9),
    );
    b.o.visible = phase === "roam" || phase === "focus" || phase === "reading";
  }
  if (typeof stageStory === "function") stageStory(dt);
  renderer.autoClear = false;
  renderer.clearDepth();
  renderer.render(actors, lens);
  renderer.autoClear = true;
}
function part(parent, geo, tint, x, y, z, lit = false) {
  const m = new THREE.Mesh(
    geo,
    lit
      ? new THREE.MeshBasicMaterial({ color: tint })
      : new THREE.MeshStandardMaterial({
          color: tint,
          roughness: 0.34,
          metalness: 0.25,
          flatShading: true,
        }),
  );
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
// Local coordinates: nose along +X, dorsal side along +Z.
function skiff(g,kind,tint){
  const hull=new THREE.Group();
  g.add(hull);
  const gold=kind==="mail", dart=kind==="quiz", wide=kind==="story";
  const pearl=gold?"#ffcc73":"#e2ebff", dark="#15233e", alloy="#677ca2";
  const accent=new THREE.Color(tint);
  function plate(rows,color,lit=false,side=1){
    const pos=[],idx=[];
    for(const [x,y,w,z,h] of rows){
      for(const [u,v] of [[-1,0],[-.48,.88],[.10,1],[.72,.60],[1,0],[.5,-.6],[-.65,-.5]])
        pos.push(x,side*(y+u*w),z+v*h);
      const n=pos.length/3-7;
      if(n)for(let j=0;j<7;j++){
        const a=n+j,b=n+(j+1)%7;
        idx.push(a-7,b-7,a,a,b-7,b);
      }
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
    geo.setIndex(idx);
    const mat=lit?new THREE.MeshBasicMaterial({color}):new THREE.MeshStandardMaterial({
      color,flatShading:true,metalness:.32,roughness:.28,emissive:color,emissiveIntensity:.16});
    mat.side=THREE.DoubleSide;
    const m=new THREE.Mesh(geo,mat);hull.add(m);
  }
  const nose=dart?1.55:1.36;
  plate([[-1,0,.12,0,.1],[-.67,0,.32,0,.27],[.1,0,.33,0,.3],[nose,0,.008,0,.01]],dark);
  plate([[-.87,0,.17,.12,.1],[-.3,0,.30,.15,.21],[.45,0,.24,.12,.15],[nose,0,.006,.02,.01]],pearl);
  plate([[-.21,0,.005,.36,.01],[.14,0,.192,.306,.125],[.46,0,.155,.247,.1],[.85,0,0,.186,0]],"#074276");
  plate([[-.1,.04,.005,.39,.01],[.14,.05,.043,.429,.01],[.64,.03,.002,.274,0]],"#a4faff",true);
  const engines=[];
  for(const i of [-1,1]){
    const span=wide?1.19:dart?.84:1.04,tip=wide?-1.14:dart?-.98:-.55;
    plate([[-.96,.55,.05,0,.02],[-.58,.5,.47,0,.09],[.08,.34,.27,.04,.095],[.86,.09,.02,.05,.01]],alloy,false,i);
    plate([[tip,span,.005,.19,0],[-.48,.74,.31,.08,.095],[.03,.53,.19,.09,.11],[.69,.18,.01,.08,0]],pearl,false,i);
    plate([[tip,span,.006,.205,0],[-.46,.88,.052,.18,.014],[.54,.28,.005,.12,0]],accent,true,i);
    plate([[-1,.52,.16,.095,.14],[-.55,.52,.195,.1,.19],[.54,.22,.012,.09,.01]],dark,false,i);
    plate([[-.91,.52,.135,.147,.082],[-.54,.52,.154,.16,.145],[.43,.26,.006,.125,.01]],pearl,false,i);
    plate([[-.97,.52,.043,.23,.01],[-.52,.52,.053,.304,.01],[.24,.32,0,.177,0]],accent,true,i);
    plate([[-1,.51,.035,.22,.02],[-.83,.52,.047,.48,.045],[-.39,.52,.02,.275,0]],alloy,false,i);
    const jet=new THREE.Mesh(new THREE.PlaneGeometry(1.42,.74),new THREE.ShaderMaterial({
      transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,
      uniforms:{ink:{value:accent},power:{value:1}},
      vertexShader:'varying vec2 v; void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:`varying vec2 v;uniform vec3 ink;uniform float power;
      void main(){float x=abs(v.x-.81), y=abs(v.y-.5);
      float a=exp(-x*4.6-y*y*22.)+1.6*exp(-x*2.7-y*27.);
      gl_FragColor=vec4((ink*a+vec3(.84,.95,1.)*pow(a*.5,3.))*power*smoothstep(0.,.28,v.x)*(1.-smoothstep(.82,1.,v.x)),1.);}`
    }));
    jet.position.set(-1.42,i*.52,.21);hull.add(jet);engines.push(jet);
  }
  g.userData.fly=(a,dir,e)=>{
    g.rotation.set(0,0,(dir>0?Math.PI:0)+.19+.09*Math.sin(a)+e*e*Math.PI);
    hull.rotation.x=(dir>0?-1:1)*(.48+.16*Math.sin(a*1.8));
    for(const m of engines)m.material.uniforms.power.value=1+.12*Math.sin(time*13)+e*2;
  };
}

// Staggered crowns, girdles and pavilions. Facet normals drive moving internal reflections.
function jewel(g,id,tint){
  const cut=id-6;
  const profile=[
   [[-1.18,0],[-.46,.53],[.22,.64],[.74,.49],[1.21,0]],
   [[-1.06,0],[.23,.86],[.36,.86],[.72,.48],[.74,0]],
   [[-1.26,0],[-.58,.48],[.54,.51],[1.28,0]]
  ][cut];
  const clock={value:0}, chips=[];
  function stone(rows,n,scale){
    const geo=new THREE.BufferGeometry(),points=[],index=[];
    rows.forEach(([y,r],j)=>{
      for(let k=0;k<n;k++){
        const angle=TAU*(k+(j%2)*.44)/n;
        points.push(r*Math.cos(angle),y,r*Math.sin(angle));
        if(j){const a=j*n+k,b=j*n+(k+1)%n;index.push(a-n,a,b,b,b-n,a-n);}
      }
    });
    geo.setAttribute("position",new THREE.Float32BufferAttribute(points,3));
    geo.setIndex(index);
    const mat=new THREE.ShaderMaterial({
      uniforms:{tone:{value:new THREE.Color(tint)},tick:clock},
      vertexShader:`varying vec3 p,q;void main(){p=position;vec4 v=modelViewMatrix*vec4(position,1.);
        q=v.xyz;gl_Position=projectionMatrix*v;}`,
      fragmentShader:`varying vec3 p,q; uniform vec3 tone;uniform float tick;
      void main(){
        vec3 n=normalize(cross(dFdx(q),dFdy(q))),eye=normalize(-q);
        vec3 r=reflect(-eye,n);
        float rim=pow(1.-max(dot(eye,n),0.),2.);
        float band=dot(r,vec3(.52,.83,-.38))+.16*sin(tick);
        float cut=abs(fract(dot(p,vec3(.83,.47,.64))+band)*2.-1.);
        float shine=pow(max(0.,1.-abs(band-.32)),14.);
        float core=exp(-3.*length(p.xy+vec2(.24*r.x,.36*r.y)));
        vec3 base=pow(tone,vec3(2.1))*.23+vec3(.028,.012,.13);
        vec3 c=mix(base,sqrt(tone),.06+.46*cut+.26*r.y+.21*band);
        float blaze=abs(fract(dot(p,vec3(1.45,-.52,.6))+.63*band)-.5);
        c+=sqrt(tone)*(.18*smoothstep(.34,.5,blaze)+.34*pow(2.*blaze,34.));
        c+=tone*(core*1.8+rim*.65)+vec3(.82,.97,1.)*(shine+.22*pow(cut,8.)+.58*rim);
        gl_FragColor=vec4(c,1.);}`
    });
    const m=new THREE.Mesh(geo,mat);m.scale.setScalar(scale);g.add(m);
    m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo,8),
      new THREE.LineBasicMaterial({color:"#f3faff",transparent:true,opacity:scale===1?.39:.6})));
    return m;
  }
  const center=stone(profile,[6,9,5][cut],1);
  center.rotation.z=[-.13,.08,.18][cut];
  for(let i=0;i<4;i++)chips.push(stone([[-1,0],[.08,.54],[1,0]],5,i%2?.115:.19));
  g.userData.turn=(a,focus)=>{
    clock.value=a;
    center.rotation.y=a*.47;center.rotation.x=.18*Math.sin(a*.73)+.13;
    chips.forEach((m,j)=>{
      const u=a*.54+j*Math.PI*.5,rad=1.01+focus*.29;
      m.position.set(rad*Math.cos(u),.59*Math.sin(u)+.36*Math.cos(u),.81*Math.sin(u));
      m.rotation.set(.27*Math.cos(u),a+j,-.4*Math.cos(u));
    });
  };
}

function relic(kind, id, tint) {
  const g = new THREE.Group();
  if (kind === "gem") {
    jewel(g,id,tint);
  } else if (kind === "star") {
    part(g, new THREE.IcosahedronGeometry(0.38, 2), "white", 0, 0, 0, true);
    const count = 4 + (id % 3);
    for (let i = 0; i < count; i++) {
      const a = (i * TAU) / count;
      part(
        g,
        new THREE.ConeGeometry(0.2, 1.06, 6),
        tint,
        -0.68 * Math.sin(a),
        0.68 * Math.cos(a),
        0,
        true,
      ).rotation.z = a;
    }
  } else if (kind === "sat") {
    part(
      g,
      new THREE.CylinderGeometry(0.37, 0.37, 0.9, 16),
      "#c6a369",
      0,
      0,
      0,
    );
    part(
      g,
      new THREE.SphereGeometry(0.62, 24, 10, 0, TAU, 1.7, 1.4),
      "#eae2d7",
      0,
      1,
      0,
    );
    for (const i of [-1, 1])
      for (let j = 0; j < 6; j++)
        part(
          g,
          new THREE.BoxGeometry(0.14, 0.64, 0.08),
          j % 2 ? "#5e83cd" : "#2b4b89",
          i * (0.38 + 0.165 * j),
          0,
          0,
        );
    g.rotation.z = -0.43;
  } else {
    skiff(g,kind,tint);
  }
  return g;
}

// Twenty destinations. The courier never contributes to progress.
const destinations = [
  ["planet", "Земля", "Люди", "#78ceff", ""],
  ["planet", "Марс", "Марсиане", "#ff9773", ""],
  ["planet", "Люмира", "Люмирийцы", "#d19aff", ""],
  ["planet", "Крионис", "Крионийцы", "#90ecff", ""],
  ["planet", "Элирия", "Элирийцы", "#78ffd1", ""],
  ["planet", "Аурелис", "Аурелийцы", "#ffcd7e", ""],
  ["gem", "Тёплый кварц", "Грань памяти", "#ffaace", ""],
  ["gem", "Синий опал", "Отголосок", "#8edaff", ""],
  ["gem", "Аметист", "Тихая грань", "#cb9aff", ""],
  ["star", "Искра", "Пожелание счастья", "#ffcc79", ""],
  ["star", "Северный свет", "Пожелание здоровья", "#adf8fa", ""],
  ["star", "Завтра", "Загадай желание", "#ffc6ea", ""],
  ["sat", "Сигнал 2027", "Расшифровка • дальняя связь", "#9ad9ff", ""],
  ["story", "Ная • «Ласточка»", "Легенда Люмиры", "#c396ff", "", "?"],
  ["story", "Тео • «Север»", "Предание Криониса", "#c396ff", "", "?"],
  ["fact", "Мира • «Спектр»", "Научный факт • свет", "#69ceff", "", "!"],
  ["fact", "Рэй • «Орбита»", "Научный факт • Венера", "#69ceff", "", "!"],
  ["quiz", "Кай • «Эхо»", "Загадка • радиоканал", "#ffda72", "", "?"],
  ["quiz", "Лея • «Маяк»", "Загадка • навигация", "#ffda72", "", "?"],
  ["quiz", "Финн • «Полночь»", "Загадка • бортовые часы", "#ffda72", "", "?"],
];
const order = [
  0, 6, 13, 9, 1, 17, 12, 2, 15, 7, 3, 18, 10, 4, 14, 8, 16, 5, 11, 19,
];
const deckById = ["love0", "love1", "love2", "ice", "love4", "year", "gem", "gem", "gem", "joy", "health", "dream", "signal", "story", "story", "fact", "fact", "quiz", "quiz", "quiz"];
const decks = {
  love0: [
    "Здесь сутки длятся всего двадцать четыре часа. А мне иногда хватает десяти минут с тобой, чтобы весь день вспоминать, как ты смеялась. Я люблю и наши большие планы, и простое «подожди, я сейчас чай сделаю».",
    "Я люблю наши обычные вечера. Когда можно заниматься каждый своим делом и время от времени спрашивать «ты тут?». Как же приятно слышать твоё «ага».",
    "Мне нравится, как ты умеешь превратить пять минут перед сном в целую историю. Я люблю тебя и эти наши бесконечные «ну всё, теперь точно спать».",
    "Я люблю тебя, родная. Хочу чаще замечать, когда ты устала, и вовремя спрашивать, чем могу помочь. Даже в самый обычный вторник.",
    "Если бы мне дали сохранить одну минуту уходящего года, я бы выбрал ту, где мы оба смеёмся и забываем, с чего вообще начали. Вот за такие минуты я и люблю наше время вместе.",
  ],
  love1: [
    "Между нашими планетами даже свет идёт несколько минут. И всё же однажды вечером мы смотрели на одно небо. Мне нравится думать, что, пока мы далеко, у нас всё равно есть такие места для встреч.",
    "Между нами столько километров, а я иногда могу угадать по одному вздоху, что ты сейчас скажешь. Люблю тебя и жду дня, когда смогу проверить свою догадку, глядя тебе в глаза.",
    "Здесь, на Марсе, я бы первым делом поискал на небе Землю. Из-за одной девушки целая планета стала бы для меня самой дорогой точкой в небе. Люблю тебя.",
    "Мы закрываем окна в разных комнатах и смотрим на один и тот же вечер. Я люблю тебя, и мне хочется однажды подойти к нашему общему окну и показать тебе первую звезду.",
    "Знаешь, что я бы взял в полёт на Марс? Запись твоего смеха. Есть звуки, по которым сразу понимаешь, где твой дом. Я тебя очень люблю.",
  ],
  love2: [
    "Города Люмиры зажигают огни, когда в окнах появляется первый человек. Ты для меня похожа на свет в таком окне. Я возвращаюсь с целым днём новостей и уже знаю, кому хочу рассказать их первой.",
    "Над Люмирой сегодня зажглись фиолетовые огни. Мне вспомнилось, как у меня светлеет на душе, когда ты рассказываешь о чём-то увлечённо. Люблю тебя такой.",
    "Здесь у каждого фонарика есть имя. Свой я назвал бы в твою честь. Он загорался бы каждый раз, когда я думаю «как же я её люблю».",
    "Мне нравится видеть, как ты радуешься тому, что у тебя получилось. Я люблю тебя и хочу чаще быть рядом в ту секунду, когда ты говоришь «смотри!».",
    "Если бы на Люмире можно было оставить тебе световой сигнал, я выбрал бы три короткие вспышки. По одной на каждое слово. Я тебя люблю.",
  ],
  love4: [
    "Между кольцами Элирии есть тихое место, куда не доходит шум. Мне хочется, чтобы у нас тоже было такое место. Где можно спокойно сказать «мне обидно» или «я соскучилась» и знать, что тебя услышат.",
    "Я люблю тебя. И мне хочется беречь то доверие, с которым ты рассказываешь мне даже о вещах, для которых непросто подобрать слова.",
    "Кольца Элирии видны с двух сторон планеты. Мне нравится думать, что даже когда мы смотрим на одно событие по-разному, можно сесть рядом и увидеть его глазами друг друга. Люблю тебя, родная.",
    "Я люблю тебя и хочу знать, что тебя радует сегодня. Даже если вчера ответ был совсем другим. Мне интересно, какой ты становишься.",
    "Здесь принято делиться самым хорошим событием дня. Моё сегодня простое. Я делал для тебя эту вселенную и думал, как сильно тебя люблю.",
  ],
  ice: [
    "В ледяных домах Криониса всегда греют вторую чашку. Вдруг кто-то зайдёт с мороза и просто захочет посидеть в тишине. Если у тебя выдастся трудный день, я хочу уметь и слушать, и вот так молча быть рядом.",
    "На Крионисе есть почта, которая доставляет тепло. Лови мою посылку. Внутри мягкие носки, горячий чай и свободный вечер без единого срочного дела.",
    "Здесь в снегу оставляют фонарики для тех, кто возвращается поздно. Я бы поставил один у твоего окна, чтобы ты издалека видела, что тебе рады.",
    "Если сегодня было тяжело, на этой планете можно ненадолго присесть у огня. Расскажешь, как прошёл день? Я хочу тебя послушать.",
    "Местные жители научили меня согревать ладони о кружку, пока чай слишком горячий. Хотел бы сейчас поставить вторую кружку рядом с твоей.",
    "На замёрзшем озере Криониса звёзды отражаются даже подо льдом. Вот и в тебе я замечаю столько хорошего, даже когда ты сама этого не видишь.",
  ],
  gem: [
    "Бывает, я закрываю игру, выключаю компьютер и ещё немного улыбаюсь в темноте. Просто потому, что вечер мы провели вместе.",
    "Мне нравится узнавать тебя по мелочам. Например, улавливать по голосу, что ты уже улыбаешься, хотя ещё не закончила фразу.",
    "В этом кристалле я оставил маленькую паузу. Можно выдохнуть, опустить плечи и вспомнить, что я люблю тебя и в самые обыкновенные дни.",
    "Мне нравится, что у нас есть свои словечки. Для остальных какая-то ерунда, а я читаю одно слово и уже улыбаюсь.",
    "Иногда за день набирается целая коллекция мелочей, которые хочется тебе показать. Особенно смешные попадаются, когда ты уже спишь.",
    "Представил, как мы выбираем ёлочную игрушку. Уверен, вышли бы из магазина с самой нелепой и потом каждый год вешали бы её на видное место.",
    "У тебя есть удивительный талант. Ты говоришь «сейчас расскажу кое-что», и я тут же забываю, куда собирался идти.",
    "Мне дороги минуты, когда можно спокойно помолчать в звонке. В них столько уюта, будто мы устроились на разных концах одного дивана.",
    "Однажды я хочу приготовить тебе завтрак и запомнить, что ты съедаешь первым. Вот такая у меня маленькая мечта.",
    "Если бы наши смешные моменты можно было сложить в коробку, крышка давно бы перестала закрываться. Я бы выбрал для неё самую большую полку.",
    "Я иногда вспоминаю твои интонации, когда читаю сообщения. Улыбаюсь, потому что в голове это звучит точь-в-точь как ты.",
    "Пока ты читаешь, я мысленно поправляю на тебе плед. Устраивайся поудобнее, у нас впереди ещё целый космос.",
    "Знаешь, какое сообщение я бы с радостью получил в любую погоду? Фотографию того, что ты сейчас видишь за окном.",
    "Мне нравится, как ты присылаешь что-то смешное ровно в тот момент, когда я собираюсь заняться серьёзным делом. И вот мы уже оба смеёмся.",
    "Мне хотелось спрятать в этом кристалле что-нибудь ценное. Оставил воспоминание о том, как хорошо бывает услышать твой голос после долгого дня.",
    "Если однажды мы заблудимся в нашем игровом мире, предлагаю прямо на месте построить дом. Так у нас появится ещё один адрес.",
    "Мне нравится, когда ты подробно объясняешь то, в чём я пока ничего не понимаю. Особенно тот момент, когда до меня наконец доходит и мы радуемся вдвоём.",
    "Солнышко, этот кристалл можно считать маленькой наградой за любопытство. Именно благодаря ему ты добралась до этих слов.",
  ],
  signal: [
    "Арина, приём! Запись прошла сквозь звёздную пыль. Сохранился голос одного землянина. Он просил передать, что очень тебя любит. Координаты отправителя засекречены, но подпись подозрительно похожа на название выпечки.",
    "Из центра управления передают, что сегодня на Земле замечена очень милая улыбка. Арина, можешь повторить? У нас тут весь экипаж пропустил.",
    "Принята запись из будущего. На фоне шумит чайник, кто-то смеётся и спрашивает, кому достанется последний мандарин. Надеюсь, это мы.",
    "Арина, на твоё имя поступила посылка невесомости. Срок действия пять минут. Всё тяжёлое разрешается отложить до её окончания.",
    "Бортовой журнал сообщает, что сигнал прошёл все проверки. Внутри обнаружены тёплые слова и один очень довольный собой Беляшик.",
    "Канал связи открыт. Я придумал целое космическое путешествие, чтобы в какой-то момент тихонько сказать тебе «как же хорошо, что мы познакомились».",
  ],
  year: [
    "В первый рассвет года здесь открывают окна навстречу золотой пыли. Я бы загадал побольше дней, когда мы никуда не спешим. И один особенный день, когда вместо звонка можно будет просто обнять тебя.",
    "Желаю, чтобы однажды ты открыла старые заметки и увидела, что уже живёшь в одном из своих давних планов.",
    "Пусть 2027 год порадует поездкой, из которой ты привезёшь тысячу фотографий и одну самую любимую.",
    "Хочу пожелать тебе маленького чуда под Новый год. Такого, о котором захочется тут же рассказать кому-то близкому.",
    "Пусть в этом году будет день, когда ты с удивлением скажешь «а ведь год назад я только мечтала об этом».",
    "Желаю тебе проводить больше времени с теми, рядом с кем твой смех становится громче, а тревоги тише.",
  ],
  joy: [
    "Пусть в новом году будет много поводов внезапно засмеяться и подумать «как же мне сейчас хорошо». И пусть рядом будут люди, с которыми этим хочется делиться.",
    "Пусть в 2027 году у тебя появится место, куда захочется возвращаться. Может быть, целый город, а может, маленькое кафе у дома.",
    "Желаю, чтобы в новом году ты чаще ловила себя на мысли «вот так я и хотела». Даже в мелочах, от цвета неба до вкуса утреннего чая.",
    "Пусть однажды обычная среда в январе окажется настолько хорошей, что ты запомнишь её до самого декабря.",
    "Хочу, чтобы в этом году у тебя было побольше фотографий, где ты смеёшься и даже не замечаешь камеру.",
    "Пусть в 2027-м найдётся время для маленьких праздников. Удачную пятницу тоже можно отметить тортом.",
    "Желаю тебе столько спокойных вечеров, чтобы ты наконец успела посмотреть всё, что когда-то отложила на потом.",
  ],
  health: [
    "Желаю тебе сил на всё, что ты любишь, крепкого сна после длинных дней и таких утр, когда просыпаешься раньше будильника и чувствуешь, что выспалась.",
    "Желаю тебе лёгких пробуждений и ночей, после которых подушка остаётся прохладной, а голова ясной.",
    "В новом году хочу пожелать тебе здоровья и времени на себя. Пусть забота о себе станет таким же привычным делом, как любимая чашка чая.",
    "Пусть в твоём календаре всегда остаются пустые клеточки для отдыха. И пусть у тебя получается оставлять их пустыми без чувства вины.",
    "Желаю тебе чаще засыпать с приятным предвкушением завтрашнего дня. Особенно по воскресеньям.",
    "Пускай в этом году тебе хватает энергии и на большие планы, и на совершенно спонтанные прогулки по вечернему городу.",
  ],
  dream: [
    "Вспомни одну мечту, о которой пока мало кто знает. Пусть в 2027 году у неё появится первая настоящая дата в календаре.",
    "Пусть новый год подарит тебе приятное знакомство с собой. Хочется, чтобы ты открыла в себе талант, о котором даже не догадывалась.",
    "Хочу, чтобы в 2027-м ты встретила больше людей, с которыми можно говорить прямо и чувствовать себя спокойно.",
    "Пусть одна мечта, которую ты пока произносишь шёпотом, к концу года станет историей, которую ты будешь рассказывать с гордостью.",
    "Желаю тебе смелости попробовать что-то впервые и доброты к себе, если сразу получится совсем не так, как хотелось.",
    "Пусть в новом году на вопрос «а вдруг получится?» у тебя появится несколько очень убедительных ответов.",
  ],
  story: [
    ["У нас есть созвездие из двадцати огней. Долгое время все думали, что это карта. А потом один пилот набрал высоту и увидел, что огни складываются в сердце.", "Я отмечу твой путь на нашей карте. Интересно, что увидишь ты, когда найдёшь последний огонь?"],
    ["Мой дед был смотрителем маяка на ледяной луне. Каждый Новый год он отправлял в темноту одно доброе слово. Однажды космос ответил.", "Оказалось, сигнал обогнул планету и вернулся через год. С тех пор мы пишем письма в будущее. Может, и тебе однажды придёт такое письмо."],
    ["На нашей станции есть сад без единого окна. За каждым ростком закрепили маленькую лампу, а на лампах написали имена тех, кто далеко.", "Сегодня у нас расцвёл первый подснежник. Садовник сказал, что это тебе."],
    ["У нас принято чинить разбитые чашки звёздным золотом. Моя любимая уже наполовину состоит из созвездий.", "Пилот говорит, пора научиться мягче садиться. А мне нравится, как она светится в темноте."],
    ["Однажды в новогоднюю ночь на корабле пропала искусственная тяжесть. Все украшения взлетели под потолок.", "С тех пор у нас есть традиция. Ровно в полночь мы пускаем по каюте одну серебряную звезду."],
    ["На краю нашей карты кто-то нарисовал крошечный дом. Мы летели к нему три зимы и нашли пустой причал.", "На причале лежали доски и записка «Теперь ваша очередь». Если будешь рядом, загляни на чай. Дом уже готов."],
    ["В детстве мне подарили ракушку с планеты, где высохли моря. Когда я прикладываю её к уху, слышу смех.", "Мама призналась, что это запись нашего первого похода на пляж. Теперь это моё любимое море."],
    ["Мы нашли спутник, который передавал только стук. Три коротких удара, пауза и ещё два. Думали, это сложный шифр.", "Оказалось, в старом отсеке летал карандаш. Впрочем, с тех пор именно так мы стучим в дверь к друзьям."],
    ["На нашем небе две луны. Когда они сходятся, жители города выключают свет и поют одну и ту же песню.", "Я однажды забыл слова. Сосед тихо подсказал мне целый куплет. Так у меня появился лучший друг."],
    ["Зимой у нас замерзают даже облака. Почтальоны катаются по ним на коньках и бросают письма в дымоходы.", "Мы как раз нашли конверт, на котором вместо адреса нарисовано сердце. Похоже, нам по пути."],
    ["В нашей академии навигаторов последний экзамен проходит без карты. Нужно объяснить дорогу домой незнакомому пилоту.", "Моя бабушка сдала его одной фразой. «Ищи окно, где я зажгу для тебя свет»."],
    ["На моём первом корабле был робот, который каждое утро объявлял, сколько звёзд за бортом. Однажды он сказал «две».", "Он смотрел на отражение наших фонариков в стекле. С тех пор перед вылетом мы моем иллюминаторы."],
    ["Много лет в нашем городе не видели снега. К празднику инженеры сделали снегопад из тончайших бумажных лепестков.", "На каждом было чьё-то пожелание. Мне попалось «Пусть тебе однажды ответят с далёкой звезды». Кажется, сбылось."],
    ["В библиотеке на орбите можно взять на вечер чужой закат. Я выбрал оранжевый, с крошечной лодкой на горизонте.", "А когда вернул запись, узнал, что тот же закат одновременно смотрел кто-то на другом конце галактики. Красиво, правда?"],
    ["Однажды наш бортовой компьютер отказался прокладывать короткий маршрут. Пришлось лететь вокруг целой туманности.", "Ровно в полночь из-за неё показались двадцать огней. В журнале полёта осталась одна строчка. «Иногда стоит сделать крюк»."],
  ],
  fact: [
    ["Свет от Солнца до Земли идёт около восьми минут двадцати секунд. Когда видишь солнечный луч на ладони, его путешествие началось ещё до того, как ты решила выглянуть в окно.", "А у меня за эти восемь минут успевает остыть чай. Срочно нужен термос. Счастливого пути!"],
    ["Один оборот Венеры вокруг оси относительно звёзд занимает около 243 земных суток. А вокруг Солнца она успевает обойти примерно за 225.", "Представляешь, как часто там пришлось бы объяснять, что именно значит «завтра»?"],
    ["Свет Луны, который мы видим ночью, приходит от Солнца и отражается лунной поверхностью.", "Получается, лунная дорожка на воде начинается ещё на Солнце."],
    ["Мы видим почти одну и ту же сторону Луны, потому что за один оборот вокруг Земли она успевает один раз повернуться вокруг своей оси.", "Можешь проверить с кружкой. Обнеси её вокруг стола ручкой к центру и посмотри, как повернётся рука."],
    ["На обратной стороне Луны тоже бывают рассветы и закаты.", "Название «тёмная сторона» легко сбивает с толку. Солнечный свет туда попадает."],
    ["На Луне сила тяжести у поверхности примерно в шесть раз слабее земной.", "Масса твоего рюкзака осталась бы прежней, а вот держать его было бы гораздо легче."],
    ["В вакууме звук не распространяется. Для звуковой волны нужна среда, например воздух.", "Поэтому даже стоящие рядом астронавты в открытом космосе говорят по радио."],
    ["На орбите Земли гравитация всё ещё действует. Станция и всё в ней вместе свободно падают вокруг планеты.", "Вот почему карандаш рядом с космонавтом будто зависает в воздухе."],
    ["Капли воды в невесомости стремятся стать шариками благодаря поверхностному натяжению.", "Обычная вода на орбите становится похожей на стеклянные бусины."],
    ["Земля немного сплюснута у полюсов. Её диаметр по экватору больше полярного.", "Идеальный шар в школьном кабинете всё-таки слегка приукрашивает действительность."],
    ["Смена времён года на Земле связана с наклоном её оси к плоскости орбиты.", "Пока на севере встречают Новый год зимой, на юге Земли в это время лето."],
    ["Красноватый цвет Марсу придают оксиды железа в пыли на его поверхности.", "На Земле знакомый рыжий оттенок можно увидеть на старом ржавом замке."],
    ["У Марса два небольших спутника. Их зовут Фобос и Деймос.", "По форме они больше напоминают неровные камни, чем шары."],
    ["Сутки от полудня до полудня на Марсе примерно на сорок минут длиннее земных.", "Интересно, на что ты потратила бы эти дополнительные минуты?"],
    ["У Меркурия и Венеры нет естественных спутников.", "Это единственные две такие планеты в нашей Солнечной системе."],
    ["Хотя Меркурий ближе всех к Солнцу, самая горячая поверхность среди планет Солнечной системы у Венеры.", "Её плотная атмосфера с большим количеством углекислого газа удерживает тепло."],
    ["Юпитер настолько велик, что по объёму в нём поместилось бы больше тысячи Земель.", "Это сравнение объёмов. Уложить шары без пустот было бы совсем другой задачей."],
    ["Юпитер делает один оборот вокруг оси примерно за десять часов.", "Так быстро вокруг своей оси не вращается ни одна другая планета Солнечной системы."],
    ["Кольца Сатурна состоят из множества отдельных частиц, в основном водяного льда.", "Издалека кольца выглядят сплошными, а каждая льдинка летит по своей орбите."],
    ["У Юпитера, Урана и Нептуна тоже есть кольца.", "Просто кольца Сатурна гораздо легче заметить с Земли."],
    ["Ось вращения Урана наклонена так сильно, что планета словно катится по орбите на боку.", "На полюсах Урана день и ночь длятся по несколько десятков земных лет."],
    ["Нептуну требуется около 165 земных лет, чтобы обойти Солнце.", "Представь, сколько земных новогодних открыток можно собрать за один местный год."],
    ["Световой год измеряет расстояние. Именно столько свет проходит в вакууме за год.", "Когда говорят, что звезда в десяти световых годах, мы видим свет, отправившийся к нам десять лет назад."],
    ["Цвет звезды связан с температурой её поверхности. Голубые звёзды горячее красных.", "У звёзд привычные ассоциации с тёплыми и холодными цветами работают наоборот."],
    ["Звёзды мерцают для нас во многом из-за движения воздуха в земной атмосфере.", "На пути к глазу свет проходит сквозь слои воздуха с разной плотностью."],
    ["Звёзды одного созвездия могут находиться на очень разных расстояниях от Земли.", "Из другой части Галактики знакомый рисунок выглядел бы совсем иначе."],
    ["Солнце тоже движется по орбите, облетая центр Млечного Пути.", "На один такой круг уходит больше двухсот миллионов земных лет."],
    ["Когда ледяное ядро кометы приближается к Солнцу, часть льда превращается в газ и уносит пыль.", "Так вокруг ядра возникает светящаяся оболочка, которую называют комой."],
    ["Ионный хвост кометы направлен примерно в сторону от Солнца под действием солнечного ветра.", "Когда комета удаляется от Солнца, такой хвост может оказаться впереди неё."],
    ["У полного солнечного затмения есть особенность. С Земли Луна и Солнце кажутся почти одинаковыми по размеру.", "Солнце намного больше Луны, но и находится гораздо дальше."],
  ],
  quiz: [
    ["Я возвращаю тебе твои слова, хотя не знаю ни одного языка. Кто я?", "Эхо", "Радио", "Словарь"],
    ["Что можно увидеть только при свете, хотя само оно всегда тёмное и повторяет твои движения?", "Тень", "Снег", "Облако"],
    ["Я наступаю сразу после 31 декабря. В мою первую минуту люди обнимаются и загадывают желания. Что я?", "Новый год", "Рассвет", "Вечер"],
    ["Я бываю полной, а иногда похожа на тонкий серп. Кого ты видишь в небе?", "Луну", "Землю", "Радугу"],
    ["Какой звезде не нужен телескоп, чтобы утром заглянуть в твоё окно?", "Солнцу", "Полярной звезде", "Сириусу"],
    ["На Земле я ношу рюкзак, но в открытом космосе мой рюкзак помогает мне дышать. Кто я?", "Космонавт", "Водолаз", "Почтальон"],
    ["У меня семь ярких звёзд в форме ковша. В каком созвездии меня ищут на севере?", "Большая Медведица", "Орион", "Южный Крест"],
    ["У меня есть голова и хвост. Когда я подлетаю к Солнцу, мой хвост становится заметнее. Кто я?", "Комета", "Ракета", "Луна"],
    ["У меня есть стартовый стол, но обедать я за ним не собираюсь. На чём экипаж отправится на орбиту?", "На ракете", "На парашюте", "На воздушном шаре"],
    ["С Земли я похож на красную точку. По моей пыльной поверхности ездят марсоходы. Что я за планета?", "Марс", "Венера", "Меркурий"],
    ["Я надеваю самые заметные кольца в Солнечной системе, хотя у меня нет пальцев. Кто я?", "Сатурн", "Земля", "Марс"],
    ["Какая планета прячется в адресе каждого человека, если написать его до самой Солнечной системы?", "Земля", "Юпитер", "Венера"],
    ["Чем астроном приближает далёкие звёзды, не сходя с места?", "Телескопом", "Компасом", "Микроскопом"],
    ["Весь экипаж спит. Что на запястье капитана продолжает отсчитывать секунды?", "Часы", "Браслет из камней", "Перчатка"],
    ["Я помогаю найти север, юг, запад и восток. Стрелка у меня есть, а времени я не знаю. Кто я?", "Компас", "Барометр", "Календарь"],
    ["Я появляюсь, когда Луна закрывает Солнце для наблюдателя на Земле. Что это за событие?", "Солнечное затмение", "Полнолуние", "Звёздный дождь"],
    ["На небе я оставляю светлую черту всего на миг. В народе меня зовут падающей звездой. Кто я?", "Метеор", "Полярное сияние", "Спутниковая тарелка"],
    ["На космической станции я выскользнула из стакана и повисла блестящим шариком. Что поймает экипаж?", "Каплю воды", "Лист бумаги", "Кусочек хлеба"],
    ["Я огибаю Землю и передаю сигналы, хотя у меня нет ни крыльев, ни пилота. Кто я?", "Искусственный спутник", "Маяк", "Воздушный змей"],
    ["Я могу быть полной или молодой. Если я между Землёй и Солнцем и почти не видна с Земли, как называется эта фаза?", "Новолуние", "Полнолуние", "Последняя четверть"],
    ["Я длиннее месяца, но короче десятилетия. Земля за это время один раз обходит Солнце. Кто я?", "Год", "Век", "Неделя"],
    ["Мой дом на Земле. Когда у вас зима, я приезжаю из облака в виде шестилучевой звёздочки и таю на ладони. Кто я?", "Снежинка", "Пылинка", "Искра"],
    ["Я тонкий прозрачный щит перед глазами космонавта. Закрываю лицо на шлеме и позволяю видеть звёзды. Что я?", "Визор", "Антенна", "Солнечная батарея"],
    ["Живу между вчера и завтра. Как называется мой день?", "Сегодня", "Послезавтра", "Вчера"],
    ["Я невидимо тяну к Земле и яблоко, и Луну. Как меня зовут?", "Гравитация", "Радуга", "Электрический ток"],
    ["Как называется дорожка, по которой планета снова и снова обходит звезду?", "Орбита", "Экватор", "Меридиан"],
    ["Я согреваю ладони на космической кухне. У меня одно ушко, и в меня наливают какао. Кто я?", "Кружка", "Чайная ложка", "Тарелка"],
    ["У нас на корабле шесть иллюминаторов. Половину закрыли шторками. Сколько осталось открытыми?", "Три", "Два", "Четыре"],
    ["Я большой звёздный дом, где живёт Солнце. Моё имя напоминает белую дорогу. Что я такое?", "Млечный Путь", "Большой Ковш", "Пояс Ориона"],
    ["На борту уже 23 часа 59 минут 31 декабря. Сколько осталось до Нового года, если секундная стрелка ровно на двенадцати?", "Одна минута", "Один час", "Одна секунда"],
  ],
  ending: [
    "Если бы у наших вечеров был свой цвет, я бы выбрал свет в окне, за которым тебя ждут.",
    "С тобой у меня появилось любимое время суток. Оно начинается с твоего «привет».",
    "Когда мы смеёмся одновременно, расстояние между нами на секунду исчезает.",
    "Мне хочется однажды узнать, как звучит твой смех без наушников.",
    "Я берегу наши маленькие шутки. У каждой есть целый вечер, который помним только мы.",
    "Самое тёплое в этом году я нашёл в твоём голосе.",
    "Я люблю тебя. И мне нравится, что завтра я узнаю о тебе ещё что-нибудь новое.",
    "В нашей общей истории мне особенно дороги страницы, где мы просто были рядом.",
    "Хочу встречать с тобой и праздничные полуночи, и самые сонные понедельники.",
    "Мне так радостно, что из всех возможных встреч в этом году случилась наша.",
    "Я бы узнал твой смех даже среди тысячи голосов на орбитальной станции.",
    "Как же мне нравится, что у слова «вместе» теперь столько наших воспоминаний.",
    "Мне хочется сохранить в памяти именно эту минуту, когда ты добралась до сердца.",
    "Иногда целый день становится лучше от одного твоего голосового.",
    "Я счастлив, что могу сказать тебе эти слова в самом начале нового года.",
    "В каждом огоньке здесь есть немного моей радости от встречи с тобой.",
    "Пока я собирал для тебя звёзды, то и дело представлял твою улыбку.",
    "Мне нравится, что с тобой можно и мечтать о далёком будущем, и спорить о том, что приготовить на ужин.",
    "Когда за окном красивое небо, я сразу хочу показать его тебе.",
    "Я люблю тебя и все наши смешные попытки попрощаться за пять минут.",
    "Среди тысяч звёзд я всё равно первым делом искал бы твоё окно.",
    "Мне хочется, чтобы у нас было много общих утр. Даже тех, когда кофе закончился.",
    "Спасибо тебе за каждую историю, которую ты доверила мне в этом году.",
    "Моя любимая часть этого путешествия началась задолго до старта. В тот день, когда мы познакомились.",
    "Сколько бы я ни придумывал красивых слов, самые важные помещаются в одну строчку.",
  ],
};
// Each group has its own deck. Keep only numeric IDs in browser history.
// Draw when the user actually opens an object, never when it enters the scene.
const memoryKey = "love-galaxy.content.v17";
const viewed = new Map();
const previousVisit = new Map();
let memory = {};
try {
  const saved = JSON.parse(localStorage.getItem(memoryKey));
  if (saved && typeof saved === "object" && !Array.isArray(saved)) memory = saved;
} catch {}

function pickVariant(key) {
  const items = decks[key];
  const session = viewed.get(key) || new Set();
  viewed.set(key,session);
  const ids = items.map((_,i)=>i);
  const past = Array.isArray(memory[key]) ?
    [...new Set(memory[key].filter(i=>ids.includes(i)))] : [];
  const eligible = ids.filter(i=>!session.has(i));
  if (!eligible.length) throw Error("Недостаточно вариантов: " + key);
  if(!previousVisit.has(key)) previousVisit.set(key,new Set(past.slice(-Math.max(1,deckById.filter(v=>v===key).length))));
  const recent = previousVisit.get(key);
  const fresh = eligible.filter(i=>!past.includes(i));
  // Shuffle unseen entries first. After a full cycle draw from the older
  // half of the queue, excluding every entry from this visit.
  const choices = fresh.length ? fresh :
    past.filter(i=>eligible.includes(i)&&!recent.has(i)).slice(0,Math.ceil(items.length/2));
  const index=choices[Math.floor(Math.random()*choices.length)];
  session.add(index);
  memory[key]=[...past.filter(i=>i!==index),index];
  try { localStorage.setItem(memoryKey,JSON.stringify(memory)); } catch {}
  return items[index];
}

function assignEncounter(s) {
  if(s.letter || s.variantPicked) return;
  const entry = pickVariant(deckById[s.id]);
  s.variantPicked=true;
  s.record=s.record.slice();
  if(s.kind==="quiz") {
    const [question,correct,...wrong]=entry;
    const answers=[correct,...wrong];
    for(let i=answers.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [answers[i],answers[j]]=[answers[j],answers[i]];
    }
    s.body=question;
    s.caption="Загадка • бортовая связь";
    s.record[6]=answers;
    s.record[7]=answers.indexOf(correct);
  } else if(s.kind==="story"||s.kind==="fact"){
    s.caption=s.kind==="fact"?"Научный факт • космос":"Легенда путешественника";
    [s.body,s.record[6]]=entry;
  } else s.body=entry;
  s.record[4]=s.body;
}

const mailbox = {
  key: "love-galaxy.letters.1",
  all() {
    try {
      const a = JSON.parse(localStorage.getItem(this.key) || "[]");
      return a.filter(
        (v) =>
          v &&
          typeof v.text === "string" &&
          typeof v.id === "string" &&
          Number.isFinite(v.date),
      );
    } catch {
      return [];
    }
  },
  write(list) {
    try {
      localStorage.setItem(this.key, JSON.stringify(list));
      return true;
    } catch {
      return false;
    }
  },
  add(text) {
    return this.write([
      ...this.all(),
      {
        text,
        date: Date.now(),
        id:
          globalThis.crypto?.randomUUID?.() || Date.now() + "-" + Math.random(),
      },
    ]);
  },
  remove(id) {
    return this.write(this.all().filter((x) => x.id !== id));
  },
};

// Story slots stay occupied until explicitly released.
const archive = mailbox.all().sort(() => Math.random() - 0.5);
let cursor = 0,
  typed = "",
  doneType = null,
  openedAt = 0,
  scriptAt = 0,
  lastClick = -10,
  archiveAt = 5;
function initStory() {
  $("count").hidden = true;
  $("score").textContent = "00 / 20";
  $("words").onclick = () => {
    if (doneType) finishText();
  };
  $("again").onclick = () => location.reload();
}
function addSlot(i, id) {
  const letter = id < 0 ? archive.pop() : null;
  const record = letter
    ? [
        "mail",
        "Курьер • «Золото»",
        "Письмо из прошлого",
        "#ffce60",
        "Мы обнаружили старый сигнал. Похоже, кто-то оставил здесь письмо. Только этот браузер умеет его читать.",
        "!",
        new Date(letter.date).toLocaleString("ru-RU") + "\n\n" + letter.text,
      ]
    : destinations[id];
  const [kind, title, caption, tint, body, sign] = record,
    ship = ["story", "fact", "quiz", "mail"].includes(kind);
  const obj = kind === "planet" ? planet(id) : relic(kind, id, tint);
  actors.add(obj);
  const el = document.createElement("button");
  el.className = "beacon";
  el.style.setProperty("--t", tint);
  el.setAttribute("aria-label", title);
  el.dataset.kind = kind;
  el.hidden = true;
  if (ship) {
    const b = document.createElement("b");
    b.textContent = sign;
    b.style.color = kind === "story" && id === 14 ? "#ff696c" : tint;
    if (id === 14) b.textContent = "!";
    el.append(b);
  }
  $("targets").append(el);
  const s = {
    id,
    kind,
    title,
    caption,
    tint,
    body,
    record,
    letter,
    ship,
    obj,
    el,
    i,
    age: -0.2 * i,
    depth: 12 + i * 1.7,
    ready: false,
    exit: null,
  };
  slots[i] = s;
  el.onclick = () => {
    if (mode === "galaxy" && phase === "roam" && s.ready) openSlot(s);
  };
}
function updateScore() {
  $("score").textContent = String(progress.size).padStart(2, "0") + " / 20";
  $("score").animate(
    [
      { opacity: 0.25, transform: "translateY(3px)" },
      { opacity: 1, transform: "none" },
    ],
    { duration: 650 },
  );
}
function disposeSlot(s) {
  s.el.remove();
  actors.remove(s.obj);
  s.obj.traverse((o) => {
    if (o.geometry && o.geometry !== orbGeo) o.geometry.dispose();
    o.material?.dispose();
  });
  slots[s.i] = null;
}
function openSlot(s) {
  selected = s;
  change("focus");
  sfx("open");
  $("guide").hidden = true;
  $("targets").hidden = true;
  $("count").hidden = true;
}
function action(text, fn) {
  const b = document.createElement("button");
  b.textContent = text;
  b.onclick = () => {
    if (time - lastClick < 0.34 || phase !== "reading") return;
    lastClick = time;
    fn();
  };
  $("actions").append(b);
  return b;
}
function finishText() {
  const ready = doneType;
  if (!ready) return;
  doneType = null;
  $("words").textContent = typed;
  $("actions").replaceChildren();
  ready();
  lastClick = time;
  $("panel").scrollTop = 0;
}
function say(text, cb) {
  typed = text;
  doneType = cb;
  scriptAt = time;
  $("panel").scrollTop = 0;
  $("words").textContent = "";
  $("actions").replaceChildren();
  action("Показать целиком", finishText);
  if (calm) finishText();
}
function typeStep() {
  if (!doneType) return;
  const n = Math.floor((time - scriptAt) * 45);
  if (n >= typed.length) {
    finishText();
    return;
  }
  let tail = "";
  if (selected.kind === "sat")
    for (let i = 0; i < Math.min(8, typed.length - n); i++)
      tail += "01∆ΞΩ"[Math.floor(Math.random() * 5)];
  $("words").textContent = typed.slice(0, n) + tail;
}
function quiz(s) {
  s.record[6].forEach((answer, i) =>
    action(answer, () => {
      if (i === s.record[7]) {
        explode(W * 0.5, H * 0.34, [s.tint, "#acdcff"], "burst", 66);
        sfx("open");
        say(
          "Верно! На борту уже объявили тебя почётным штурманом. Спасибо за помощь!",
          leaveButton,
        );
      } else
        say(
          "Похоже, наш бортовой компьютер опять задумался. Давай попробуем ещё раз!\n\n" +
            s.body,
          () => quiz(s),
        );
    }),
  );
}
function leaveButton() {
  action(selected.ship ? "Завершить связь" : "Вернуться к звёздам", closeSlot);
}
function reveal() {
  change("reading");
  openedAt = time;
  lastClick = time;
  const s = selected;
  assignEncounter(s);
  $("reader").className = s.ship ? "radio" : "";
  $("reader").style.setProperty("--tone", s.tint);
  $("title").textContent = s.title;
  $("kind").textContent = s.caption;
  $("reader").hidden = false;
  if (s.kind === "gem") gatherTitle(s);
  if (s.kind === "gem")
    explode(
      W * (W <= 680 ? 0.5 : 0.25),
      H * (W <= 680 ? 0.2 : 0.5),
      [s.tint, "#fdedff"],
      "burst",
      95,
    );
  say(s.body, () => {
    if (s.kind === "quiz") quiz(s);
    else if (s.ship)
      action(s.letter ? "Прочесть письмо" : "Дальше", () =>
        say(s.record[6], () => {
          leaveButton();
          if (s.letter)
            action("Удалить письмо", () => {
              $("actions").replaceChildren();
              action("Оставить", closeSlot);
              action("Удалить навсегда", () => {
                if (mailbox.remove(s.letter.id)) closeSlot();
                else
                  say(
                    "Не удалось удалить письмо. Проверь настройки хранилища.",
                    leaveButton,
                  );
              });
            });
        }),
      );
    else leaveButton();
  });
}
function closeSlot() {
  if (phase !== "reading" || doneType || time - openedAt < 0.36) return;
  change("return");
  $("reader").animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: 380,
    fill: "forwards",
  });
  $("actions").replaceChildren();
}
function returnSlot() {
  $("reader").hidden = true;
  $("reader")
    .getAnimations()
    .forEach((a) => a.cancel());
  const s = selected;
  s.ready = false;
  s.exit = time;
  if (!s.letter) {
    progress.add(s.id);
    updateScore();
  } else archiveAt = time - startWorld + 7;
  selected = null;
  change("roam");
  $("targets").hidden = false;
  $("count").hidden = false;
  if (!s.ship) sfx("sink");
}
// The object and the tail sample the same world-space orbit.
// The tail lags behind by up to 0.52 seconds, including during camera motion.
function infallPosition(out, origin, t) {
  const u = smooth(t), a = u * 1.8, k = 1-u;
  return out.set(k*(origin.x*Math.cos(a)-origin.y*Math.sin(a)),
                 k*(origin.x*Math.sin(a)+origin.y*Math.cos(a)),origin.z);
}
const tailPoint=V();
function drawInfall(s){
  const e=(time-s.exit)/3.25;
  if(e<=0 || e>=1)return;
  if(!s.embers)s.embers=Array.from({length:190},(_,i)=>({
    lag:.16*Math.random()**1.4,angle:rand(0,TAU),spread:Math.random()**1.5,
    tint:i%4?s.tint:"#fff0bf",size:rand(.75,2.45)
  }));
  const opacity=smooth(e/.18)*(1-smooth((e-.73)/.27));
  for(const p of s.embers){
    const t=(e-p.lag)/.84;
    if(t<0 || t>1)continue;
    const offset=s.infallRadius*p.spread*(1-smooth(t))*(.66+2*p.lag);
    const a=p.angle+t*4;
    infallPosition(tailPoint,s.origin,t);
    tailPoint.x+=offset*Math.cos(a);
    tailPoint.y+=offset*Math.sin(a);
    tailPoint.project(lens);
    if(Math.abs(tailPoint.z)>1)continue;
    dot((1+tailPoint.x)*W*.5,(1-tailPoint.y)*H*.5,p.size,p.tint,opacity*(1-t*.65));
  }
}

function stageStory(dt) {
  if (mode === "galaxy" && phase === "roam") {
    $("count").hidden = false;
    if (cursor === 0) $("guide").hidden = false;
    for (let i = 0; i < 4 && cursor < order.length; i++)
      if (!slots[i]) addSlot(i, order[cursor++]);
    if (
      !slots[4] &&
      archive.length &&
      time - startWorld > archiveAt &&
      progress.size < 20
    )
      addSlot(4, -1);
    if (progress.size === 20 && !slots.slice(0, 4).some(Boolean)) {
      if (slots[4]) slots[4].exit = time;
      $("count").style.opacity = "0";
      $("targets").hidden = true;
      change("approach");
    }
  }
  let age = time - since;
  const k =
    phase === "focus"
      ? smooth(age / (selected.ship ? 0.8 : 2.1))
      : phase === "reading"
        ? 1
        : phase === "return"
          ? 1 - smooth(age / 1.75)
          : 0;
  const narrow = W <= 680,
    focus = selected && !selected.ship ? k : 0;
  lens.position.set(0, 0, 0);
  if (focus > 0)
    lens.setViewOffset(
      W,
      H,
      narrow ? 0 : W * 0.254 * focus,
      narrow ? H * 0.304 * focus : 0,
      W,
      H,
    );
  else if (lens.view?.enabled) lens.clearViewOffset();
  if (phase === "reading") {
    typeStep();
    titleDust();
  }
  if (phase === "return" && age > 0.4) $("reader").hidden = true;
  const spots = narrow
    ? [
        [0.2, 0.205],
        [0.79, 0.76],
        [0.8, 0.21],
        [0.21, 0.78],
        [0.5, 0.88],
      ]
    : [
        [0.155, 0.34],
        [0.84, 0.68],
        [0.77, 0.195],
        [0.245, 0.805],
        [0.52, 0.895],
      ];
  for (const s of slots) {
    if (!s) continue;
    if (s.exit===null && s!==selected) s.age+=dt;
    const e =
      s.exit === null
        ? 0
        : clamp((time - s.exit) / (s.ship ? 2.2 : 3.25), 0, 1);
    if (e >= 1) {
      disposeSlot(s);
      continue;
    }
    const [u, v] = spots[s.i],
      dir = u < 0.5 ? -1 : 1,
      p = smooth(s.age / 2.65),
      a = Math.max(0, s.age) * 0.33 + s.i * 2.15;
    const sx = lerp(dir < 0 ? -0.17 : 1.17, u, p) + 0.028 * Math.sin(a),
      sy = v + 0.033 * Math.cos(a) - 0.14 * Math.sin(p * Math.PI);
    const depth = s.depth + Math.sin(a) * 1.15;
    const unit = H / (2 * Math.tan((25 * Math.PI) / 180));
    const R = clamp(
      D * (s.ship ? 0.052 : s.kind === "gem" ? 0.041 : s.kind === "planet" ? 0.066 : 0.031),
      s.kind === "planet" ? 21 : 13,
      74,
    );
    const base = (R * s.depth) / unit;
    const targetPos = worldPos(sx * W, sy * H, depth);
    s.obj.position.copy(targetPos);
    s.obj.scale.setScalar(base);
    if (s.kind === "star" && s === selected)
      s.obj.scale.multiplyScalar(1 + 0.12 * k);
    if (e > 0) {
      if (s.ship) s.obj.position.x += dir * depth * (W / H + 1) * e * e;
      else {
        s.origin=targetPos;
        s.infallRadius=base;
        const t=clamp(e/.84,0,1);
        infallPosition(s.obj.position,targetPos,t);
        s.obj.scale.multiplyScalar((1-smooth(t))**1.35);
      }
    }
    if (s === selected && focus > 0) {
      const endDepth = (base * unit) / (D * (narrow ? 0.215 : 0.201));
      const offset = V(0, 0, -endDepth);
      lens.position.copy(targetPos).sub(offset).multiplyScalar(focus);
    }
    if (s.kind === "planet") {
      const m = s.obj.children[0];
      m.rotation.y += dt * 0.095;
      m.rotation.z = 0.25;
      m.material.uniforms.tick.value = time;
      m.material.uniforms.sun.value.set((0.5 - sx) * 2, (sy - 0.5) * 2, 0.4);
    } else if (s.kind === "gem") {
      s.obj.userData.turn(time+s.id,s===selected?k:0);
    } else if (s.kind === "star") s.obj.rotation.z += dt * 0.19;
    else if (s.ship) {
      s.obj.userData.fly(a,dir,e);
    } else s.obj.rotation.y += dt * 0.38;
    s.ready = p >= 0.96 && s.exit === null;
  }
  lens.updateMatrixWorld();
  for (const s of slots) {
    if (!s) continue;
    if(!s.ship && s.exit!==null)drawInfall(s);
    const v = s.obj.position.clone().project(lens),
      x = (v.x + 1) * W * 0.5,
      y = (1 - v.y) * H * 0.5;
    const r =
      (s.obj.scale.x * H) /
      (0.9326 * Math.max(0.1, lens.position.z - s.obj.position.z));
    const seen =
      v.z < 1 &&
      v.z > -1 &&
      r > 1 &&
      r < D * 0.55 &&
      x > -r &&
      x < W + r &&
      y > -r &&
      y < H + r;
    s.obj.visible = seen;
    if (seen) {
      const b = s.kind === "star" ? 1 : 0.35;
      halo(
        x,
        y,
        r * (s.kind === "star" ? 2.85 : 1.58),
        s.tint,
        b * (0.76 + 0.17 * Math.sin(time * 2 + s.i)),
      );
    }
    s.el.hidden = !seen || !s.ready || phase !== "roam";
    if (!s.el.hidden) {
      const size = Math.max(44, r * (s.kind === "planet" ? 2.47 : 3));
      Object.assign(s.el.style, {
        left: x + "px",
        top: y + "px",
        width: size + "px",
        height: size + "px",
      });
    }
  }
  if (phase === "focus" && k === 1) reveal();
  else if (phase === "return" && k === 0) returnSlot();
}

// A burst of facets resolves into the crystal inscription.
let facets = [];
function gatherTitle(s) {
  if (calm) return;
  const target = $("title"),
    bounds = target.getBoundingClientRect(),
    mask = document.createElement("canvas");
  mask.width = Math.ceil(bounds.width);
  mask.height = Math.ceil(bounds.height);
  const ink = mask.getContext("2d");
  ink.font = getComputedStyle(target).fontSize + " Georgia";
  ink.textBaseline = "middle";
  ink.fillText(s.title, 0, mask.height * 0.5);
  const rgba = ink.getImageData(0, 0, mask.width, mask.height).data;
  facets = [];
  for (let y = 0; y < mask.height; y += 2)
    for (let x = 0; x < mask.width; x += 2) {
      if (rgba[(x + y * mask.width) * 4 + 3] > 64 && facets.length < 620)
        facets.push({
          x: x + bounds.x,
          y: y + bounds.y,
          a: rand(0, TAU),
          lag: Math.random() * 0.4,
        });
    }
  target.animate(
    [{ opacity: 0 }, { opacity: 0, offset: 0.59 }, { opacity: 1 }],
    { duration: 1470 },
  );
}
function titleDust() {
  if (
    phase !== "reading" ||
    selected.kind !== "gem" ||
    time - openedAt > 2 ||
    calm
  )
    return;
  for (const p of facets) {
    const f = smooth((time - openedAt - p.lag) / 0.99),
      s = Math.sin(f * Math.PI);
    dot(
      lerp(W * (W <= 680 ? 0.5 : 0.246), p.x, f) + Math.sin(p.a) * D * s * 0.14,
      lerp(H * (W <= 680 ? 0.2 : 0.5), p.y, f) + Math.cos(p.a) * D * s * 0.2,
      1.55,
      selected.tint,
      1 - smooth((time - openedAt - 1.24) / 0.6),
    );
  }
}

// Finale and browser-only letter
let letterChars = [],
  heartCloud,
  flashed = false,
  said = false;
const paper = $("letter").querySelector("textarea");
$("yes").onclick = () => {
  if (phase !== "question") return;
  change("letter");
  $("question").hidden = true;
  $("letter").hidden = false;
  paper.focus();
};
function beginDive(text = "") {
  if (!["question", "letter"].includes(phase)) return;
  letterChars = Array.from(text)
    .slice(0, 240)
    .map((c, i) => ({
      c,
      x: ((i % 20) - 9.5) * Math.min(16, W / 24),
      y: (Math.floor(i / 20) - 4) * 21,
      lag: i * 0.004,
    }));
  $("ask").hidden = true;
  change("dive");
  sfx("sink");
}
$("no").onclick = $("skip").onclick = () => beginDive();
$("letter").onsubmit = (event) => {
  event.preventDefault();
  const text = paper.value.trim();
  if (!text) {
    $("notice").textContent = "Напиши несколько слов или выбери «Пропустить».";
    return;
  }
  if (!mailbox.add(text)) {
    $("notice").textContent =
      "Браузер не разрешил сохранить письмо. Можно скопировать текст или продолжить без сохранения.";
    $("skip").textContent = "Продолжить без сохранения";
    return;
  }
  beginDive(text);
};
// Screen-space cursor, view-space particle displacement. Each particle keeps
// its own spring velocity while the base shape continues to turn and beat.
let springs,previousPointer=null;
const ripples=[], heartView=new THREE.Matrix4();
function interactHeart(age,dt){
  if(age<8 || dt<=0)return;
  const geometry=heartCloud.geometry, position=geometry.attributes.position.array;
  const attr=geometry.attributes.displacement,offset=attr.array;
  const radius=clamp(D*.081,26,104);
  const active=pointer.active && !document.hidden;
  const prev=previousPointer;
  const x=pointer.x, y=pointer.y;
  const dx=prev?x-prev.x:0,dy=prev?y-prev.y:0;
  const len2=dx*dx+dy*dy;
  const speed=Math.min(1,Math.sqrt(len2)/(dt*950));
  if(active && (!prev || (len2>1 && age-(ripples.at(-1)?.at??-1)>.115))){
    ripples.push({x,y,at:age,power:prev?.35+speed*.65:.8});
  }
  while(ripples.length && age-ripples[0].at>.76)ripples.shift();
  previousPointer=active?{x,y}:null;
  lens.updateMatrixWorld();
  heartCloud.updateMatrixWorld();
  const m=heartView.multiplyMatrices(lens.matrixWorldInverse,heartCloud.matrixWorld).elements;
  const focal=.5*H*lens.projectionMatrix.elements[5];
  const strength=smooth((age-8)/3)*(calm?.45:1);
  const omega=13,step=Math.min(.075,dt),decay=Math.exp(-omega*step);
  for(let i=0,j=0;i<position.length;i+=3,j+=2){
    const px=position[i],py=position[i+1],pz=position[i+2];
    const z=m[2]*px+m[6]*py+m[10]*pz;
    const distance=-m[14]-z;
    const x0=W*.5+focal*(m[0]*px+m[4]*py+m[8]*pz+m[12])/distance;
    const y0=H*.5-focal*(m[1]*px+m[5]*py+m[9]*pz+m[13])/distance;
    const depth=clamp(.64+.74*z/heartCloud.scale.x,.22,1.13);
    let tx=0,ty=0;
    if(active){
      // Swept segment keeps quick strokes continuous between frames.
      const lag=len2?clamp(((x-x0)*dx+(y-y0)*dy)/len2,0,1):0;
      const u=x0-x+dx*lag,v=y0-y+dy*lag;
      const d=Math.sqrt(u*u+v*v+.1),limit=radius*(.86+.21*depth);
      if(d<limit){
        const f=(limit-d)*(.92+speed*.38)*depth*(1-.28*lag)/d;
        tx=(u-.26*v)*f;ty=(v+.26*u)*f;
      }
    }
    for(const ring of ripples){
      const a=age-ring.at,u=x0-ring.x,v=y0-ring.y;
      const d=Math.sqrt(u*u+v*v+1),q=d/radius-.1-2.45*a;
      if(Math.abs(q)>.5)continue;
      const wave=radius*.19*Math.cos(q*8)*Math.exp(-q*q*14-a*4)*depth*ring.power/d;
      tx+=u*wave;ty+=v*wave;
    }
    // Closed-form critically damped spring, stable even at low frame rates.
    for(let axis=0;axis<2;axis++){
      const n=j+axis,goal=(axis?ty:tx)*strength;
      const delta=offset[n]-goal,b=springs[n]+omega*delta;
      offset[n]=goal+(delta+b*step)*decay;
      springs[n]=(springs[n]-omega*b*step)*decay;
    }
  }
  attr.needsUpdate=true;
  heartCloud.material.uniforms.viewport.value.set(W,H);
}

function makeHeart() {
  const points = [],
    tints = [],
    rays = [],
    sizes = [];
  for (let i = 0; i < (touch ? 8500 : 24000); i++) {
    // Find the heart surface in a random direction, then scatter inward.
    const v = V().randomDirection();
    let low = 0.02,
      high = 1.8;
    for (let j = 0; j < 12; j++) {
      const k = (low + high) * 0.5,
        x = v.x * k,
        y = v.y * k,
        z = v.z * k;
      const implicit =
        (x * x + 2.25 * z * z + y * y - 1) ** 3 -
        (x * x + 0.1125 * z * z) * y ** 3;
      if (implicit > 0) high = k;
      else low = k;
    }
    const shell = low * (i % 4 ? rand(0.91, 1.015) : Math.cbrt(Math.random()));
    points.push(
      v.x * shell * 0.92,
      (v.y * shell - 0.14) * 0.84,
      v.z * shell * 0.92,
    );
    const ray = V().randomDirection().multiplyScalar(rand(0.3, 2.4));
    rays.push(ray.x, ray.y, ray.z);
    const c = color(destinations[i % 13][3]);
    tints.push(c.r, c.g, c.b);
    sizes.push(rand(0.45, 2));
  }
  const geo = new THREE.BufferGeometry();
  for (const [key, list, dimension] of [
    ["position", points, 3],
    ["tint", tints, 3],
    ["ray", rays, 3],
    ["size", sizes, 1],
  ])
    geo.setAttribute(key, new THREE.Float32BufferAttribute(list, dimension));
  springs=new Float32Array(sizes.length*2);
  geo.setAttribute("displacement",new THREE.BufferAttribute(new Float32Array(springs.length),2).setUsage(THREE.DynamicDrawUsage));
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {viewport:{value:new THREE.Vector2(1,1)}, age: { value: 0 }, pixel: { value: 1 }, soft: { value: 1 } },
    vertexShader: `attribute vec2 displacement; uniform vec2 viewport; attribute vec3 tint,ray;attribute float size;uniform float age,pixel,soft;varying vec3 col;varying float strength;
 void main(){
 float t=clamp(age/4.,0.,1.);
 float settle=smoothstep(3.+.38*size,9.5+.8*size,age);
 vec3 p=mix(ray*(1.-pow(1.-t,3.))*1.45,position,settle);
 p.xy+=.015*soft*vec2(sin(age+ray.y*6.),cos(age+ray.x*6.));
 vec4 mv=modelViewMatrix*vec4(p,1.);
 gl_Position=projectionMatrix*mv;
 gl_Position.xy+=displacement*vec2(2.,-2.)/viewport*gl_Position.w;
 gl_PointSize=clamp(size*pixel*5./max(.4,-mv.z),1.,10.);
 col=mix(tint,mix(vec3(1.,.19,.39),vec3(.65,.29,1.),position.x*.45+.43)+tint*.24,settle);
 strength=mix(.08,.67,t)*smoothstep(.1,.9,age);
 }`,
    fragmentShader: `varying vec3 col;varying float strength;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(col,strength*exp(-18.*d*d));}`,
  });
  heartCloud = new THREE.Points(geo, m);
  heartCloud.frustumCulled = false;
  actors.add(heartCloud);
}
function finale(age, dt) {
  if (phase === "approach") {
    spinRate = 1 + smooth(age / 6) * 4;
    zoom = 1 + smooth(age / 6) * 0.63;
    warp = 0.12 * smooth(age / 6);
    if (age >= 6) {
      change("question");
      $("ask").hidden = false;
    }
  }
  if (phase === "dive") {
    if (age < 12.2) {
      const k = clamp(age / 11, 0, 1);
      zoom = 1.63 + (calm ? 1.5 : 12) * k ** 3;
      warp = 0.12 + k * k * (calm ? 0.12 : 0.86);
      spinRate = 5 + 9 * k;
      darkness = smooth((age - 8.3) / 2.6);
    } else {
      change("heart");
      darkness=0;
      zoom = 0.001;
      warp = 0;
      makeHeart();
      sfx("burst");
      trails.length = 0;
      fireworks.length = 0;
    }
  }
  if (phase === "heart") {
    const a = time - since,
      m = heartCloud.material.uniforms;
    m.age.value = a;
    m.soft.value = calm ? 0.12 : 1;
    m.pixel.value =
      (renderer.domElement.height / H) * clamp(D / 350, 1.65, 3.8);
    const radius =
      Math.min(D * 0.272, H * 0.255) *
      (1 + (calm ? 0.008 : 0.034) * Math.sin(a * 2.65));
    const scale = (4.5 * radius) / H;
    heartCloud.position.copy(
      worldPos(
        W * 0.5,
        lerp(H * 0.5, H * (H < 480 ? 0.29 : 0.325), smooth((a - 3) / 8)),
        4.85,
      ),
    );
    heartCloud.scale.setScalar(scale);
    heartCloud.rotation.y = Math.sin(a * 0.38) * (calm ? 0.05 : 0.48);
    interactHeart(a,dt);
    if (a >= 11.4 && !said) {
      said = true;
      $("farewell").hidden = false;
      $("phrase").textContent =
        pickVariant("ending");
    }
    if (said)
      $("phrase").style.opacity =
        smooth((a - 11.4) / 1.2) * (1 - smooth((a - 18) / 1.6));
    if (a >= 19.6) {
      $("phrase").hidden = true;
      $("signature").hidden = false;
    }
    if (a >= 34.6) $("again").hidden = false;
  }
}
function renderFinal(age) {
  if (phase === "dive") {
    if (age < 4.6) {
      halo(CX, CY, D * 0.11, "#fed39b", 0.3 * Math.sin(age * 0.68));
      pen.font = "17px Georgia";
      pen.fillStyle = "#ffe1ad";
      for (const p of letterChars) {
        const t = smooth((age - p.lag) / 3.5),
          a = t * 6;
        pen.globalAlpha = 1 - t;
        pen.fillText(
          p.c,
          CX + (p.x * Math.cos(a) - p.y * Math.sin(a)) * (1 - t),
          CY + (p.y * Math.cos(a) + p.x * Math.sin(a)) * (1 - t),
        );
      }
    }
    if (darkness > 0) {
      pen.globalCompositeOperation = "source-over";
      pen.globalAlpha = darkness;
      pen.fillStyle = "#010105";
      pen.fillRect(0, 0, W, H);
    }

  }
  if (phase === "heart") {
    const strength = calm ? 0.16 : 0.58;
    halo(CX, CY, D * 0.32, "#ffd7ab", strength * Math.exp(-age * 1.1));
    wave(
      CX,
      CY,
      D * 0.63 * (1 - Math.exp(-age * 0.8)),
      "#f7c0ff",
      strength * Math.exp(-age * 0.75),
    );
    halo(CX, H * 0.325, D * 0.263, "#cc216b", 0.22 * smooth((age - 6) / 5));
  }
}

function animate(now) {
  if (mode === "error") return;
  try {
    if (document.hidden) {
      last = now;
      frame = requestAnimationFrame(animate);
      return;
    }
    const ms = now - last;
    if (mode === "galaxy" && !reduced) {
      slow = ms > 54 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 18 && hd && !manual) selectQuality(false);
      else if (slow > 12 && !hd && scaleBudget > 0.66) {
        scaleBudget = Math.max(0.66, scaleBudget - 0.12);
        slow = 0;
        resize();
      }
    }
    const elapsed = Math.max(0, (now - last) / 1000),
      dt = Math.min(elapsed, 0.2);
    last = now;
    time += Math.min(elapsed, 0.2);
    audioUpdate(dt);
    if (mode === "intro") {
      camera.position.set(0, 0, 0);
      camera.lookAt(0, 0, -1);
      if (!painted) {
        renderer.render(scene, camera);
        painted = true;
      }
    } else if (mode === "tunnel") {
      const p = clamp((time - stateAt) / (reduced ? 2 : 5.2), 0, 1);
      camera.position.set(0, 0, 0);
      camera.lookAt(0, 0, -1);
      updateTunnel(dt, p);
      $("veil").style.opacity = smooth((p - 0.78) / 0.22);
      renderer.render(tunnelScene, camera);
      if (p >= 1) {
        tunnelLines.removeFromParent();
        tunnelLines.geometry.dispose();
        tunnelLines.material.dispose();
        tunnelLines = null;
        tunnelData.length = 0;
        mode = "arrival";
        stateAt = time;
      }
    } else {
      const fade = smooth((time - stateAt) / 2.6);
      if (mode === "arrival") {
        $("veil").style.opacity = 1 - fade;
        if (fade >= 1) {
          mode = "galaxy";
          $("hud").hidden = false;
        }
      }
      journey(now, dt);
    }
    frame = requestAnimationFrame(animate);
  } catch (e) {
    fail(e);
  }
}
try {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x030208);
  tunnelScene = new THREE.Scene();
  tunnelScene.background = new THREE.Color(0x030208);
  camera = new THREE.PerspectiveCamera(52, 1, 0.1, 700);
  renderer = new THREE.WebGLRenderer({
    antialias: !touch && innerWidth * innerHeight <= 4000000,
    alpha: false,
    powerPreference: touch ? "low-power" : "high-performance",
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  $("universe").append(renderer.domElement);

  createSky();
  setup();
  horizon.uniforms.grainTex.value = turbulence;
  capable =
    renderer.capabilities.isWebGL2 &&
    renderer.extensions.has("EXT_color_buffer_float");
  $("quality").hidden = !capable;
  $("quality").onclick = () => {
    manual = true;
    selectQuality(!hd);
  };
  selectQuality(!touch);
  window.addEventListener("resize", resize);
  renderer.domElement.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    fail(Error("Графический контекст потерян. Перезагрузи страницу."));
  });
  $("startButton").onclick = start;
  $("startButton").disabled = false;
  $("loading").textContent = "";
  frame = requestAnimationFrame(animate);
} catch (e) {
  fail(e);
}
