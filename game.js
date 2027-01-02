// Mar de Calaveras. Motor: engine.js de Enrique Rocha (MIT).
import { THREE, createWorld, createSound, createParticles, clamp, damp, angle } from './engine.js';
import { PBR_TEXTURES } from './pbr-textures.js';
const _v1=new THREE.Vector3(),_v2=new THREE.Vector3(),_q1=new THREE.Quaternion(),_e1=new THREE.Euler();
let lastHint='',lastShown='';
function stepHint(el,t){if(t===lastHint&&el.textContent===lastShown)return;lastHint=t;el.textContent=t;queueMicrotask(()=>lastShown=el.textContent);}
const $=id=>document.getElementById(id), canvas=$('view');
const world=createWorld(canvas,{palette:'dusk'}), {scene}=world;
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
const mat=(c,x={},o={})=>world.material(new THREE.MeshStandardMaterial({color:new THREE.Color(...c),roughness:.8,...o}),x);
// Texturas PBR locales y tileables. BaseColor usa sRGB; normal/roughness/AO permanecen lineales.
const PBR_REPEAT={wood:[2.2,1.6],stone:[2.4,2.4],sand:[2.8,2.8],cloth:[1.15,1.15],water:[110,110],leather:[2.8,2.8],metal:[2.4,2.4]};
const pbrMaps={};
for(const [set,maps] of Object.entries(PBR_TEXTURES)){
 const repeat=PBR_REPEAT[set]||[1,1], load=(slot)=>{if(!maps[slot])return null;const t=world.texture(maps[slot],{repeat:true,sharp:4});t.repeat.set(repeat[0],repeat[1]);t.colorSpace=slot==='base'?THREE.SRGBColorSpace:THREE.NoColorSpace;return t;};
 pbrMaps[set]={map:load('base'),normalMap:load('normal'),roughnessMap:load('roughness'),aoMap:load('ao'),metalnessMap:load('metalness')};
}
function pbrMat(c,set,params={},shader={}){
 const {normalStrength=.72,aoIntensity=.72,physical=false,...options}=params, maps=pbrMaps[set]||{};
 const Material=physical?THREE.MeshPhysicalMaterial:THREE.MeshStandardMaterial;
 const m=new Material({color:new THREE.Color(...c),roughness:.86,metalness:0,...options,
   map:maps.map||null,normalMap:maps.normalMap||null,roughnessMap:maps.roughnessMap||null,aoMap:maps.aoMap||null,metalnessMap:maps.metalnessMap||null,
   normalScale:new THREE.Vector2(normalStrength,normalStrength),aoMapIntensity:aoIntensity,envMapIntensity:physical?1.0:.72});
 return world.material(m,shader);
}
const pbrTex=(c,set,color='',o={},vertex='vO=position;')=>pbrMat(c,set,o,{vars:'varying vec3 vO;',vertex,color});
const mesh=(g,m,p,x=0,y=0,z=0)=>{if(m?.aoMap&&g.attributes?.uv&&!g.attributes.uv2)g.setAttribute('uv2',g.attributes.uv.clone());const o=new THREE.Mesh(g,m);o.position.set(x,y,z);o.castShadow=o.receiveShadow=true;p.add(o);return o};

// Océano PBR: micro-ondas en normal map, reflejos del entorno y variación de rugosidad.
const seaNormal=`{ vec2 p=vWP.xz; vec2 g=vec2(0.); for(int i=0;i<4;i++){ float f=.11*pow(2.1,float(i)); float a=float(i)*2.4; vec2 d=vec2(cos(a),sin(a)); float fade=smoothstep(1.,.25,length(fwidth(p))*f); g+=d*cos(dot(p,d)*f+uTime*(1.+float(i)*.5)+vnoise(p*f*.3)*3.)*.09*fade; } vec3 waveN=(viewMatrix*vec4(normalize(vec3(-g.x,1.,-g.y)),0.)).xyz; vec3 upN=(viewMatrix*vec4(vec3(0.,1.,0.),0.)).xyz; normal=normalize(normal+waveN-upN); }`;
// Malla del mar: densa cerca del jugador y muy amplia hacia el horizonte
function seaGeometry(){const g=new THREE.PlaneGeometry(2,2,150,150).rotateX(-Math.PI/2),p=g.attributes.position,far=u=>8000*(.045*u+.955*u**5);
 for(let i=0;i<p.count;i++)p.setXYZ(i,far(p.getX(i)),0,far(p.getZ(i)));return g;}
const sea=mesh(seaGeometry(),pbrMat([.012,.085,.11],'water',{physical:true,roughness:.09,metalness:.035,transparent:true,opacity:.72,forceSinglePass:true,clearcoat:.38,clearcoatRoughness:.13,normalStrength:.48,side:THREE.DoubleSide}, {normal:seaNormal,light:`{ vec3 V=normalize(vViewPosition); float fr=pow(1.-clamp(abs(dot(normal,V)),0.,1.),4.);
 vec3 R=inverseTransformDirection(reflect(-V,normal),viewMatrix); vec3 sky=mix(uHorizon,uZenith,clamp(R.y*1.6,0.,1.))+uSunCol*pow(max(dot(R,uSun),0.),220.)*3.;
 outgoingLight=mix(outgoingLight,sky,clamp(fr*.85+.04,0.,.8));
 float crest=smoothstep(.65,1.25,vWP.y)*smoothstep(.45,.75,vnoise(vWP.xz*.7+uTime*.3));
 outgoingLight=mix(outgoingLight,(uHorizon+uSunCol)*.4,crest*.6);
 if(diffuseColor.a<.99)diffuseColor.a=mix(diffuseColor.a,1.,max(fr,crest)); }`}),scene);
sea.castShadow=false;
// Oleaje: [dirección x, dirección z, frecuencia, velocidad, altura]
const SWELL=[[.86,.51,.065,.85,.6],[.94,.34,.11,1.1,.36],[-.4,.92,.17,1.4,.27],[.7,-.71,.23,1.8,.13]];
const wave=(x,z,t)=>{let y=0;for(const [dx,dz,f,v,a] of SWELL)y+=Math.sin((x*dx+z*dz)*f+t*v)*a;return y*(reducedMotion?.035:1);};
// El barco sigue la pendiente del agua bajo su casco, con suavizado
function floatShip(o,h,t,dt){
 const q=o.position,fx=Math.sin(h),fz=Math.cos(h),w=(f,r)=>wave(q.x+fx*f+fz*r,q.z+fz*f-fx*r,t);
 const bow=w(9,0),stern=w(-9,0),right=w(0,4.5),left=w(0,-4.5),k=Math.min(1,dt*3),u=o.userData;
 u.pitch=(u.pitch||0)+(-Math.atan((bow-stern)/18)*.8-(u.pitch||0))*k;
 u.roll=(u.roll||0)+(Math.atan((right-left)/9)*.6-(u.roll||0))*k;
 q.y+=((bow+stern+right+left)/4-q.y)*k; o.rotation.set(u.pitch,h,u.roll,'YXZ');
}

// Barcos con mapas de albedo, normales, rugosidad y AO reales.
const tex=(c,color,o={},vertex='vO=position;')=>mat(c,{vars:'varying vec3 vO;',vertex,color},o);
const wood=pbrMat([.78,.57,.37],'wood',{roughness:.82,normalStrength:.78}),
      deck=pbrMat([.96,.82,.61],'wood',{roughness:.78,normalStrength:.82}),
      hull=pbrMat([.64,.29,.17],'wood',{roughness:.74,normalStrength:.9}),
      iron=pbrMat([.12,.15,.17],'metal',{metalness:.88,roughness:.42,normalStrength:.36,aoIntensity:.5}), gold=pbrMat([.9,.57,.2],'metal',{metalness:.86,roughness:.31,normalStrength:.24,aoIntensity:.5});
function ship(sailColor){
 const s=new THREE.Group(), sm=pbrMat(sailColor,'cloth',{side:THREE.DoubleSide,roughness:.93,normalStrength:.42,aoIntensity:.45},{vars:'varying vec3 vO;',vertex:'vO=position; transformed.z+=sin(uTime*1.25+position.x*1.7+position.y*.45)*.16*max(position.y+.2,0.);',color:'{ vec2 q=vO.xy; float seam=smoothstep(.0,.05,abs(fract(q.x*1.6)-.5)); diffuseColor.rgb*=(.86+.18*seam)*(.96+.06*vnoise(q*45.)); }'});
 const sh=new THREE.Shape(); sh.moveTo(-1.6,-3.6); sh.lineTo(1.6,-3.6); sh.quadraticCurveTo(2.2,1,0,5); sh.quadraticCurveTo(-2.2,1,-1.6,-3.6);
 mesh(new THREE.ExtrudeGeometry(sh,{depth:1.4,bevelThickness:.4,bevelSize:.25}).rotateX(Math.PI/2),hull,s,0,1.3,0);
 mesh(new THREE.BoxGeometry(2.8,.1,5.4),deck,s,0,1.75,-.6); const rail=(x1,z1,x2,z2)=>{const l=Math.hypot(x2-x1,z2-z1), r=mesh(new THREE.BoxGeometry(.14,.12,l),wood,s,(x1+x2)/2,2.45,(z1+z2)/2); r.rotation.y=Math.atan2(x2-x1,z2-z1); for(let k=0;k<=4;k++)mesh(new THREE.BoxGeometry(.1,.7,.1),wood,s,x1+(x2-x1)*k/4,2.1,z1+(z2-z1)*k/4)};
 for(const k of [-1,1]){ rail(1.75*k,-3.5,1.75*k,1); rail(1.75*k,1,0,4.7); } rail(-1.75,-3.5,1.75,-3.5);
 for(const [z,h] of [[1.4,8],[-1.4,6.6]]){ mesh(new THREE.CylinderGeometry(.11,.16,h),wood,s,0,1.7+h/2,z);
  for(const [y,w] of [[h*.55,4.4],[h*.88,3]]){ const g=new THREE.PlaneGeometry(w,h*.3,12,4), p=g.attributes.position; for(let i=0;i<p.count;i++)p.setZ(i,Math.cos(p.getX(i)/w*Math.PI)*.7); g.computeVertexNormals(); mesh(g,sm,s,0,1.7+y,z+.1); } }
 mesh(new THREE.BoxGeometry(1.4,.8,.05),iron,s,0,10.2,1.4);
 for(const x of [-1.7,1.7]) for(const z of [-1.6,0,1.6]) mesh(new THREE.CylinderGeometry(.18,.22,.9).rotateZ(Math.PI/2),iron,s,x,1.7,z);
 // Cañones laterales: silueta legible y detalles de bronce.
 for(const side of [-1,1]) for(const z of [-1.8,.35]){
  mesh(new THREE.BoxGeometry(.72,.13,.48),wood,s,side*1.25,1.95,z);
  const barrel=mesh(new THREE.CylinderGeometry(.105,.16,.78,12),iron,s,side*1.48,2.12,z); barrel.rotation.z=Math.PI/2;
  const muzzle=mesh(new THREE.TorusGeometry(.13,.025,6,12),gold,s,side*1.88,2.12,z); muzzle.rotation.y=Math.PI/2;
 }
 // Jarcia visible entre mástiles, cubierta y bordas.
 const rope=(a,b,r=.018)=>{const curve=new THREE.CatmullRomCurve3([new THREE.Vector3(...a),new THREE.Vector3((a[0]+b[0])/2,(a[1]+b[1])/2-.12,(a[2]+b[2])/2),new THREE.Vector3(...b)]);mesh(new THREE.TubeGeometry(curve,8,r,5,false),wood,s);};
 rope([-1.7,1.9,-3.1],[0,9.9,-1.4]); rope([1.7,1.9,-3.1],[0,9.9,-1.4]);
 rope([-1.7,1.9,1.4],[0,11.5,1.4]); rope([1.7,1.9,1.4],[0,11.5,1.4]);
 // Cofre de cubierta, cabos enrollados y faroles de popa.
 // Cubierta termina en y = 1.80 -> apoyamos caja y cabos exactamente sobre ella (sin flotar).
 const crate=mesh(new THREE.BoxGeometry(.7,.55,.7),wood,s,-.72,2.075,-2.75); crate.rotation.y=.25;
 for(let layer=0;layer<2;layer++){
   const coil=mesh(new THREE.TorusGeometry(.28-layer*.045,.052,8,20),wood,s,.72,1.852+layer*.075,-2.75);
   coil.rotation.x=Math.PI/2;
 }
 const lamp=mat([.95,.42,.12],{},{emissive:new THREE.Color(1,.22,.045),emissiveIntensity:2.4});
 for(const side of [-1,1]){const stem=mesh(new THREE.BoxGeometry(.06,.52,.06),iron,s,side*1.25,2.65,-3.2);const light=mesh(new THREE.SphereGeometry(.13,10,8),lamp,s,side*1.25,2.88,-3.2);}
 // Pequeña bandera pirata en el mástil de proa.
 const flagG=new THREE.BufferGeometry(); flagG.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,1.25,-.12,.04,.05,-.72,0],3)); flagG.computeVertexNormals();
 const flagMaterial=mat([.42,.035,.035],{},{side:THREE.DoubleSide});mesh(flagG,flagMaterial,s,.05,10.2,1.4);s.userData.sailMaterial=sm;s.userData.flagMaterial=flagMaterial;
 // Combina las piezas estáticas por material: el barco conserva detalle, pero usa pocas llamadas de dibujo.
 const batches=new Map(); s.updateMatrixWorld(true);
 for(const part of [...s.children])if(part.isMesh){let g=part.geometry.clone();if(g.index)g=g.toNonIndexed();g.applyMatrix4(part.matrix);let list=batches.get(part.material);if(!list)batches.set(part.material,list=[]);list.push(g);s.remove(part);}
 for(const [material,parts] of batches){const attrs=['position','normal'];if(parts.every(g=>g.getAttribute('uv')))attrs.push('uv');const merged=new THREE.BufferGeometry();for(const name of attrs){const size=parts.reduce((n,g)=>n+g.getAttribute(name).count*g.getAttribute(name).itemSize,0),item=parts[0].getAttribute(name).itemSize,array=new Float32Array(size);let at=0;for(const g of parts){const a=g.getAttribute(name);array.set(a.array,at);at+=a.array.length;}merged.setAttribute(name,new THREE.BufferAttribute(array,item));}if(material.aoMap&&merged.attributes.uv)merged.setAttribute('uv2',merged.attributes.uv.clone());merged.computeBoundingSphere();const combined=new THREE.Mesh(merged,material);combined.castShadow=combined.receiveShadow=true;s.add(combined);}
 s.scale.setScalar(2.3); scene.add(s); return s;
}
// Tripulación enemiga: personajes low-poly individuales (capitán + 1 o 2 marineros).
const skinMat=mat([.56,.31,.19]), shirtMat=pbrMat([.12,.22,.34],'cloth',{roughness:.94,normalStrength:.32,aoIntensity:.45}), redCoat=pbrMat([.38,.045,.035],'cloth',{roughness:.94,normalStrength:.34,aoIntensity:.48}),
      trouserMat=pbrMat([.09,.1,.13],'cloth',{roughness:.96,normalStrength:.3,aoIntensity:.42}), bootMat=pbrMat([.18,.075,.035],'leather',{roughness:.86,normalStrength:.46,aoIntensity:.65}), hatMat=pbrMat([.055,.045,.04],'cloth',{roughness:.97,normalStrength:.28,aoIntensity:.4}),
      scarfMat=pbrMat([.66,.12,.055],'cloth',{roughness:.94,normalStrength:.32,aoIntensity:.4}), eyeMat=mat([.018,.014,.012]), steelMat=pbrMat([.58,.68,.72],'metal',{metalness:.9,roughness:.32,normalStrength:.3,aoIntensity:.45});
function mergeCharacterParts(group){
 group.updateMatrixWorld(true);const batches=new Map();
 for(const part of [...group.children])if(part.isMesh){let g=part.geometry.clone();if(g.index)g=g.toNonIndexed();g.applyMatrix4(part.matrix);let list=batches.get(part.material);if(!list)batches.set(part.material,list=[]);list.push(g);group.remove(part);}
 for(const [material,parts] of batches){
  const merged=new THREE.BufferGeometry(),attrs=['position','normal'];
  if(parts.every(g=>g.getAttribute('uv')))attrs.push('uv');
  for(const name of attrs){const total=parts.reduce((n,g)=>n+g.getAttribute(name).array.length,0),array=new Float32Array(total);let at=0;for(const g of parts){const a=g.getAttribute(name);array.set(a.array,at);at+=a.array.length;}merged.setAttribute(name,new THREE.BufferAttribute(array,parts[0].getAttribute(name).itemSize));}
  if(material.aoMap&&merged.attributes.uv)merged.setAttribute('uv2',merged.attributes.uv.clone());
  merged.computeBoundingSphere();const combined=new THREE.Mesh(merged,material);combined.castShadow=true;combined.receiveShadow=true;group.add(combined);
 }
}
function pirateModel(role='crew',coat=[.12,.22,.34]){
 const root=new THREE.Group(), coatMaterial=role==='captain'?redCoat:pbrMat(coat,'cloth',{roughness:.94,normalStrength:.32,aoIntensity:.45}), arms=[],legs=[];
 const torso=mesh(new THREE.CylinderGeometry(.22,.3,.68,7),coatMaterial,root,0,.78,0); torso.rotation.z=-.04;
 for(const side of [-1,1]){
  const legRig=new THREE.Group();legRig.position.set(side*.115,.43,0);root.add(legRig);legs.push(legRig);
  const leg=mesh(new THREE.CylinderGeometry(.085,.11,.42,6),trouserMat,legRig,0,-.2,0);
  mesh(new THREE.BoxGeometry(.2,.12,.3),bootMat,legRig,0,-.39,.06);
  const arm=new THREE.Group(); arm.position.set(side*.28,1.02,0); root.add(arm); arms.push(arm);
  const limb=mesh(new THREE.CylinderGeometry(.075,.095,.48,6),coatMaterial,arm,0,-.19,0); limb.rotation.z=side*-.17;
  mesh(new THREE.SphereGeometry(.085,7,6),skinMat,arm,0,-.42,.015);
 }
 mesh(new THREE.SphereGeometry(.205,9,7),skinMat,root,0,1.34,0);
 mesh(new THREE.SphereGeometry(.21,8,6),hatMat,root,0,1.5,0).scale.set(1.3,.28,1.2);
 const hat=mesh(new THREE.ConeGeometry(.2,.22,3),hatMat,root,0,1.65,0);hat.rotation.y=.35;
 mesh(new THREE.BoxGeometry(.16,.055,.025),eyeMat,root,0,1.36,.19);
 mesh(new THREE.BoxGeometry(.3,.09,.24),scarfMat,root,0,1.05,.02);
 // Cutlass sheathed at the belt; each sailor keeps his own visible model.
 const sheath=mesh(new THREE.BoxGeometry(.055,.38,.06),bootMat,root,.22,.62,-.12); sheath.rotation.z=-.45;
 const blade=mesh(new THREE.BoxGeometry(.035,.48,.025),steelMat,root,.34,.68,-.12); blade.rotation.z=-.45;
 const guard=mesh(new THREE.BoxGeometry(.18,.045,.055),gold,root,.31,.46,-.12);guard.rotation.z=-.45;
 arms.forEach(mergeCharacterParts);legs.forEach(mergeCharacterParts);mergeCharacterParts(root);
 root.userData.role=role;root.userData.hp=role==='captain'?80:55;root.userData.arms=arms;root.userData.legs=legs;root.userData.phase=R(0,6.28);
 root.userData.animate=(t,walking=false)=>{const p=t*2.7+root.userData.phase;root.position.y=(root.userData.baseY||0)+Math.sin(t*2.1+root.userData.phase)*.035;arms[0].rotation.z=.08+Math.sin(p+(walking?0:1))*(walking?.34:.09);arms[1].rotation.z=-.08-Math.sin(p+1.4)*(walking?.34:.09);legs[0].rotation.x=Math.sin(p)*(walking?.48:.055);legs[1].rotation.x=-Math.sin(p)*(walking?.48:.055);if(walking){root.position.x=(root.userData.baseX||root.position.x)+Math.sin(t*.9+root.userData.phase)*.14;root.position.z=(root.userData.baseZ||root.position.z)+Math.cos(t*.9+root.userData.phase)*.12;}};
 return root;
}
function addEnemyCrew(f){
 const captain=pirateModel('captain');captain.position.set(0,1.78,-2.65);captain.userData.baseY=1.78;captain.userData.baseX=captain.position.x;captain.userData.baseZ=captain.position.z;f.o.add(captain);f.crew.push(captain);f.captain=captain;
 const count=1+Math.floor(Math.random()*2);
 for(let i=0;i<count;i++){const sailor=pirateModel('crew',i? [.12,.2,.16]:[.16,.19,.25]);sailor.position.set(i===0?-.92:.92,1.78,.15+(i*.8));sailor.userData.baseY=1.78;sailor.userData.baseX=sailor.position.x;sailor.userData.baseZ=sailor.position.z;f.o.add(sailor);f.crew.push(sailor);}
}
const me={o:ship([.75,.62,.42]),h:Math.PI,v:0}, p=me.o.position;
const playerHullMat=hull.clone();me.o.traverse(o=>{if(o.isMesh&&o.material===hull)o.material=playerHullMat;});
const playerHullBase=playerHullMat.color.clone(); // color elegido, antes del desgaste

const wheel=new THREE.Group(); wheel.position.set(0,2.45,-2.1); me.o.add(wheel); mesh(new THREE.TorusGeometry(.42,.05,8,24),wood,wheel);
for(let i=0;i<4;i++) mesh(new THREE.BoxGeometry(1.05,.05,.05),wood,wheel).rotation.z=i*Math.PI/4;
mesh(new THREE.BoxGeometry(.15,.7,.15),wood,me.o,0,2.1,-2);
const man={x:0,z:-3,yaw:0,pitch:-.08,helm:false,bob:0}, keys=new Set();
me.crew=[]; let crewRole=0, shipStyle=0;
const touchMove={x:0,y:0};
const axisX=k=>clamp(k('KeyD','ArrowRight')-k('KeyA','ArrowLeft')+touchMove.x,-1,1);
const axisY=k=>clamp(k('KeyW','ArrowUp')-k('KeyS','ArrowDown')+touchMove.y,-1,1);
let swordEquipped=false,swordCooldown=0,swordSwing=0,swordDrawAmount=0,boardedEnemy=null,boardedLocal=new THREE.Vector3();
const hands=[null,null];
// Sprint: Shift en PC, o joystick a fondo en móvil.
const wantsSprint=()=>keys.has('ShiftLeft')||keys.has('ShiftRight')||Math.hypot(touchMove.x,touchMove.y)>.88;
const JUMP_BUFFER=.12;
addEventListener('keydown',e=>{ if(/^(Arrow|Space)/.test(e.code))e.preventDefault(); keys.add(e.code); if(!e.repeat)act(e.code); });
addEventListener('keyup',e=>keys.delete(e.code)); addEventListener('blur',()=>keys.clear());
function act(c){ if(c==='KeyJ')jump(); if(c==='KeyE')use(); if(c==='KeyR')upgrade(); if(c==='KeyP')togglePause(); if(c==='Digit1'||c==='Numpad1')toggleSword(); if(c==='KeyF')attackSword(); if(c==='KeyM')missionAction(); if(c==='KeyH')hireCrew(); if(c==='KeyG')assignCrew(); if(c==='KeyC'&&!diving)customizeShip(); }
let noticeTimer=0;
function setNotice(message,seconds=2.2){const el=$('hint');el.textContent=message;noticeTimer=Math.max(noticeTimer,seconds);el.classList.add('show');}
const nearHelm=()=>Math.hypot(man.x,man.z+2.7)<1.1;
function use(){
 if(!on)return;
 if(diving){const cave=seaCaves.find(c=>!c.found&&c.position.distanceTo(sw)<5.5);if(cave){cave.found=true;cave.group.visible=false;discoveredCaves.add(cave.id);saveWorldProgress();if(cave.cache)cave.cache.visible=false;deepCachesFound++;loot+=5;o2=Math.min(40,o2+12);sound.note(880,{level:.25,last:.6});setNotice('¡Cueva submarina descubierta! +5 botín y oxígeno.',3);hud();}else setNotice('Busca los cristales azules dentro de las cuevas.',1.8);return;}
 if(land){const altar=relics.find(r=>!r.found&&Math.hypot(sw.x-r.position.x,sw.z-r.position.z)<4.2);if(altar){altar.found=true;altar.group.visible=false;relicsFound++;loot+=4;hp=Math.min(100,hp+10);sound.note(1046,{level:.24,last:.7});setNotice('¡Reliquia antigua descubierta! +4 de botín',3.2);hud();}else setNotice('Explora las ruinas y busca un altar brillante.',1.8);return;}
 if(away())return;
 if(man.helm)man.helm=false; else if(nearHelm()){ man.helm=true; man.x=0; man.z=-2.8; man.yaw=0; }
 }
canvas.style.touchAction='none';
const full=()=>{ const d=document, el=d.documentElement; try{ (d.fullscreenElement?d.exitFullscreen():el.requestFullscreen?el.requestFullscreen():el.webkitRequestFullscreen?.())?.catch?.(()=>{}) }catch{} }; $('full').onclick=full;$('swordSlot').addEventListener('click',toggleSword);
const look=(dx,dy)=>{ const d=.004*gfx.sens; man.yaw-=dx*d; man.pitch=clamp(man.pitch-dy*d,-1.2,1.2); };
let drag=null;
canvas.addEventListener('pointerdown',e=>{ drag=[e.pointerId,e.clientX,e.clientY]; if(e.pointerType==='mouse'){ try{canvas.requestPointerLock()?.catch?.(()=>{})}catch{} } });
addEventListener('pointerup',e=>{ if(drag&&drag[0]===e.pointerId)drag=null; });
addEventListener('pointermove',e=>{ if(document.pointerLockElement===canvas) look(e.movementX,e.movementY); else if(drag&&drag[0]===e.pointerId){ look((e.clientX-drag[1])*1.8,(e.clientY-drag[2])*1.8); drag[1]=e.clientX; drag[2]=e.clientY; } });
for(const b of document.querySelectorAll('[data-k]')){ const k=b.dataset.k; b.onpointerdown=e=>{e.preventDefault();keys.add(k);act(k);}; b.onpointerup=b.onpointercancel=b.onpointerleave=()=>keys.delete(k); }
// Botón táctil para descender: solo visible al bucear, a la izquierda del botón de saltar.
$('pad').insertAdjacentHTML('beforeend','<button id="downButton" aria-label="Descender" title="Bajar" hidden style="right:136px;font-size:24px">↓</button>');
let downPointer=null;
const releaseDown=()=>{if(downPointer!==null){downPointer=null;keys.delete('KeyC');}};
$('downButton').onpointerdown=e=>{e.preventDefault();downPointer=e.pointerId;keys.add('KeyC');};
$('downButton').onpointerup=$('downButton').onpointercancel=$('downButton').onpointerleave=releaseDown;
// Joystick analógico para Android: ocho direcciones y magnitud gradual.
const stick=$('joystick'), stickKnob=$('joystickKnob');let stickPointer=null;
function moveStick(e){if(stickPointer!==e.pointerId)return;const r=stick.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2,rad=r.width*.36;let dx=e.clientX-cx,dy=e.clientY-cy,d=Math.hypot(dx,dy)||1;if(d>rad){dx=dx/d*rad;dy=dy/d*rad;d=rad;}const raw=Math.min(1,d/rad),dead=.12,mag=raw<=dead?0:(raw-dead)/(1-dead);touchMove.x=dx/rad*mag;touchMove.y=-dy/rad*mag;stickKnob.style.transform=`translate(${dx}px,${dy}px)`;}
if(stick){stick.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();stickPointer=e.pointerId;stick.setPointerCapture?.(e.pointerId);moveStick(e);});stick.addEventListener('pointermove',e=>{if(stickPointer===e.pointerId){e.preventDefault();moveStick(e);}});const release=e=>{if(stickPointer===e.pointerId){stickPointer=null;touchMove.x=touchMove.y=0;stickKnob.style.transform='translate(0,0)';}};stick.addEventListener('pointerup',release);stick.addEventListener('pointercancel',release);stick.addEventListener('lostpointercapture',()=>{stickPointer=null;touchMove.x=touchMove.y=0;stickKnob.style.transform='translate(0,0)';});}

// islas y cofres
let seed=1234567, rnd01=()=>{seed=(seed*16807)%2147483647;return seed/2147483647;};
const R=(a,b)=>a+rnd01()*(b-a), sand=pbrTex([.82,.72,.57],'sand',`{ vec2 q=vWP.xz; float big=fbm(q*.18), fine=vnoise(q*9.), rip=sin(q.x*3.+q.y*1.2+fbm(q*.6)*7.); diffuseColor.rgb*=.86+.16*big+.10*(fine-.5)+.04*rip; diffuseColor.rgb*=1.-.35*smoothstep(.65,.05,vWP.y)*step(-3.,vWP.y); float grass=smoothstep(.9,1.7,vWP.y+fbm(q*.5)*1.4-.7); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.045,.14,.025)*(.5+1.1*vnoise(q*4.)),grass); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.8,.72,.55),step(.93,vnoise(q*5.+7.))); }`,{roughness:.94,normalStrength:.72}), leaf=tex([.05,.2,.035],'diffuseColor.rgb*=.6+.8*vnoise(vec2(vO.y*9.,vO.x*3.)); diffuseColor.rgb*=1.+.6*smoothstep(.09,0.,abs(vO.x));',{side:THREE.DoubleSide},'vO=position; transformed.x+=sin(uTime*1.1+position.x*1.8+position.y)*max(position.y,0.)*.045;'),
 rock=pbrTex([.82,.81,.75],'stone','diffuseColor.rgb*=.88+.22*fbm(vO.xy*2.5+vO.z*1.7);',{roughness:.97,flatShading:true,normalStrength:.82}), trunk=pbrTex([.66,.52,.36],'wood','diffuseColor.rgb*=.9+.15*vnoise(vO.xy*14.);',{roughness:.9,normalStrength:.7});
const isles=[], islandDummy=new THREE.Object3D();
// Los grupos se separan por sectores angulares: Three.js puede descartar un sector
// completo cuando su esfera de límites queda fuera de la cámara o de la sombra.
const ISLAND_SECTORS=6;
// Costas irregulares y acantilados facetados: más silueta sin perder el presupuesto móvil.
const islandGeometry=new THREE.SphereGeometry(1,36,20,0,Math.PI*2,0,Math.PI*.52), islandFarGeometry=new THREE.SphereGeometry(1,12,8,0,Math.PI*2,0,Math.PI*.52);
for(const geo of [islandGeometry,islandFarGeometry]){const a=geo.attributes.position;for(let i=0;i<a.count;i++){const x=a.getX(i),y=a.getY(i),z=a.getZ(i),n=Math.sin(x*13+z*7)*.025+Math.sin(x*29-z*19)*.012;a.setXYZ(i,x*(1+n),y+(Math.abs(y)<.7?n*.6:0),z*(1+n));}geo.computeVertexNormals();}
const trunkGeometry=new THREE.CylinderGeometry(.2,.36,6,8,8);
{
 const a=trunkGeometry.attributes.position;
 for(let i=0;i<a.count;i++){const y=(a.getY(i)+3)/6;a.setX(i,a.getX(i)+y*y*.9);a.setZ(i,a.getZ(i)+Math.sin(y*Math.PI)*.22);}
 trunkGeometry.computeVertexNormals();
}
const leafGeometry=new THREE.ConeGeometry(.58,4.5,5,2).rotateX(Math.PI/2);
const rockGeometry=new THREE.IcosahedronGeometry(1,1);
const peakGeometry=new THREE.IcosahedronGeometry(1,2);
{
 const a=peakGeometry.attributes.position;
 for(let i=0;i<a.count;i++){const x=a.getX(i),y=a.getY(i),z=a.getZ(i),n=1+Math.sin(x*9+z*13+y*7)*.13+Math.sin(x*21-y*16+z*11)*.055;a.setXYZ(i,x*n,y*(1+Math.sin(x*7+z*5)*.12),z*n);}
 peakGeometry.computeVertexNormals();
}
const shrubGeometry=new THREE.IcosahedronGeometry(1,1);
const islandParts=Array.from({length:ISLAND_SECTORS},()=>({island:[],trunk:[],leaf:[],rock:[],shrub:[],peak:[]}));
const islandBatches=[];
function addSectorBatch(geometry,material,matrices,receiveShadow=true,lod='prop'){
 if(!matrices.length)return null;
 if(material?.aoMap&&geometry.attributes?.uv&&!geometry.attributes.uv2)geometry.setAttribute('uv2',geometry.attributes.uv.clone());
 const batch=new THREE.InstancedMesh(geometry,material,matrices.length);
 matrices.forEach((matrix,i)=>batch.setMatrixAt(i,matrix));
 batch.instanceMatrix.needsUpdate=true;
 batch.castShadow=lod==='near'||lod==='prop';batch.receiveShadow=receiveShadow;batch.frustumCulled=true;
 batch.computeBoundingSphere();batch.userData.lod=lod;
 if(batch.boundingSphere){batch.userData.cullCenter=batch.boundingSphere.center.clone();batch.userData.cullRadius=batch.boundingSphere.radius;}
 scene.add(batch);islandBatches.push(batch);return batch;
}
for(let i=0;i<26;i++){
 const a=i*2.4,d=115+i*36,x=Math.sin(a)*d,z=Math.cos(a)*d,r=i%5===0?R(22,27):R(10,18);isles.push({x,z,r,major:i%5===0});
 const sector=((Math.floor((Math.atan2(x,z)+Math.PI)/(Math.PI*2)*ISLAND_SECTORS)%ISLAND_SECTORS)+ISLAND_SECTORS)%ISLAND_SECTORS;
 const parts=islandParts[sector];
 islandDummy.position.set(x,-.4,z);islandDummy.rotation.set(0,0,0);islandDummy.scale.set(r,r*.22,r);islandDummy.updateMatrix();parts.island.push(islandDummy.matrix.clone());
 for(let n=0;n<(i%5===0?8:4);n++){
  const tx=R(-r,r)*.36,tz=R(-r,r)*.36,treeY=r*.17,tilt=R(-.2,.2),tree=new THREE.Object3D();
  tree.position.set(x+tx,treeY,z+tz);tree.rotation.z=tilt;tree.updateMatrix();
  islandDummy.position.set(0,3,0);islandDummy.rotation.set(0,0,0);islandDummy.scale.set(1,1,1);islandDummy.updateMatrix();
  parts.trunk.push(tree.matrix.clone().multiply(islandDummy.matrix));
  for(let k=0;k<7;k++){
   const branch=new THREE.Object3D();branch.position.set(0,5.55,0);branch.rotation.set(.08+R(-.12,.12),k*Math.PI*2/7,.16);branch.scale.set(.9,R(.78,1.08),.82);branch.updateMatrix();
   parts.leaf.push(tree.matrix.clone().multiply(branch.matrix));
  }
 }
 // Picos de roca en las islas principales y espolones pequeños en las secundarias.
 const peakCount=i%5===0?4:(i%4===0?2:1);
 for(let n=0;n<peakCount;n++){
  const h=R(5.5,10.5), peak=new THREE.Object3D();
  peak.position.set(x+R(-r*.22,r*.22),h*.42,z+R(-r*.22,r*.22));
  peak.rotation.set(R(-.12,.12),R(0,6.28),R(-.1,.1));
  peak.scale.set(R(r*.22,r*.34),h,R(r*.2,r*.32));peak.updateMatrix();parts.peak.push(peak.matrix.clone());
 }
 for(let n=0;n<(i%5===0?34:20);n++){
  const a=R(0,6.28),dist=R(.25,.98)*r,y=-.4+.22*Math.sqrt(Math.max(0,r*r-dist*dist)),big=n<8,size=R(big?.45:.35,big?1.55:.95);
  islandDummy.position.set(x+Math.sin(a)*dist,y+(big?0:.2),z+Math.cos(a)*dist);islandDummy.rotation.set(R(0,3),R(0,3),0);islandDummy.scale.set(size,size*.65,size);islandDummy.updateMatrix();
  (big?parts.rock:parts.shrub).push(islandDummy.matrix.clone());
 }
}
for(const parts of islandParts){
 addSectorBatch(islandGeometry,sand,parts.island,true,'near');
 addSectorBatch(islandFarGeometry,sand,parts.island,false,'far');
 addSectorBatch(trunkGeometry,trunk,parts.trunk,false,'prop');
 addSectorBatch(leafGeometry,leaf,parts.leaf,false,'prop');
 addSectorBatch(rockGeometry,rock,parts.rock,true,'prop');
 addSectorBatch(shrubGeometry,leaf,parts.shrub,false,'prop');
 addSectorBatch(peakGeometry,rock,parts.peak,true,'prop');
}

// Mundo procedural persistente: sectores deterministas, streaming, culling y LOD.
const WORLD_SAVE_KEY='mar-de-calaveras-world-v3';
const openedChests=new Set(),discoveredCaves=new Set();
try{const data=JSON.parse(localStorage.getItem(WORLD_SAVE_KEY)||'{}');for(const id of data.opened||[])openedChests.add(id);for(const id of data.caves||[])discoveredCaves.add(id);}catch{}
function saveWorldProgress(){try{localStorage.setItem(WORLD_SAVE_KEY,JSON.stringify({opened:[...openedChests].slice(-1200),caves:[...discoveredCaves].slice(-600)}));}catch{}}
const worldChunks=new Map(),CHUNK_SIZE=920,CHUNK_RADIUS=2,seaCaves=[];

const caveLightA=new THREE.PointLight(0x2be7ff,0,34,1.6);
const caveLightB=new THREE.PointLight(0x1bd0c2,0,28,1.7);
const shipLanternLight=new THREE.PointLight(0xffa03d,0,36,1.6);
const hemiFill=new THREE.HemisphereLight(0x88bfff,0x1d3b4d,.35);
scene.add(caveLightA,caveLightB,shipLanternLight,hemiFill);
const chunkIslandGeometry=new THREE.SphereGeometry(1,16,10);
function addChunkInstances(root,geometry,material,matrices,cast=true,receive=true){if(!matrices.length)return null;if(material?.aoMap&&geometry.attributes?.uv&&!geometry.attributes.uv2)geometry.setAttribute('uv2',geometry.attributes.uv.clone());const batch=new THREE.InstancedMesh(geometry,material,matrices.length);matrices.forEach((m,i)=>batch.setMatrixAt(i,m));batch.instanceMatrix.needsUpdate=true;batch.castShadow=cast;batch.receiveShadow=receive;batch.frustumCulled=true;batch.computeBoundingSphere();root.add(batch);return batch;}
const caveStone=pbrMat([.62,.68,.72],'stone',{roughness:.99,flatShading:true,normalStrength:.65}),caveGlow=mat([.08,.62,.8],{},{emissive:new THREE.Color(.02,.42,.8),emissiveIntensity:2.8});
function chunkRandom(seed){let x=seed|0;return()=>{x=(x+0x6D2B79F5)|0;let t=Math.imul(x^(x>>>15),1|x);t^=t+Math.imul(t^(t>>>7),61|t);return((t^(t>>>14))>>>0)/4294967296;};}
function makeChunk(cx,cz){
 const key=cx+','+cz;if(worldChunks.has(key))return;
 const rnd=chunkRandom((cx*73856093)^(cz*19349663)^0x51f15e),root=new THREE.Group(),caves=new THREE.Group();
 const chunkIsles=[],chunkChests=[],chunkSeaCaves=[],islandMatrices=[],trunkMatrices=[],leafMatrices=[],rockMatrices=[];
 const count=1+Math.floor(rnd()*2),dummy=new THREE.Object3D();
 const floorGeo=new THREE.PlaneGeometry(CHUNK_SIZE,CHUNK_SIZE,18,18).rotateX(-Math.PI/2),fa=floorGeo.attributes.position;
 for(let i=0;i<fa.count;i++){const wx=cx*CHUNK_SIZE+fa.getX(i),wz=cz*CHUNK_SIZE+fa.getZ(i);fa.setY(i,-28+Math.sin(wx*.045)*3+Math.cos(wz*.06)*3);}
 floorGeo.computeVertexNormals();const floorMesh=mesh(floorGeo,rock,caves,(cx+.5)*CHUNK_SIZE,-27,(cz+.5)*CHUNK_SIZE);floorMesh.receiveShadow=false;
 for(let n=0;n<count;n++){
  const x=cx*CHUNK_SIZE+(rnd()-.5)*CHUNK_SIZE*.78,z=cz*CHUNK_SIZE+(rnd()-.5)*CHUNK_SIZE*.78,r=12+rnd()*18,major=r>24;
  dummy.position.set(x,-.45,z);dummy.rotation.set(0,0,0);dummy.scale.set(r,r*.23,r);dummy.updateMatrix();islandMatrices.push(dummy.matrix.clone());
  chunkIsles.push({x,z,r,major,chunk:key});
  const chest=new THREE.Group();mesh(new THREE.BoxGeometry(1.45,.82,1),wood,chest);mesh(new THREE.CylinderGeometry(.48,.48,1.5,10).rotateZ(Math.PI/2),deck,chest,0,.4,0);mesh(new THREE.BoxGeometry(.22,.95,1.05),gold,chest,0,.12,0);
  chest.position.set(x+Math.sin(n*2.4)*(r+3),.55,z+Math.cos(n*2.4)*(r+3));chest.userData.saveId=`${key}:chest:${n}`;chest.visible=!openedChests.has(chest.userData.saveId);root.add(chest);chests.push(chest);chunkChests.push(chest);
  for(let t=0;t<(major?3:1);t++){
   const a=rnd()*Math.PI*2,d=r*.55*rnd(),tx=x+Math.sin(a)*d,tz=z+Math.cos(a)*d;
   dummy.position.set(tx,.2,tz);dummy.rotation.set(0,rnd()*6.28,R(-.2,.2));const size=.8+rnd()*.35;dummy.scale.setScalar(size);dummy.updateMatrix();trunkMatrices.push(dummy.matrix.clone());
   for(let k=0;k<4;k++){dummy.position.set(tx,5.4,tz);dummy.rotation.set(.12,k*Math.PI*2/5,.2);dummy.scale.set(1,1,1);dummy.updateMatrix();leafMatrices.push(dummy.matrix.clone());}
  }
  for(let k=0;k<3;k++){const a=rnd()*Math.PI*2,d=r*(.3+rnd()*.65);dummy.position.set(x+Math.sin(a)*d,.2,z+Math.cos(a)*d);dummy.rotation.set(rnd()*.25,rnd()*6.28,rnd()*.18);dummy.scale.set(1+rnd()*2,.7+rnd()*1.8,1+rnd()*2);dummy.updateMatrix();rockMatrices.push(dummy.matrix.clone());}
  if(major){const ruin=new THREE.Group();mesh(new THREE.BoxGeometry(5,.5,.7),relicStone,ruin,0,2.8,0);for(const side of [-1,1])mesh(new THREE.CylinderGeometry(.3,.4,3.1,7),relicStone,ruin,side*2,1.35,0);ruin.position.set(x+r*.12,.1,z-r*.1);root.add(ruin);}
  const cave=new THREE.Group();
  // Arco rocoso orgánico con pilares y cámara interior más amplia.
  const arch=mesh(new THREE.TorusGeometry(3.4,.68,9,20,Math.PI),caveStone,cave,0,.2,0);
  arch.rotation.z=Math.PI;
  mesh(new THREE.SphereGeometry(4.2,12,8,0,Math.PI*2,0,Math.PI*.52),caveStone,cave,0,-.6,-2.4).scale.set(1.15,.95,1.25);
  mesh(new THREE.CylinderGeometry(3.8,4.2,.5,10),sand,cave,0,-2.05,-2.1);
  for(const side of [-1,1]){
    mesh(new THREE.DodecahedronGeometry(1.15,0),caveStone,cave,side*3.3,-1.25,.4).scale.set(1,1.7,.9);
    mesh(new THREE.ConeGeometry(.38,1.5,6),caveStone,cave,side*1.8,1.7,-1.6).rotation.x=Math.PI;
  }
  for(let q=0;q<6;q++){
    const a=q*1.08,rad=1.1+(q%2)*.9;
    const cry=mesh(new THREE.ConeGeometry(.24+(q%2)*.1,1.05+(q%3)*.32,6),caveGlow,cave,Math.cos(a)*rad,-1.35,-2.3+Math.sin(a)*rad);
    cry.rotation.set((q%2?.18:-.15),a,(q%3-1)*.22);
  }
  const beaconMat=new THREE.MeshBasicMaterial({color:0x36f0ff,transparent:true,opacity:.14,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide});
  const beacon=mesh(new THREE.CylinderGeometry(.35,1.4,14,10,1,true),beaconMat,cave,0,5.2,-1.6);beacon.name='caveBeacon';
  const core=mesh(new THREE.OctahedronGeometry(.58,1),caveGlow,cave,0,-.85,-2.3);core.name='caveCore';
  cave.position.set(x,-12,z+r*.8);caves.add(cave);
  const caveId=`${key}:cave:${n}`,record={id:caveId,group:cave,cache:null,core,position:new THREE.Vector3(x,-13,z+r*.8),found:discoveredCaves.has(caveId),seed:cx*1000+cz*10+n};
  cave.visible=!record.found;seaCaves.push(record);chunkSeaCaves.push(record);
 }
 addChunkInstances(root,chunkIslandGeometry,sand,islandMatrices,true,true);
 addChunkInstances(root,trunkGeometry,trunk,trunkMatrices,true,false);
 addChunkInstances(root,leafGeometry,leaf,leafMatrices,false,false);
 addChunkInstances(root,rockGeometry,rock,rockMatrices,true,true);
 root.userData.cullCenterX=(cx+.5)*CHUNK_SIZE;root.userData.cullCenterZ=(cz+.5)*CHUNK_SIZE;
 scene.add(root);under.add(caves);worldChunks.set(key,{root,caves,isles:chunkIsles,chests:chunkChests,seaCaves:chunkSeaCaves,cx,cz});isles.push(...chunkIsles);
}
let lastChunkX=NaN,lastChunkZ=NaN;
const sharedChunkGeo=new Set([chunkIslandGeometry,trunkGeometry,leafGeometry,rockGeometry]);
function disposeChunk(group){group.traverse(o=>{if(o.isInstancedMesh)o.dispose();if(o.geometry&&!sharedChunkGeo.has(o.geometry))o.geometry.dispose();if(o.name==='caveBeacon')o.material.dispose();});}
function updateWorldChunks(){
 const center=away()?sw:p,cx=Math.floor(center.x/CHUNK_SIZE),cz=Math.floor(center.z/CHUNK_SIZE);
 if(cx===lastChunkX&&cz===lastChunkZ)return;lastChunkX=cx;lastChunkZ=cz;
 const needed=new Set();
 for(let x=cx-CHUNK_RADIUS;x<=cx+CHUNK_RADIUS;x++)for(let z=cz-CHUNK_RADIUS;z<=cz+CHUNK_RADIUS;z++){const key=x+','+z;needed.add(key);makeChunk(x,z);}
 for(const [key,ch] of worldChunks){const d=Math.max(Math.abs(ch.cx-cx),Math.abs(ch.cz-cz));ch.root.visible=d<=CHUNK_RADIUS;ch.caves.visible=diving&&d<=CHUNK_RADIUS;
  if(!needed.has(key)&&d>CHUNK_RADIUS+1){scene.remove(ch.root);under.remove(ch.caves);for(const isl of ch.isles){const i=isles.indexOf(isl);if(i>=0)isles.splice(i,1);}for(const chest of ch.chests){const i=chests.indexOf(chest);if(i>=0)chests.splice(i,1);}for(const cave of ch.seaCaves){const i=seaCaves.indexOf(cave);if(i>=0)seaCaves.splice(i,1);}disposeChunk(ch.root);disposeChunk(ch.caves);worldChunks.delete(key);}
 }
}

// Espuma de orilla y ruinas antiguas: puntos de referencia que dan escala a las islas.
const surfMat=mat([.12,.42,.45],{},{emissive:new THREE.Color(.025,.12,.14),emissiveIntensity:.8,roughness:.55});
const surfGeometry=new THREE.TorusGeometry(1,.045,5,48).rotateX(Math.PI/2),surfBatch=new THREE.InstancedMesh(surfGeometry,surfMat,isles.length);
for(let i=0;i<isles.length;i++){
 const s=isles[i];islandDummy.position.set(s.x,.12,s.z);islandDummy.rotation.set(0,0,0);islandDummy.scale.set(s.r*.94,1,s.r*.94);islandDummy.updateMatrix();surfBatch.setMatrixAt(i,islandDummy.matrix);
 if(i%6===2){
  const ruin=new THREE.Group(),stoneMat=rock;
  for(const side of [-1,1]){const col=mesh(new THREE.CylinderGeometry(.32,.43,3.3,7),stoneMat,ruin,side*1.9,1.25,0);col.rotation.z=side*.035;mesh(new THREE.CylinderGeometry(.48,.48,.18,8),gold,ruin,side*1.9,2.94,0);}
  mesh(new THREE.BoxGeometry(4.6,.65,.72),stoneMat,ruin,0,3.05,0);
  mesh(new THREE.BoxGeometry(1.8,.35,.55),stoneMat,ruin,.8,.35,.35).rotation.y=.22;
  ruin.position.set(s.x+R(-s.r*.25,s.r*.25),.15,s.z+R(-s.r*.2,s.r*.2));ruin.rotation.y=R(0,6.28);scene.add(ruin);
 }
}
surfBatch.instanceMatrix.needsUpdate=true;surfBatch.castShadow=false;surfBatch.receiveShadow=false;surfBatch.frustumCulled=true;surfBatch.computeBoundingSphere();scene.add(surfBatch);
// Faros de navegación: grandes siluetas para dar escala y ayudar a orientarse entre islas.
const lighthouseStone=pbrTex([.46,.4,.32],'stone','{ float band=sin(vWP.y*2.8+fbm(vWP.xz*.4)*3.); diffuseColor.rgb*=.72+.28*band; }',{roughness:.96,normalStrength:.72,aoIntensity:.82}),
      lighthouseTrim=pbrMat([.72,.48,.22],'metal',{metalness:.82,roughness:.4,normalStrength:.22,aoIntensity:.4}),
      beaconMat=mat([1,.42,.12],{},{emissive:new THREE.Color(1,.22,.045),emissiveIntensity:3.2}),
      waterfallMat=mat([.08,.44,.62],{},{transparent:true,opacity:.52,depthWrite:false,side:THREE.DoubleSide,roughness:.2});
for(let i=0;i<isles.length;i++)if(isles[i].major){
 const island=isles[i], landmark=new THREE.Group();
 mesh(new THREE.CylinderGeometry(1.35,1.8,.65,9),lighthouseStone,landmark,0,.35,0);
 mesh(new THREE.CylinderGeometry(.86,1.18,7.2,9,3),lighthouseStone,landmark,0,4.25,0);
 for(const y of [1.15,6.85])mesh(new THREE.CylinderGeometry(1.08,1.08,.22,9),lighthouseTrim,landmark,0,y,0);
 mesh(new THREE.CylinderGeometry(1.04,.82,.65,9),lighthouseStone,landmark,0,7.6,0);
 mesh(new THREE.ConeGeometry(1.22,1.55,8),wood,landmark,0,8.65,0);
 mesh(new THREE.SphereGeometry(.34,12,10),beaconMat,landmark,0,7.75,.02);
 for(let w=0;w<4;w++){const a=w*Math.PI/2,win=mesh(new THREE.BoxGeometry(.18,.72,.11),beaconMat,landmark,Math.sin(a)*.91,4.4,Math.cos(a)*.91);win.rotation.y=a;}
 // Two cascades on the cliff face, animated subtly by the shared material shader.
 for(const side of [-1,1]){const fall=mesh(new THREE.PlaneGeometry(2.2,8,2,8),waterfallMat,landmark,side*island.r*.74,-1.35,side*island.r*.36);fall.rotation.y=side*.72;}
 landmark.position.set(island.x,1.25,island.z);landmark.rotation.y=R(0,6.28);scene.add(landmark);
}
// Un pequeño embarcadero con postes, faroles y cajas en la primera isla principal.
if(isles[0]){const s=isles[0],dock=new THREE.Group();mesh(new THREE.BoxGeometry(4.5,.28,11),deck,dock,0,.72,s.r+3);for(const x of [-1.8,1.8])for(const z of [s.r-1,s.r+2,s.r+5,s.r+8])mesh(new THREE.CylinderGeometry(.16,.2,2.3,7),wood,dock,x,-.15,z);for(const side of [-1,1]){mesh(new THREE.BoxGeometry(.22,.3,10),wood,dock,side*2.12,.86,s.r+3);const lamp=mesh(new THREE.SphereGeometry(.16,8,7),beaconMat,dock,side*1.8,1.55,s.r+7.3);}mesh(new THREE.BoxGeometry(.9,.85,.9),wood,dock,-.85,1.25,s.r+1.4);mesh(new THREE.BoxGeometry(.8,.7,.8),wood,dock,.85,1.2,s.r+3);dock.position.set(s.x,0,s.z);scene.add(dock);}
const chests=isles.slice(0,18).map((s,i)=>{ const c=new THREE.Group(); mesh(new THREE.BoxGeometry(1.8,1,1.2),wood,c); mesh(new THREE.CylinderGeometry(.6,.6,1.8).rotateZ(Math.PI/2),deck,c,0,.5,0); mesh(new THREE.BoxGeometry(.35,1.8,1.3),gold,c,0,.2,0); const a=i*1.7; c.position.set(s.x+Math.sin(a)*(s.r+7),.6,s.z+Math.cos(a)*(s.r+7)); scene.add(c); return c; });

// fondo marino
const under=new THREE.Group(); scene.add(under);
const bed=(x,z)=>-28+Math.sin(x*.045)*3+Math.cos(z*.06)*3;
{ const g=new THREE.PlaneGeometry(1400,1400,140,140).rotateX(-Math.PI/2), a=g.attributes.position; for(let i=0;i<a.count;i++)a.setY(i,bed(a.getX(i),a.getZ(i))); g.computeVertexNormals(); mesh(g,sand,under); }
for(const s of isles) mesh(new THREE.CylinderGeometry(s.r*.95,s.r*1.5,32,16),pbrMat([.16,.19,.18],'stone',{roughness:.99,normalStrength:.55,aoIntensity:.7}),under,s.x,-16.5,s.z);
const dum=new THREE.Object3D(), underwaterChunks=[];
// Cada celda contiene solo las instancias próximas entre sí. Así el frustum culling
// no tiene que tratar toda la vegetación del océano como un único bloque gigante.
const many=(g,m,n,f,cell=170)=>{
 const cells=new Map();
 for(let i=0;i<n;i++){
  dum.position.set(0,0,0);dum.rotation.set(0,0,0);dum.scale.setScalar(1);f(dum,i);dum.updateMatrix();
  const cx=Math.floor(dum.position.x/cell),cz=Math.floor(dum.position.z/cell),key=`${cx}:${cz}`;
  let bucket=cells.get(key);if(!bucket)cells.set(key,bucket=[]);bucket.push(dum.matrix.clone());
 }
 const meshes=[];
 for(const [key,matrices] of cells){
  const [cx,cz]=key.split(':').map(Number),o=new THREE.InstancedMesh(g,m,matrices.length);
  matrices.forEach((matrix,i)=>o.setMatrixAt(i,matrix));
  o.instanceMatrix.needsUpdate=true;o.frustumCulled=true;o.computeBoundingSphere();
  o.userData.cullCenterX=(cx+.5)*cell;o.userData.cullCenterZ=(cz+.5)*cell;o.userData.cullRadius=190;
  o.castShadow=false;o.receiveShadow=false;under.add(o);meshes.push(o);underwaterChunks.push(o);
 }
 return meshes;
};
const spot=(r=260)=>{ const x=R(-r,r), z=R(-r,r); return [x,bed(x,z),z]; };
many(new THREE.ConeGeometry(.45,9,5,8).translate(0,4.5,0),mat([.02,.2,.07],{vertex:'transformed.x+=sin(uTime*1.5+instanceMatrix[3].x+position.y*.6)*position.y*.12;'}),700,o=>{o.position.set(...spot());o.scale.set(1,R(.4,1.6),1)});
for(const c of [[.8,.12,.2],[.5,.1,.7],[.9,.4,.05]]) many(new THREE.IcosahedronGeometry(1,0),mat(c,{},{emissive:new THREE.Color(...c),emissiveIntensity:.5}),110,o=>{o.position.set(...spot());o.scale.set(R(.5,1.8),R(.5,3),R(.5,1.8));o.rotation.y=R(0,6)});
for(let i=0;i<7;i++){ const [x,y,z]=spot(160), w=ship([.12,.12,.1]); under.add(w); w.position.set(x,y+1,z); w.rotation.set(R(-.2,.2),R(0,6),R(.4,.9)); }
const glow=mat([.6,.9,1],{},{emissive:new THREE.Color(.3,.8,1),emissiveIntensity:5});
const pearls=Array.from({length:40},()=>{ const [x,y,z]=spot(170); return mesh(new THREE.SphereGeometry(.45,10,8),glow,under,x,y+1.5,z); });
const deepCaches=[];
const deepWood=pbrMat([.27,.12,.055],'wood',{roughness:.94,normalStrength:.68,aoIntensity:.7}),deepGold=pbrMat([.82,.48,.09],'metal',{metalness:.84,roughness:.35,normalStrength:.2,aoIntensity:.42});
for(let i=0;i<6;i++){
 const [x,y,z]=spot(150),cache=new THREE.Group();
 mesh(new THREE.BoxGeometry(1.55,.9,1.15),deepWood,cache,0,0,0);
 mesh(new THREE.CylinderGeometry(.58,.58,1.58,12).rotateZ(Math.PI/2),deepWood,cache,0,.45,0);
 for(const side of [-1,1])mesh(new THREE.BoxGeometry(.12,1.1,1.22),deepGold,cache,side*.54,.08,0);
 mesh(new THREE.BoxGeometry(.19,1.02,1.25),deepGold,cache,0,.04,.02);
 mesh(new THREE.OctahedronGeometry(.16,1),glow,cache,0,.67,.59);
 cache.position.set(x,y+1.4,z);cache.rotation.y=R(0,6.28);under.add(cache);deepCaches.push({group:cache,position:cache.position,baseY:cache.position.y,found:false});
}

const fish=new THREE.InstancedMesh(new THREE.ConeGeometry(.25,1.1,5).rotateX(Math.PI/2),mat([.95,.6,.1]),150);fish.frustumCulled=false;fish.instanceMatrix.setUsage(THREE.DynamicDrawUsage);fish.castShadow=false;fish.receiveShadow=false;under.add(fish);fish.computeBoundingSphere();
const school=Array.from({length:150},(_,i)=>({c:i%6,r:R(2,9),a:R(0,6),y:R(-3,3)})), centers=Array.from({length:6},()=>[R(-90,90),R(-20,-8),R(-90,90)]);
const shark=new THREE.Group(); under.add(shark); const grey=mat([.13,.17,.2]);
mesh(new THREE.SphereGeometry(1,16,10),grey,shark).scale.set(.8,.9,3.2); mesh(new THREE.ConeGeometry(.6,1.6,4),grey,shark,0,1.2,0); mesh(new THREE.ConeGeometry(1,1.8,4),grey,shark,0,0,-3.5).rotation.x=-1.57; shark.position.set(60,-18,60);
const dome=scene.children.find(o=>o.renderOrder===100), U=world.uniforms, keysU=['uZenith','uHorizon','uGlow','uGround','uSunCol'], saved=keysU.map(k=>U[k].value.clone()), air=U.uHaze.value, airH=U.uHazeH.value, clearColor=world.renderer.getClearColor(new THREE.Color()).clone(), clearAlpha=world.renderer.getClearAlpha();
let wet=false;
function water(w){
  wet=w;dome.visible=!w;
  const depth=clamp((-sw.y)/32,0,1);
  const tint=[[.06*(1-depth*.45),.38*(1-depth*.42),.48*(1-depth*.35)],[.025,.20*(1-depth*.35),.30*(1-depth*.28)],[.04,.22,.28],[.008,.055,.09],[.48,1.35,1.55]];
  keysU.forEach((k,i)=>w?U[k].value.set(...tint[i]):U[k].value.copy(saved[i]));
  U.uHaze.value=w?(.012+depth*.010):air;U.uHazeH.value=w?1e6:airH;
  world.renderer.setClearColor(w?new THREE.Color(tint[1][0],tint[1][1],tint[1][2]):clearColor,clearAlpha);
  const ov=$('underwaterFx');if(ov)ov.hidden=!w||!(gfx.caustics??true);
  plankton.visible=w;
}
let diving=false, o2=40, loot=0, guns=1, relicsFound=0, deepCachesFound=0; const sw=new THREE.Vector3();

document.head.insertAdjacentHTML('beforeend',
 '<style>'+
 '#underwaterFx{position:fixed;inset:0;pointer-events:none;z-index:12;overflow:hidden;background:radial-gradient(ellipse at 50% 42%,rgba(42,190,210,.08) 0%,rgba(6,52,72,.30) 70%,rgba(2,22,36,.52) 100%);mix-blend-mode:screen}'+
 '#underwaterFx:before{content:"";position:absolute;inset:-25%;opacity:.26;background:repeating-linear-gradient(112deg,rgba(140,250,255,0) 0 42px,rgba(140,250,255,.22) 52px,rgba(140,250,255,0) 74px),radial-gradient(circle at 30% 20%,rgba(120,255,245,.28),transparent 38%),radial-gradient(circle at 72% 15%,rgba(100,235,255,.24),transparent 42%);animation:mdcCaustics 7.5s ease-in-out infinite alternate}'+
 '#underwaterFx:after{content:"";position:absolute;inset:0;opacity:.32;background:conic-gradient(from 195deg at 50% -18%,transparent 0deg,rgba(170,255,250,.22) 14deg,transparent 28deg,rgba(140,245,255,.18) 44deg,transparent 62deg);animation:mdcRays 9s ease-in-out infinite alternate}'+
 '#underwaterFx[hidden]{display:none!important}'+
 '@keyframes mdcCaustics{0%{transform:translate3d(-2%,-1%,0) scale(1)}100%{transform:translate3d(2%,2%,0) scale(1.06)}}'+
 '@keyframes mdcRays{0%{transform:rotate(-3deg)}100%{transform:rotate(3deg)}}'+
 '</style>');
document.body.insertAdjacentHTML('beforeend','<div id="underwaterFx" hidden></div>');
const uwFxEl=$('underwaterFx');let uwOpacity=-1;
const planktonCount=160,planktonPos=new Float32Array(planktonCount*3);
for(let i=0;i<planktonCount;i++){planktonPos[i*3]=(Math.random()-.5)*46;planktonPos[i*3+1]=(Math.random()-.5)*24;planktonPos[i*3+2]=(Math.random()-.5)*46;}
const planktonGeo=new THREE.BufferGeometry();
planktonGeo.setAttribute('position',new THREE.BufferAttribute(planktonPos,3));
const plankton=new THREE.Points(planktonGeo,new THREE.PointsMaterial({color:0xa8f5ff,size:.16,transparent:true,opacity:.55,depthWrite:false,blending:THREE.AdditiveBlending}));
plankton.visible=false;scene.add(plankton);
const missions=[
 {name:'Carta del corsario',desc:'Recupera 3 cofres en las islas.',goal:3,reward:8,kind:'chest'},
 {name:'Caza de abordaje',desc:'Captura un barco enemigo.',goal:1,reward:12,kind:'capture'},
 {name:'Reliquias perdidas',desc:'Descubre 2 altares antiguos.',goal:2,reward:10,kind:'relic'},
 {name:'El secreto del abismo',desc:'Encuentra 2 tesoros submarinos.',goal:2,reward:10,kind:'deep'}
];
let missionIndex=0,missionActive=false,missionDone=[false,false,false,false];
function missionProgress(m){return m.kind==='chest'?got:m.kind==='capture'?foes.filter(f=>f.captured).length:m.kind==='relic'?relicsFound:deepCachesFound;}
function missionAction(){if(!on)return;const m=missions[missionIndex];if(!missionActive){missionActive=true;setNotice('Encargo aceptado: '+m.name,2.5);return;}const n=missionProgress(m);if(n>=m.goal&&!missionDone[missionIndex]){missionDone[missionIndex]=true;loot+=m.reward;missionActive=false;setNotice('¡Encargo completado! +'+m.reward+' de botín',3);missionIndex=(missionIndex+1)%missions.length;hud();}else setNotice(`${m.name}: ${n}/${m.goal}. ${m.desc}`,2.5);}
function hireCrew(){if(!on||away()||loot<3){setNotice('Necesitas estar a bordo y tener 3 de botín para contratar.',2);return;}if(me.crew.length>=4){setNotice('Tripulación completa: 4 marineros.',2);return;}loot-=3;const c=pirateModel('crew',[.12,.2,.16]),i=me.crew.length;c.position.set((i%2?1:-1)*(.7+Math.floor(i/2)*.2),1.78,-.2+Math.floor(i/2)*1.2);c.userData.baseY=1.78;c.userData.baseX=c.position.x;c.userData.baseZ=c.position.z;me.o.add(c);me.crew.push(c);setNotice('Marinero contratado · '+me.crew.length+'/4',2.2);hud();}
function assignCrew(){if(!me.crew.length){setNotice('Contrata marineros con H.',2);return;}crewRole=(crewRole+1)%3;const roles=['Cañones','Reparaciones','Navegación'];me.crew.forEach((c,i)=>c.userData.assignment=roles[(crewRole+i)%3]);setNotice('Función asignada: '+roles[crewRole],2.2);}
function customizeShip(){if(!on||away()){setNotice('Vuelve al timón para personalizar el barco.',2);return;}shipStyle=(shipStyle+1)%4;const schemes=[['#e1c98b','#6c3521','#9d2c24'],['#b7d4d5','#244c58','#d7e0d4'],['#d6b45d','#59412a','#2e302b'],['#526e91','#202c49','#d9d2bd']][shipStyle];me.o.userData.sailMaterial.color.set(schemes[0]);playerHullMat.color.set(schemes[1]);playerHullBase.set(schemes[1]);me.o.userData.flagMaterial.color.set(schemes[2]);setNotice('Velas, casco y bandera: '+['Corsario','Marfil y azul','Dorado','Abyssal'][shipStyle],2.2);}

let hp=100, fly=null, land=false, hop=0, hopV=0;
const away=()=>diving||!!fly||land||!!boardedEnemy;
const ground=(x,z)=>{ let y=-99; for(const s of isles){ const q=s.r*s.r-(x-s.x)**2-(z-s.z)**2; if(q>0)y=Math.max(y,-.4+.22*Math.sqrt(q)); } return y; };
const coins=isles.map(s=>mesh(new THREE.CylinderGeometry(.8,.8,.3,16),gold,scene,s.x,ground(s.x,s.z)+.9,s.z));
// Reliquias antiguas: cinco altares escondidos en islas principales. El jugador debe acercarse y pulsar E.
const relics=[],relicGlow=mat([.12,.72,.86],{},{emissive:new THREE.Color(.05,.55,.95),emissiveIntensity:3.6,metalness:.25,roughness:.2}),relicStone=pbrMat([.32,.27,.2],'stone',{roughness:.99,normalStrength:.66,aoIntensity:.82});
for(const [index,s] of isles.filter(q=>q.major).slice(0,5).entries()){
 const altar=new THREE.Group(),dx=s.r*.24,dz=(index%2?1:-1)*s.r*.18,yy=ground(s.x+dx,s.z+dz);
 mesh(new THREE.CylinderGeometry(.82,1.12,.48,8),relicStone,altar,0,.24,0);
 mesh(new THREE.CylinderGeometry(.58,.72,.34,8),gold,altar,0,.61,0);
 for(let a=0;a<4;a++){const th=a*Math.PI/2;const pillar=mesh(new THREE.BoxGeometry(.13,.72,.13),relicStone,altar,Math.sin(th)*.55,.95,Math.cos(th)*.55);pillar.rotation.y=th;}
 const crown=mesh(new THREE.TorusGeometry(.48,.055,8,24),gold,altar,0,1.36,0);crown.rotation.x=Math.PI/2;
 const gem=mesh(new THREE.OctahedronGeometry(.32,1),relicGlow,altar,0,1.65,0);gem.rotation.set(.3,.5,.2);
 mesh(new THREE.TorusGeometry(.72,.025,6,28),relicGlow,altar,0,.12,0).rotation.x=Math.PI/2;
 altar.position.set(s.x+dx,yy,s.z+dz);altar.rotation.y=R(0,6.28);scene.add(altar);
 relics.push({group:altar,position:altar.position,found:false,index:index+1});
}

function leave(){ const w=new THREE.Vector3(man.x,3,man.z); me.o.updateMatrixWorld(); me.o.localToWorld(w); sw.copy(w); man.yaw+=me.h; man.helm=false; gear=0; me.v=0; hop=0; man.vx=man.vz=0; }
const local=(o,v)=>{ o.updateMatrixWorld(); return o.worldToLocal(v.clone()); };
const inside=l=>Math.abs(l.x)<2.1&&l.z>-4.2&&l.z<4.9;
const deckWidth=z=>z>1?1.45*(1-(z-1)/3.7):1.45;
function deckBlocked(x,z){
 const blockedMast=[[0,1.4],[0,-1.4],[0,-2.05]].some(([px,pz])=>Math.hypot(x-px,z-pz)<.38);
 const blockedCrate=Math.abs(x+.72)<.49&&Math.abs(z+2.75)<.49;
 return blockedMast||blockedCrate;
}
function solidShips(){ for(const o of [me.o,...foes.map(f=>f.o)]){ const l=local(o,sw); if(inside(l)&&l.y<2.6){ l.x=l.x<0?-2.15:2.15; o.localToWorld(l); sw.x=l.x; sw.z=l.z; } } }
function bump(){const ships=[me,...foes];for(let i=0;i<ships.length;i++)for(let j=i+1;j<ships.length;j++){if(ships[i].sinking||ships[j].sinking)continue;const a=ships[i].o.position,b=ships[j].o.position,dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz)||.001,min=13.5;if(d<min){const push=(min-d)*.56,nx=dx/d,nz=dz/d;a.x-=nx*push;a.z-=nz*push;b.x+=nx*push;b.z+=nz*push;if(i===0){me.v*=.78;if(time>(ships[j].playerBumpAt||0)){ships[j].playerBumpAt=time+1.2;life=Math.max(0,life-3);triggerDamageFeedback(3,'wood');}}if(j>0&&time>(ships[j].enemyBumpAt||0)){ships[j].hp-=.08;ships[j].enemyBumpAt=time+.9;if(ships[j].hp<=0)beginEnemySink(ships[j]);}}}}
let knock=0; const rig_=()=>{ if(time>knock){ knock=time+1; sound.thud(1); } };
function board(l){ diving=land=false; fly=null; man.vx=man.vz=0; man.x=clamp(l.x,-1.3,1.3); if(Math.abs(man.x)<.5)man.x=.6; man.z=clamp(l.z,-3.2,2.5); man.yaw-=me.h; water(false); sound.thud(.3); }
function spring(vy){ fly={x:0,y:vy,z:0}; }
// Nadando pegado a tu casco: J te sube directo a cubierta.
const canReboard=()=>diving&&!playerSinking&&sw.y>-3.4&&Math.hypot(sw.x-p.x,sw.z-p.z)<15.5;
function jump(){ if(!on)return;
 if(fly){man.jumpBuf=JUMP_BUFFER;return;}
 if(canReboard()){board(local(me.o,sw));hop=hopV=0;return;}
 if(boardedEnemy){ boardedEnemy=null; spring(11); return; }
 if(diving){ if(sw.y<0)return; diving=false; spring(13); return; }
 if(land){ land=false; spring(11); return; }
 man.helm=false; if(!hop&&!hopV)hopV=5.5; else man.jumpBuf=JUMP_BUFFER; }
function boardEnemy(f,l){ boardedEnemy=f;fly=null;diving=land=false;water(false);boardedLocal.set(clamp(l.x,-1.25,1.25),3,clamp(l.z,-3.25,3.25));sw.copy(f.o.localToWorld(boardedLocal.clone()));man.yaw=f.h;man.pitch=-.08;sound.thud(.45);setNotice('¡ABORDAJE! Equipa el sable y defiende la cubierta.',3); }
function soar(dt){ const k=(...a)=>a.some(c=>keys.has(c))?1:0, mx=axisX(k), my=axisY(k), s=Math.sin(man.yaw), c=Math.cos(man.yaw), v=9.2/Math.max(1,Math.hypot(mx,my));
 fly.x=(s*my-c*mx)*v; fly.z=(c*my+s*mx)*v; fly.y-=(fly.y<0?11.5:14)*dt; sw.x+=fly.x*dt; sw.y+=fly.y*dt; sw.z+=fly.z*dt;
 if(fly.y<0){const l=local(me.o,sw);if(inside(l)&&l.y<=3.05&&l.y>1.5){board(l);return;}for(const f of foes){const e=local(f.o,sw);if(inside(e)&&e.y<=3.05&&e.y>1.5){boardEnemy(f,e);return;}}}
 const gy=ground(sw.x,sw.z);
 if(fly.y<0&&gy>0&&sw.y<=gy+1.7){ fly=null; land=true; sw.y=gy+1.7; sound.thud(.3); }
 else if(sw.y<=.3&&gy<=0){ fly=null; diving=true; o2=40; sw.y=-1; water(true); sound.thud(.8); puff(sw.x,.5,sw.z,30); } }
function walkEnemy(dt,k){
 if(!boardedEnemy)return;
 if(!foes.includes(boardedEnemy)){boardedEnemy=null;diving=true;sw.y=-1;water(true);return;}
 sw.copy(boardedEnemy.o.localToWorld(boardedLocal.clone()));
 const x=axisX(k),y=axisY(k),sn=Math.sin(man.yaw),cs=Math.cos(man.yaw),run=!!(x||y)&&wantsSprint(),v=(run?7.8:6.2)*dt/Math.max(1,Math.hypot(x,y));man.sprint=run;
 sw.x+=(sn*y-cs*x)*v;sw.z+=(cs*y+sn*x)*v;
 const l=local(boardedEnemy.o,sw);boardedLocal.set(clamp(l.x,-1.3,1.3),3,clamp(l.z,-3.25,3.25));sw.copy(boardedEnemy.o.localToWorld(boardedLocal.clone()));
 if(x||y)man.bob+=dt*(run?11:8);
 for(const crew of boardedEnemy.crew){
  crew.userData.animate?.(time,false);
  if(crew===boardedEnemy.captain)continue;
  const cp=crew.position,dx=boardedLocal.x-cp.x,dz=boardedLocal.z-cp.z,d=Math.hypot(dx,dz)||1;
  if(d>1.45){cp.x+=dx/d*.9*dt;cp.z+=dz/d*.9*dt;crew.userData.legs[0].rotation.x=Math.sin(time*10+crew.userData.phase)*.48;crew.userData.legs[1].rotation.x=-Math.sin(time*10+crew.userData.phase)*.48;}
  else if(time>(crew.userData.nextAttack||0)){crew.userData.nextAttack=time+1.8+Math.random()*.5;hp=Math.max(0,hp-7);triggerDamageFeedback(7,'player');setNotice('¡Un marinero enemigo te golpeó!',1.4);hud();if(hp<=0){hurt(0);return;}}
 }
 if(noticeTimer<=0){$('hint').textContent=swordEquipped?'F · GOLPEAR    J · SALTAR DE VUELTA':'1 · EQUIPAR ESPADA    J · SALTAR DE VUELTA';$('hint').classList.add('show');noticeTimer=.18;}
}
function syncAttackButton(){const button=$('attackButton');if(button)button.hidden=!(on&&matchMedia('(pointer:coarse)').matches&&swordEquipped);}
function toggleSword(){
 if(!on)return;swordEquipped=!swordEquipped;$('swordSlot').classList.toggle('selected',swordEquipped);$('swordSlot').setAttribute('aria-pressed',String(swordEquipped));$('swordSlot').querySelector('.itemName').textContent='Espada';syncAttackButton();$('hint').textContent=swordEquipped?'Sable equipado · toca Atacar para golpear':'Sable guardado';sound.note(swordEquipped?720:430,{level:.12,last:.35});
}
function attackSword(){
 if(!on)return;
 if(!swordEquipped){$('hint').textContent='Equipa la espada con el espacio 1 del inventario.';return;}
 if(swordCooldown>0)return;
 swordCooldown=.58;swordSwing=.42;playVariedSfx('sword',.9);
 if(swordPivot){swordPivot.updateMatrixWorld(true);const tip=swordPivot.localToWorld(new THREE.Vector3(0,1.12,0));for(let i=0;i<7;i++)bladeSparks.emit(tip.x,tip.y,tip.z,R(-1.3,1.3),R(.15,1.4),R(-1.3,1.3),R(.14,.3),R(.18,.32));}
 if(!boardedEnemy)return;
 const f=boardedEnemy,from=sw.clone(),playerHeading=man.yaw;let target=null,best=3.35;
 for(const crew of f.crew){if(!crew.visible)continue;const wp=f.o.localToWorld(crew.position.clone()),d=wp.distanceTo(from),bearing=Math.atan2(wp.x-from.x,wp.z-from.z);if(d<best&&Math.abs(angle(bearing-playerHeading))<1.2){best=d;target=crew;}}
 if(!target){$('hint').textContent='¡Fallaste el golpe! Acércate a la tripulación.';return;}
 target.userData.hp-=38;target.rotation.x=.18;crewHitFlash(target);const impact=target.localToWorld(new THREE.Vector3(0,1.05,.18));for(let i=0;i<18;i++)bladeSparks.emit(impact.x,impact.y,impact.z,R(-3.5,3.5),R(1,4.5),R(-3.5,3.5),R(.16,.36),R(.22,.48));
 if(target.userData.hp<=0){
  const isCaptain=target===f.captain;f.o.remove(target);f.crew=f.crew.filter(c=>c!==target);loot+=1;
  if(isCaptain){f.captainAlive=false;f.stun=4.5;f.state='sin_capitan';setNotice('¡Capitán neutralizado! La tripulación pierde coordinación.',2.6);}
  else $('hint').textContent='¡Tripulante fuera de combate!';
  if(f.crew.length===0){loot+=2;f.captured=true;f.hp=0;if(f.captureBanner)f.captureBanner.visible=true;setNotice('¡BARCO CAPTURADO! La bandera enemiga ha caído.',3.4);life=Math.min(100,life+12);}
  sound.note(650,{level:.2,last:.45});hud();
 }else $('hint').textContent=`Golpe acertado · resistencia ${Math.ceil(target.userData.hp)}%`;
}
function crewHitFlash(crew){crew.userData.hitUntil=time+.16;crew.traverse(o=>{if(o.isMesh){o.userData.originalMaterial=o.material;o.material=o.material;}});}
function walk(dt,k){ const x=axisX(k), y=axisY(k), s=Math.sin(man.yaw), c=Math.cos(man.yaw), run=!!(x||y)&&wantsSprint(), v=(run?9.5:7)*dt/Math.max(1,Math.hypot(x,y)); man.sprint=run; if(x||y)man.bob+=dt*(run?11:8);
 sw.x+=(s*y-c*x)*v; sw.z+=(c*y+s*x)*v; solidShips(); const gy=ground(sw.x,sw.z);
 if(gy<-.2){ land=false; diving=true; o2=40; sw.y=-1; water(true); return; }
 sw.y=gy+1.7; coins.forEach((q,i)=>{ if(q.visible&&Math.hypot(sw.x-q.position.x,sw.z-q.position.z)<2.2){ q.visible=false; loot+=2; sound.note(784); hud(); } }); collectChests(sw,3.4); if(got>=10){end('¡Tesoro conseguido!',`Eres el terror de los mares. Barcos hundidos: ${sunk}.`);return;}
 const nearbyRelic=relics.find(r=>!r.found&&Math.hypot(sw.x-r.position.x,sw.z-r.position.z)<4.2);
 if(nearbyRelic){$('hint').textContent='E · EXAMINAR ALTAR ANTIGUO';$('hint').classList.add('show');noticeTimer=.18;}
 else if(Math.hypot(sw.x-p.x,sw.z-p.z)<14){$('hint').textContent='J · VOLVER AL BARCO';$('hint').classList.add('show');noticeTimer=.18;}
 else if(noticeTimer<=0){$('hint').textContent='';$('hint').classList.remove('show');}
 }
// --- Audio procedural variado (sin sonidos repetitivos) + feedback de daño ---
let _sfxCtx=null;
function getSfxCtx(){
  if(!_sfxCtx){const AC=window.AudioContext||window.webkitAudioContext;if(AC)_sfxCtx=new AC();}
  if(_sfxCtx&&_sfxCtx.state==='suspended')_sfxCtx.resume().catch(()=>{});
  return _sfxCtx;
}
function playVariedSfx(type,intensity=1){
  if(muted)return; // respeta el botón de silencio
  const ctx=getSfxCtx(); if(!ctx)return;
  const now=ctx.currentTime, v=clamp(intensity,.05,1.8)*(0.88+Math.random()*.24);
  const noiseBuf=(dur)=>{
    const n=Math.max(1,Math.floor(ctx.sampleRate*dur)),b=ctx.createBuffer(1,n,ctx.sampleRate),d=b.getChannelData(0);
    for(let i=0;i<n;i++)d[i]=(Math.random()*2-1)*(1-i/n);
    return b;
  };
  const playNoise=(dur,freq,q,gainVal,lp=false)=>{
    const src=ctx.createBufferSource(); src.buffer=noiseBuf(dur);
    const flt=ctx.createBiquadFilter(); flt.type=lp?'lowpass':'bandpass'; flt.frequency.setValueAtTime(freq*(.82+Math.random()*.36),now); flt.Q.value=q;
    const g=ctx.createGain(); g.gain.setValueAtTime(gainVal*v,now); g.gain.exponentialRampToValueAtTime(.001,now+dur);
    src.connect(flt).connect(g).connect(ctx.destination); src.start(now); src.stop(now+dur);
  };
  const playTone=(f0,f1,dur,wave,gainVal)=>{
    const osc=ctx.createOscillator(), g=ctx.createGain();
    osc.type=wave; osc.frequency.setValueAtTime(f0*(.9+Math.random()*.2),now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(25,f1*(.9+Math.random()*.2)),now+dur);
    g.gain.setValueAtTime(gainVal*v,now); g.gain.exponentialRampToValueAtTime(.001,now+dur);
    osc.connect(g).connect(ctx.destination); osc.start(now); osc.stop(now+dur);
  };
  if(type==='hitPlayer'){playTone(135,48,.18,'sawtooth',.16);playNoise(.14,680,1.4,.14);}
  else if(type==='hitWood'){playTone(95,38,.22,'triangle',.20);playNoise(.24,420,1.1,.24);playNoise(.11,1650,2.5,.10);}
  else if(type==='cannon'){playTone(115,28,.45,'triangle',.26);playNoise(.52,260,.7,.32,true);}
  else if(type==='explosion'){playTone(92,22,.62,'sawtooth',.24);playNoise(.78,310,.55,.36,true);playNoise(.26,1100,1.6,.14);}
  else if(type==='splash'){playNoise(.42,950,.9,.20);playNoise(.28,2200,1.2,.09);}
  else if(type==='sword'){playNoise(.14,1900+Math.random()*900,3.2,.13);playTone(260,120,.09,'sine',.07);}
  else if(type==='hammer'){playTone(320,140,.11,'square',.10);playNoise(.10,1250,2.0,.18);}
  else if(type==='waterLap'){playNoise(.65,520,1.4,.055,true);}
  else if(type==='creak'){playTone(95,62,.38,'sawtooth',.035);}
  else if(type==='thunder'){playNoise(1.4,120,.5,.26,true);playTone(58,26,1.1,'sine',.14);}
}

// Overlay rojo de impacto + número flotante de daño.
document.head.insertAdjacentHTML('beforeend',`<style>
#dmgFlash{position:fixed;inset:0;pointer-events:none;z-index:52;opacity:0;
  background:radial-gradient(ellipse at center,rgba(255,30,15,0) 42%,rgba(215,22,12,.58) 100%);
  transition:opacity .08s ease-out}
#dmgNum{position:fixed;left:50%;top:42%;transform:translate(-50%,0);pointer-events:none;z-index:56;
  font:900 26px system-ui;color:#ff6352;text-shadow:0 2px 10px rgba(0,0,0,.9);opacity:0;transition:opacity .15s,transform .5s}
#dmgNum.show{opacity:1;transform:translate(-50%,-28px)}
</style>`);
document.body.insertAdjacentHTML('beforeend','<div id="dmgFlash"></div><div id="dmgNum"></div>');
let dmgFlashAmt=0, dmgNumT=0;
function triggerDamageFeedback(amount,kind='player'){
  const n=Math.max(1,Math.round(amount));
  dmgFlashAmt=Math.min(1,dmgFlashAmt+clamp(n/22,.28,.85));
  if(typeof addShake==='function') addShake(clamp(n/20,.22,.72));
  const el=$('dmgNum');
  if(el){el.textContent=`-${n}`;el.classList.remove('show');void el.offsetWidth;el.classList.add('show');dmgNumT=.85;}
  playVariedSfx(kind==='wood'?'hitWood':'hitPlayer',clamp(n/18,.55,1.25));
}

// El daño continuo (ahogarse) se acumula para avisar cada ~8 puntos.
let hurtAcc=0;
function hurt(n){ hp-=n; hud(); if(n>.5)triggerDamageFeedback(n,'player'); else if(n>0){hurtAcc+=n;if(hurtAcc>=8){triggerDamageFeedback(hurtAcc,'player');hurtAcc=0;}} if(hp<=0){ diving=land=false; fly=null; water(false); end('Has caído',`Recogiste ${got} cofres.`); } }
function upgrade(){ if(on&&loot>=5&&!away()&&(guns<3||life<100)){ loot-=5; guns=Math.min(3,guns+1); life=Math.min(100,life+30); sound.note(880); hud(); } }
function swim(dt,k){ const x=axisX(k), y=axisY(k), s=Math.sin(man.yaw), c=Math.cos(man.yaw), cp=Math.cos(man.pitch), run=!!(x||y)&&wantsSprint(), v=(run?11.5:9)*dt/Math.max(1,Math.hypot(x,y)); man.sprint=run; if(x||y)man.bob+=dt*(run?11:8);
 sw.x+=(s*cp*y-c*x)*v; sw.z+=(c*cp*y+s*x)*v; sw.y=clamp(sw.y+(Math.sin(man.pitch)*y+k('Space')-k('KeyC'))*v,bed(sw.x,sw.z)+1.5,.7); solidShips(); if((sw.y<0)!==wet)water(sw.y<0); 
 for(const s of isles){ const dx=sw.x-s.x, dz=sw.z-s.z, d=Math.hypot(dx,dz)||1; if(d<s.r*.96&&sw.y>-3){ diving=false; land=true; water(false); sw.y=ground(sw.x,sw.z)+1.7; return; } const m=s.r*1.3; if(d<m&&sw.y<=-3){ sw.x=s.x+dx/d*m; sw.z=s.z+dz/d*m; } }
 o2=sw.y>-1.5?40:o2-dt; if(o2<=0){ o2=0; hurt(8*dt); }
 for(const q of pearls) if(q.visible&&q.position.distanceTo(sw)<2.8){ q.visible=false; loot++; o2=Math.min(40,o2+6); sound.note(1046); }
 for(const cache of deepCaches)if(!cache.found&&cache.position.distanceTo(sw)<3.6){cache.found=true;cache.group.visible=false;deepCachesFound++;loot+=3;o2=Math.min(40,o2+10);sound.note(880,{level:.22,last:.6});setNotice('Cofre del naufragio recuperado · +3 botín',2.8);hud();}
 const d=shark.position.distanceTo(sw), t=d<30?sw:{x:Math.sin(time*.15)*60,y:-18,z:Math.cos(time*.15)*60}; shark.lookAt(t.x,t.y,t.z); shark.translateZ((d<30?6:5)*dt); if(d<3){ hurt(25); shark.position.x+=40; }
 $('hint').textContent=canReboard()?'Salta (J) para volver a bordo':'Busca perlas y cofres de naufragio'; if(canReboard())$('hint').classList.add('show'); hud(); }

// cañones, humo, sonido
// Nubes con volumen: atlas 4x4 con densidad y luz propia (lateral en R, cenital en G)
function makePuffs(){
 const N=64,S=N*4,data=new Uint8Array(S*S*4);
 const hash=(x,y)=>{const v=Math.sin(x*127.1+y*311.7)*43758.5453;return v-Math.floor(v);};
 const noise=(x,y)=>{const i=Math.floor(x),j=Math.floor(y),f=x-i,g=y-j,u=f*f*(3-2*f),w=g*g*(3-2*g);return (hash(i,j)*(1-u)+hash(i+1,j)*u)*(1-w)+(hash(i,j+1)*(1-u)+hash(i+1,j+1)*u)*w;};
 for(let c=0;c<16;c++){
  const d=new Float32Array(N*N);
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){const u=x/N*2-1,v=y/N*2-1,n=noise(u*3+c*7.3,v*3)*.6+noise(u*7+c*3.1,v*7)*.28+noise(u*15,v*15+c)*.12;
   d[y*N+x]=Math.min(1,Math.max(0,(1-Math.hypot(u,v)*1.25+(n-.5)*1.1)*1.8));}
  const light=(x,y,dx,dy)=>{let sum=0;for(let k=1;k<=7;k++){const X=x+dx*k*4,Y=y+dy*k*4;if(X<N&&Y<N)sum+=d[Y*N+X];}return Math.exp(-sum*.42);};
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){const at=((Math.floor(c/4)*N+y)*S+(c%4)*N+x)*4;data[at]=light(x,y,1,0)*255;data[at+1]=light(x,y,0,1)*255;data[at+3]=d[y*N+x]*255;}
 }
 const t=new THREE.DataTexture(data,S,S);t.magFilter=t.minFilter=THREE.LinearFilter;t.needsUpdate=true;return t;
}
const puffTex=makePuffs();
const smoke=createParticles(world,{color:[.72,.69,.66],gravity:-.5,opacity:.7,max:1500,puffs:puffTex});
const spray=createParticles(world,{color:[.12,.42,.5],gravity:4.8,opacity:.52,max:1100});
const bladeSparks=createParticles(world,{color:[1,.58,.18],gravity:-2.8,opacity:.88,max:420,drag:2.4});
const cannonFire=createParticles(world,{color:[1,.27,.035],gravity:-.6,opacity:.92,max:720,drag:2.8});
const blastRingMat=mat([1,.52,.16],{},{emissive:new THREE.Color(1,.18,.025),emissiveIntensity:2.3,transparent:true,opacity:.82,depthWrite:false,roughness:.38});
const blastCoreMat=mat([1,.22,.025],{},{emissive:new THREE.Color(1,.09,.005),emissiveIntensity:3.8,transparent:true,opacity:.78,depthWrite:false,roughness:.45});
const waterBlastMat=mat([.18,.72,.82],{},{emissive:new THREE.Color(.04,.3,.42),emissiveIntensity:1.3,transparent:true,opacity:.58,depthWrite:false,roughness:.22});
const blastGeo=new THREE.SphereGeometry(1,14,10),ringGeo=new THREE.TorusGeometry(1,.055,7,36),blastEffects=[];
const splinterGeo=new THREE.BoxGeometry(.42,.08,.12);
const splinterMat=pbrMat([.28,.16,.07],'wood',{roughness:.92});
const smokePlumeGeo=new THREE.DodecahedronGeometry(.52,1);
const smokePlumeMat=new THREE.MeshStandardMaterial({color:0x2b2d30,roughness:1,transparent:true,opacity:.78,depthWrite:false});
const blastFlashLight=new THREE.PointLight(0xff9b38,0,46,1.5); scene.add(blastFlashLight);
let blastFlashT=0;

const MAX_BLASTS=6,blastPool={};
function releaseBlast(i){const e=blastEffects.splice(i,1)[0];scene.remove(e.root);(blastPool[e.kind]??=[]).push(e);}
function createBlast(kind){
  const root=new THREE.Group();
  const core=mesh(blastGeo,blastCoreMat.clone(),root);
  const ring=mesh(ringGeo,blastRingMat.clone(),root); ring.rotation.x=Math.PI/2;
  const splash=mesh(ringGeo,waterBlastMat.clone(),root); splash.rotation.x=Math.PI/2;
  splash.visible=kind==='water'||kind==='hull';
  const pieces=[],add=(m,type)=>{root.add(m);pieces.push({m,type,vx:0,vy:0,vz:0,rot:0});};
  for(let i=0;i<(kind==='muzzle'?3:kind==='water'?4:7);i++)add(new THREE.Mesh(smokePlumeGeo,smokePlumeMat.clone()),'smoke');
  if(kind==='hull')for(let i=0;i<10;i++)add(new THREE.Mesh(splinterGeo,splinterMat),'splinter');
  return {root,core,ring,splash,pieces,age:0,life:kind==='muzzle'?.42:1.25,kind,strength:1};
}
function cannonBlast(x,y,z,kind='water',strength=1){
  if(blastEffects.length>=MAX_BLASTS)releaseBlast(0);
  const e=blastPool[kind]?.pop()??createBlast(kind);
  const {root,core,ring,splash,pieces}=e;
  e.age=0;e.strength=strength;root.position.set(x,y,z);scene.add(root);
  core.scale.setScalar(.1);ring.scale.setScalar(.2);splash.scale.setScalar(.15);splash.position.y=-.1;
  core.material.opacity=blastCoreMat.opacity;ring.material.opacity=blastRingMat.opacity;splash.material.opacity=waterBlastMat.opacity;
  for(const pc of pieces){
    if(pc.type==='smoke'){
      pc.m.position.set(R(-1,1)*.6*strength,R(.1,.8),R(-1,1)*.6*strength);pc.m.scale.setScalar((.45+R(0,.45))*strength);pc.m.material.opacity=smokePlumeMat.opacity;
      pc.vx=R(-2.2,2.2)*strength;pc.vy=R(2.2,5.6)*strength;pc.vz=R(-2.2,2.2)*strength;pc.rot=R(-2,2);
    }else{
      pc.m.position.set(R(-.5,.5),R(0,.6),R(-.5,.5));pc.m.rotation.set(R(0,3),R(0,3),R(0,3));
      pc.vx=R(-7.5,7.5)*strength;pc.vy=R(4.2,10.5)*strength;pc.vz=R(-7.5,7.5)*strength;pc.rot=R(-9,9);
    }
  }
  blastEffects.push(e);
  // Luz temporal de fogonazo + sonido variado + sacudida de cámara por distancia.
  if(kind!=='muzzle'){
    blastFlashLight.position.set(x,y+1.4,z);
    blastFlashLight.intensity=220*strength;
    blastFlashT=.26;
    const dist=world.camera.position.distanceTo(root.position);
    if(typeof addShake==='function'&&dist<140) addShake(clamp((1-dist/140)*.55*strength,0,.6));
    playVariedSfx(kind==='water'?'splash':'explosion',strength);
    puff(x,y,z,kind==='water'?18:30);
    for(let i=0;i<42*strength;i++){const a=R(0,Math.PI*2),v=R(3,12)*strength;cannonFire.emit(x,y,z,Math.cos(a)*v,R(2,9.2)*strength,Math.sin(a)*v,R(.16,.44),R(.35,.95));}
    if(kind==='water')for(let i=0;i<48*strength;i++){const a=R(0,Math.PI*2),v=R(1.6,7.5)*strength;spray.emit(x,y,z,Math.cos(a)*v,R(4,12)*strength,Math.sin(a)*v,R(.35,1.05),R(.5,1.25));}
  }
}

function updateBlastEffects(dt){
  if(blastFlashT>0){blastFlashT=Math.max(0,blastFlashT-dt);blastFlashLight.intensity*=Math.pow(.04,dt);}
  for(let i=blastEffects.length-1;i>=0;i--){
    const e=blastEffects[i]; e.age+=dt; const t=clamp(e.age/e.life,0,1), pulse=Math.sin(Math.PI*Math.min(1,t*1.6));
    e.core.scale.setScalar((.18+pulse*2.2)*e.strength);
    e.core.material.opacity=Math.max(0,1-t*2.1);
    e.ring.scale.setScalar((.18+t*4.6)*e.strength);
    e.ring.material.opacity=Math.max(0,(1-t)*.85);
    e.splash.scale.setScalar((.12+t*4.8)*e.strength);
    e.splash.position.y=-.08+Math.sin(Math.min(1,t*1.3)*Math.PI)*2.4*e.strength;
    for(const pc of e.pieces){
      pc.m.position.x+=pc.vx*dt; pc.m.position.y+=pc.vy*dt; pc.m.position.z+=pc.vz*dt;
      if(pc.type==='splinter'){
        pc.vy-=18*dt;
        pc.m.rotation.x+=pc.rot*dt; pc.m.rotation.z+=pc.rot*.7*dt;
      }else{
        pc.vx*=(1-1.2*dt); pc.vz*=(1-1.2*dt); pc.vy*=(1-.65*dt);
        pc.m.scale.addScalar(dt*1.35*e.strength);
        pc.m.material.opacity=Math.max(0,(1-t)*.78);
      }
    }
    if(e.age>=e.life)releaseBlast(i);
  }
}
function scatterDebris(shipObject){
 shipObject.updateMatrixWorld(true);
 for(let i=0;i<7;i++){
  const localPos=new THREE.Vector3(R(-1.8,1.8),R(1.4,2.4),R(-3.3,3.3)),pos=shipObject.localToWorld(localPos);
  const part=mesh(debrisGeometry,wood,scene,pos.x,pos.y,pos.z);part.castShadow=false;part.receiveShadow=false;
  debris.push({m:part,vx:R(-5,5),vy:R(2,7),vz:R(-5,5),rx:R(-4,4),rz:R(-4,4),life:R(3.5,5.5)});
 }
}
function beginEnemySink(f){
 if(f.sinking)return;const q=f.o.position;f.sinking={elapsed:0,duration:4.8,baseY:q.y,side:f.side||1};f.state='hundiendose';f.cd=999;
 cannonBlast(q.x,1.4,q.z,'hull',1.18);puff(q.x,2,q.z,75);scatterDebris(f.o);sound.from(q,()=>sound.thud(1.1));
 for(let i=0;i<38;i++)spray.emit(q.x+R(-3,3),.2,q.z+R(-4,4),R(-2,2),R(2,7),R(-2,2),R(.55,1.25),R(.6,1.4));
 if(boardedEnemy===f){boardedEnemy=null;fly={x:f.side*2.4,y:7.5,z:0};sw.y=Math.max(sw.y,2.8);}
}
function beginPlayerSink(){
 if(playerSinking)return;playerSinking={elapsed:0,duration:4.8,baseY:wave(p.x,p.z,time),side:1};cannonBlast(p.x,1.4,p.z,'hull',1.25);puff(p.x,2,p.z,90);scatterDebris(me.o);sound.thud(1.2);
 for(let i=0;i<48;i++)spray.emit(p.x+R(-3,3),.2,p.z+R(-4,4),R(-2,2),R(2,7),R(-2,2),R(.55,1.35),R(.7,1.5));
 $('hint').textContent='¡El barco se está hundiendo!';
}
function updateSinking(dt){
 if(playerSinking){const s=playerSinking;s.elapsed+=dt;const t=clamp(s.elapsed/s.duration,0,1);me.o.position.y=s.baseY-2.7*t*t;me.o.rotation.z=s.side*(.06+1.05*t);me.o.rotation.x=-.45*t;if(Math.floor(s.elapsed*5)!==Math.floor((s.elapsed-dt)*5))puff(p.x,1,p.z,10);if(s.elapsed>=s.duration){playerSinking=null;end('Barco hundido',`Cofres: ${got} · Reliquias: ${relicsFound} · Tesoros submarinos: ${deepCachesFound} · Barcos hundidos: ${sunk}.`);}}
 for(let i=foes.length-1;i>=0;i--){const f=foes[i];if(!f.sinking)continue;const s=f.sinking;s.elapsed+=dt;const t=clamp(s.elapsed/s.duration,0,1),q=f.o.position; q.y=s.baseY-2.8*t*t;f.o.rotation.z=s.side*(.08+1.15*t);f.o.rotation.x=-.42*t;if(Math.floor(s.elapsed*4)!==Math.floor((s.elapsed-dt)*4)){puff(q.x,1,q.z,9);for(let n=0;n<5;n++)spray.emit(q.x+R(-2.8,2.8),.1,q.z+R(-3.5,3.5),R(-1.8,1.8),R(1.5,5),R(-1.8,1.8),R(.45,1),R(.5,1.1));}
  if(s.elapsed>=s.duration){scene.remove(f.o);foes.splice(i,1);sunk++;loot+=3;life=Math.min(100,life+15);sound.note(740,{level:.22,last:.55});hud();}
 }
 for(let i=debris.length-1;i>=0;i--){const d=debris[i],q=d.m.position;d.vy-=9.8*dt;q.x+=d.vx*dt;q.y+=d.vy*dt;q.z+=d.vz*dt;d.m.rotation.x+=d.rx*dt;d.m.rotation.z+=d.rz*dt;d.life-=dt;if(q.y<=wave(q.x,q.z,time)+.12||d.life<=0){scene.remove(d.m);debris.splice(i,1);}}
}
function updateProjectiles(dt){
 for(let i=balls.length-1;i>=0;i--){const b=balls[i],q=b.m.position;q.x+=b.vx*dt;q.y+=b.vy*dt;q.z+=b.vz*dt;b.life-=dt;let hit=false,kind='impact';
  if(b.mine){for(const f of foes){if(f.sinking||f.captured)continue;const localHit=local(f.o,q);if(Math.abs(localHit.x)<3.1&&localHit.z>-5.2&&localHit.z<5.2&&q.y>.25&&q.y<11){hit=true;kind='hull';if(--f.hp<=0)beginEnemySink(f);else{f.stun=.42;for(let n=0;n<10;n++)spray.emit(q.x+R(-1.5,1.5),q.y,q.z+R(-2,2),R(-2,2),R(1,4),R(-2,2),R(.2,.55),R(.35,.7));}break;}}}
  else{const victim=away()?sw:p,range=away()?3.1:5.5;if(Math.hypot(q.x-victim.x,q.z-victim.z)<range&&q.y<9&&q.y>-.3){hit=true;kind='hull';if(away())hurt(18);else{life-=9;hurt(5);triggerDamageFeedback(9,'wood');}}}
  const landY=ground(q.x,q.z),seaY=wave(q.x,q.z,time);if(!hit&&q.y<=seaY+.18){hit=true;kind='water';}else if(!hit&&landY>seaY+.25&&q.y<=landY+.18){hit=true;kind='ground';}
  if(hit){cannonBlast(q.x,Math.max(.2,q.y),q.z,kind,b.mine?1:.82);scene.remove(b.m);balls.splice(i,1);hud();}
  else if(b.life<=0||q.y<-32){scene.remove(b.m);balls.splice(i,1);}
 }
}
const sound=createSound(); sound.layer('mar','lowpass',.4,.6); sound.layer('viento','bandpass',.6);
let muted=false; $('mute').onclick=()=>{muted=sound.mute();$('mute').textContent=muted?'🔇 Silencio':'♫ Sonido';};
$('pause').onclick=()=>togglePause();
function togglePause(force){if(!on)return;paused=force===undefined?!paused:!!force;const battleButton=$('btnBattleRoyale');if(battleButton)battleButton.hidden=paused;$('panel').hidden=!paused;$('panel').dataset.s='pause';if(paused){document.exitPointerLock?.();$('head').textContent='Partida en pausa';$('text').textContent='El mar puede esperar. Cuando estés listo, continúa tu aventura.';$('go').textContent='Continuar';$('pause').textContent='▶ Seguir';sound.set('mar',0,380);sound.set('viento',0,700);}else{$('pause').textContent='Ⅱ Pausa';$('panel').hidden=true;}}

const balls=[], foes=[]; const ballG=new THREE.SphereGeometry(.35,10,8);
function puff(x,y,z,n=14){ for(let i=0;i<n;i++) smoke.emit(x,y,z,R(-3,3),R(0,3),R(-3,3),R(.8,2.2),R(.6,1.6)); }
function shoot(from,to,mine){ const a=from.position.clone(), l=Math.hypot(to.x-a.x,to.z-a.z)||1; a.x+=(to.x-a.x)/l*6; a.z+=(to.z-a.z)/l*6; const d=Math.hypot(to.x-a.x,to.z-a.z), t=Math.max(.5,d/38), m=mesh(ballG,iron,scene,a.x,3,a.z);
 balls.push({m,mine,vx:(to.x-a.x)/t,vz:(to.z-a.z)/t,vy:9.8*t/2-1.2/t,life:t+.3}); cannonBlast(a.x,2.5,a.z,'muzzle',.36);puff(a.x,2.5,a.z,5); playVariedSfx('cannon',mine?1.05:.65); }
function spawn(){
 const a=R(0,6.28),o=ship([.28,.02,.02]),f={o,h:0,hp:4,cd:2.5,state:'approach',crew:[],captainAlive:true,stun:0,bumpAt:0,side:Math.random()<.5?-1:1};
 o.position.set(p.x+Math.sin(a)*90,0,p.z+Math.cos(a)*90);foes.push(f);addEnemyCrew(f);
 // Rueda de gobierno para el capitán enemigo.
 const rw=new THREE.Group();rw.position.set(0,2.42,-2.25);o.add(rw);mesh(new THREE.TorusGeometry(.34,.045,7,18),wood,rw);for(let i=0;i<4;i++)mesh(new THREE.BoxGeometry(.82,.04,.045),wood,rw).rotation.z=i*Math.PI/4;f.wheel=rw;
 const capturedMat=mat([.035,.28,.22],{},{side:THREE.DoubleSide,emissive:new THREE.Color(.015,.12,.07),emissiveIntensity:.7});
 const pennant=mesh(new THREE.PlaneGeometry(1.25,.72,5,3),capturedMat,o,.06,11.9,1.45);pennant.visible=false;f.captureBanner=pennant;
}
function enemyAI(dt){
 const target=boardedEnemy?sw:(away()?sw:p);
 for(const f of foes){
  if(f.sinking)continue;
  const q=f.o.position,dx=target.x-q.x,dz=target.z-q.z,d=Math.hypot(dx,dz)||1,bearing=Math.atan2(dx,dz);let desired,speed;
  if(f===boardedEnemy){f.state=f.captured?'capturado_abordado':'abordado';desired=f.h;speed=0;}
  else if(f.captured){const escortDx=p.x-q.x,escortDz=p.z-q.z,escortD=Math.hypot(escortDx,escortDz)||1;f.state='escolta';desired=escortD>18?Math.atan2(escortDx,escortDz):f.h;speed=escortD>18?5.2:0;}
  else if(!f.captainAlive){f.state='sin_capitan';desired=f.h+Math.sin(time*.7)*.32;speed=2.2;f.stun=Math.max(0,f.stun-dt);}
  else if(d>48){f.state='aproximacion';desired=bearing;speed=10.5;}
  else if(d<18){f.state='repliegue';desired=bearing+Math.PI+f.side*.24;speed=7.2;}
  else{f.state='costado';desired=bearing+f.side*Math.PI*.5;speed=5.2;}
  // Evita acercarse de frente a las islas: rodea el obstáculo antes de corregir el rumbo.
  for(const isle of isles){const ix=q.x-isle.x,iz=q.z-isle.z,id=Math.hypot(ix,iz)||1,limit=isle.r+25;if(id<limit){const away=Math.atan2(ix,iz),blend=clamp((limit-id)/limit,0,1);desired=desired+angle(away-desired)*blend*.9+f.side*blend*.42;}}
  // Separación entre navíos rivales para evitar que se apilen.
  for(const other of foes){if(other===f)continue;const ox=q.x-other.o.position.x,oz=q.z-other.o.position.z,od=Math.hypot(ox,oz)||1;if(od<13)desired+=angle(Math.atan2(ox,oz)-desired)*.55;}
  f.h+=clamp(angle(desired-f.h),-1.05*dt,1.05*dt);move(f,speed,dt);
  if(collide(q)){f.h+=f.side*.65;f.o.position.y=wave(q.x,q.z,time);}
  f.stun=Math.max(0,f.stun-dt);
  f.crew.forEach(c=>c.userData.animate?.(time,f!==boardedEnemy&&c.userData.role==='crew'));if(f.wheel)f.wheel.rotation.z=Math.sin(time*1.4+f.side)*.12;
  const range=f.captainAlive&&!f.captured&&f!==boardedEnemy?52:0;f.cd-=dt;
  if(d<range&&f.cd<=0&&f.stun<=0){f.cd=2.65+Math.random()*.45;shoot(f.o,{x:target.x+R(-2.5,2.5),z:target.z+R(-2.5,2.5)},false);}
 }
}

let on=false, paused=false, life=100, got=0, sunk=0, cool=0, spawnIn=20, gear=0, playerSinking=null;
const debris=[];
const debrisGeometry=new THREE.BoxGeometry(1.5,.14,.28);
let hudClock=0;
function hud(){
 $('life').textContent=`Casco ${Math.max(0,Math.ceil(life))}%`;
 $('score').textContent=`Salud ${Math.max(0,Math.ceil(hp))} · Cofres ${got} · Reliquias ${relicsFound} · Cofres hundidos ${deepCachesFound} · Tripulación ${me.crew.length}/4 · Botín ${loot}`; const qm=missions[missionIndex];$('questText').textContent=missionActive?(missionProgress(qm)>=qm.goal?'¡Listo! Vuelve a tu barco y cobra el premio: ☰ Menú → Aceptar / Revisar encargo':`META: ${qm.kind==='chest'?'Sigue la flecha ▲ TESORO y abre 3 cofres':qm.desc} · ${missionProgress(qm)}/${qm.goal}`):`M · Encargo: ${qm.name}`;
 $('oxygen').hidden=!diving; $('oxygenSeconds').textContent=Math.ceil(o2); $('oxygenFill').style.width=`${clamp(o2/40,0,1)*100}%`;
 const origin=away()?sw:p; let best=null,dist=Infinity;
 for(const c of chests)if(c.visible){const d=Math.hypot(c.position.x-origin.x,c.position.z-origin.z);if(d<dist){dist=d;best=c;}}
 const tag=$('treasure');tag.hidden=!on||!best;
 if(land){let rbest=null,rd=Infinity;for(const r of relics)if(!r.found){const d=Math.hypot(r.position.x-origin.x,r.position.z-origin.z);if(d<rd){rd=d;rbest=r;}}if(rbest){tag.hidden=false;const b=Math.atan2(rbest.position.x-origin.x,rbest.position.z-origin.z),rel=angle(b-(me.h+man.yaw));guide(tag,rel,rd,'RELIQUIA');}else tag.hidden=true;}
 else if(diving){let cbest=null,cd=Infinity;for(const c of deepCaches)if(!c.found){const d=c.position.distanceTo(origin);if(d<cd){cd=d;cbest=c;}}if(cbest){tag.hidden=false;const b=Math.atan2(cbest.position.x-origin.x,cbest.position.z-origin.z),rel=angle(b-man.yaw);guide(tag,rel,cd,'NAUFRAGIO');}else tag.hidden=true;}
 else if(best){const bearing=Math.atan2(best.position.x-origin.x,best.position.z-origin.z), facing=me.h+man.yaw, rel=angle(bearing-facing);guide(tag,rel,dist,'TESORO');}
 const targetOrigin=away()?sw:p, targetFacing=away()?man.yaw:me.h+man.yaw;let aimed=null,aimDist=105;
 for(const f of foes){if(f.sinking||f.captured)continue;const q=f.o.position,d=Math.hypot(q.x-targetOrigin.x,q.z-targetOrigin.z),bearing=Math.atan2(q.x-targetOrigin.x,q.z-targetOrigin.z);if(d<aimDist&&Math.abs(angle(bearing-targetFacing))<.48){aimed=f;aimDist=d;}}
 const targetInfo=$('targetInfo');targetInfo.hidden=!on||!aimed; if(aimed){$('targetName').textContent=`RIVAL ${Math.round(aimDist)} m`;$('targetFill').style.width=`${clamp(aimed.hp/4,0,1)*100}%`;}
}
function collectChests(at,range){let changed=false;for(const c of chests)if(c.visible&&Math.hypot(c.position.x-at.x,c.position.z-at.z)<range){c.visible=false;got++;if(c.userData.saveId){openedChests.add(c.userData.saveId);changed=true;}[523,659,784].forEach((h,i)=>sound.note(h,{delay:i*.09}));}if(changed)saveWorldProgress();hud();}
function end(title,msg){ $('panel').dataset.s='end'; on=false; paused=false; $('pause').textContent='Ⅱ Pausa'; $('treasure').hidden=true; $('oxygen').hidden=true; $('head').textContent=title; $('text').textContent=msg; $('go').textContent='Jugar otra vez'; $('panel').hidden=false; $('pad').hidden=true;$('hotbar').hidden=true;syncAttackButton();$('hint').textContent='';$('hint').classList.remove('show');noticeTimer=0; document.exitPointerLock?.(); }
$('go').onclick=()=>{ if(paused){togglePause(false);return;} sound.start(); for(const f of foes)scene.remove(f.o);for(const b of balls)scene.remove(b.m);for(const d of debris)scene.remove(d.m);debris.length=0;foes.length=balls.length=0;playerSinking=null; chests.forEach(c=>c.visible=!openedChests.has(c.userData.saveId));relicsFound=0;deepCachesFound=0;relics.forEach(r=>{r.found=false;r.group.visible=true;});deepCaches.forEach(c=>{c.found=false;c.group.visible=true;});touchMove.x=touchMove.y=0;if(stickKnob)stickKnob.style.transform='translate(0,0)'; p.set(0,0,0); me.h=Math.PI; me.v=0; life=100; got=sunk=0; spawnIn=20; paused=false; $('pause').textContent='Ⅱ Pausa'; gear=0;diving=false;land=false;fly=null;boardedEnemy=null;boardedLocal.set(0,1.88,0);swordEquipped=false;swordCooldown=0;swordSwing=0;swordDrawAmount=0;$('swordSlot').classList.remove('selected');$('swordSlot').setAttribute('aria-pressed','false');$('swordSlot').querySelector('.itemName').textContent='Espada';hp=100; hop=hopV=0; coins.forEach(q=>q.visible=true); water(false); loot=0; guns=1; missionIndex=0;missionActive=false;missionDone.fill(false);crewRole=0; pearls.forEach(q=>q.visible=true); Object.assign(man,{x:0,z:-3,yaw:0,pitch:-.08,helm:false}); keys.clear();noticeTimer=0;$('hint').classList.remove('show');on=true;$('hotbar').hidden=false;$('panel').hidden=true;$('treasure').hidden=false;$('go').blur();$('pad').hidden=!matchMedia('(pointer:coarse)').matches;if(!missionDone[missionIndex])missionActive=true;syncAttackButton();hud(); };
function collide(q){ for(const s of isles){ const dx=q.x-s.x, dz=q.z-s.z, d=Math.hypot(dx,dz), m=s.r+6; if(d<m){ q.x=s.x+dx/d*m; q.z=s.z+dz/d*m; return true; } } return false; }
const move=(s,v,dt)=>{ s.o.position.x+=Math.sin(s.h)*v*dt; s.o.position.z+=Math.cos(s.h)*v*dt; };

let time=0;
function moveSea(cx,cz){
 const g=sea.geometry,p=g.attributes.position,n=g.attributes.normal,calm=reducedMotion?.035:1;
 sea.position.set(Math.round(cx/4.8)*4.8,0,Math.round(cz/4.8)*4.8); sea.frustumCulled=false;
 for(let i=0;i<p.count;i++){const lx=p.getX(i),lz=p.getZ(i),x=lx+sea.position.x,z=lz+sea.position.z;
  const fade=clamp((260-Math.max(Math.abs(lx),Math.abs(lz)))/110,0,1)*calm;let y=0,sx=0,sz=0;
  if(fade)for(const [dx,dz,f,v,a] of SWELL){const ph=(x*dx+z*dz)*f+time*v,c=Math.cos(ph)*a*f;y+=Math.sin(ph)*a;sx+=c*dx;sz+=c*dz;}
  const nx=-sx*fade,nz=-sz*fade,l=Math.hypot(nx,1,nz);p.setY(i,y*fade);n.setXYZ(i,nx/l,1/l,nz/l);}
 p.needsUpdate=n.needsUpdate=true;
}
function step(dt){ time+=dt; updateWorldChunks();
 man.jumpBuf=Math.max(0,(man.jumpBuf||0)-dt);man.sprint=false;
 for(const s of [me,...foes]){if(s.sinking)continue;floatShip(s.o,s.h,time,dt);}
 if(!on||paused)return;
 hudClock-=dt;if(hudClock<=0){hudClock=.2;hud();}if(noticeTimer>0){noticeTimer-=dt;if(noticeTimer<=0)$('hint').classList.remove('show');}
 const k=(...a)=>a.some(c=>keys.has(c))?1:0,x=axisX(k),y=axisY(k);
 if(!playerSinking){spawnIn-=dt;if(spawnIn<=0&&foes.filter(f=>!f.captured&&!f.sinking).length<3&&foes.filter(f=>f.captured).length<2){spawn();spawnIn=18;}}
 enemyAI(dt);if(me.crew)me.crew.forEach(c=>{c.userData.animate?.(time,Math.hypot(touchMove.x,touchMove.y)>.15);if(c.userData.assignment==='Reparaciones'&&life<100&&time>(c.userData.repairAt||0)){c.userData.repairAt=time+5;life=Math.min(100,life+1.5);}});bump();
 swordCooldown=Math.max(0,swordCooldown-dt);swordSwing=Math.max(0,swordSwing-dt);
 if(boardedEnemy){walkEnemy(dt,k);if(swordEquipped&&k('Space'))attackSword();}
 else if(fly){soar(dt);}
 else if(land){walk(dt,k);}
 else if(diving){swim(dt,k);}
 else if(!playerSinking){
  if(hop||hopV){hopV-=12*dt;hop=Math.max(0,hop+hopV*dt);if(!hop)hopV=0;}
  hp=Math.min(100,hp+2*dt);
  if(man.helm){man.vx=man.vz=0;me.h-=x*.7*dt;gear=clamp(gear+y*8*dt,0,18);wheel.rotation.z+=x*2*dt;}
  else{const sn=Math.sin(man.yaw),cs=Math.cos(man.yaw),n=Math.max(1,Math.hypot(x,y)),high=hop>.65,run=!!(x||y)&&wantsSprint(),speed=(hop?4.5:run?5:3.5)/n;
man.sprint=run;
// Inercia corta: arranca y frena suave.
man.vx=damp(man.vx||0,(sn*y-cs*x)*speed,14,dt);man.vz=damp(man.vz||0,(cs*y+sn*x)*speed,14,dt);
if(high){const ox=man.x+man.vx*dt,oz=man.z+man.vz*dt;man.x=ox;man.z=oz;if(!inside({x:ox,z:oz})){const up=hop,vy=hopV;leave();sw.y+=up*1.6;fly={x:0,y:vy*1.6,z:0};}}
else{const nz=clamp(man.z+man.vz*dt,-3.2,3.9),nx=clamp(man.x+man.vx*dt,-deckWidth(man.z),deckWidth(man.z));
// Cada eje por separado para deslizar junto a mástiles y caja. Si ya está dentro, se le deja salir.
const stuck=deckBlocked(man.x,man.z);
if(stuck||!deckBlocked(nx,man.z))man.x=nx;else man.vx=0;
if(stuck||!deckBlocked(man.x,nz))man.z=nz;else man.vz=0;
man.x=clamp(man.x,-deckWidth(man.z),deckWidth(man.z));
// La cuerda en cubierta es caminable: da un ligero paso elevado en vez de bloquearte.
const onRopeCoil=Math.hypot(man.x-.72,man.z+2.75)<.46;
man.ropeStep=damp(man.ropeStep||0,onRopeCoil?.13:0,14,dt);}
if(x||y)man.bob+=dt*(run?12:9);}
  // Salto pulsado justo antes de tocar cubierta.
  if(man.jumpBuf>0&&!hop&&!hopV){man.jumpBuf=0;man.helm=false;hopV=5.5;}
  const navBoost=me.crew.some(c=>c.userData.assignment==='Navegación')?.8:0;me.v=damp(me.v,Math.min(18,gear+navBoost),.8,dt);move(me,me.v,dt);if(collide(p))me.v=damp(me.v,0,4,dt);
  cool-=dt;if(k('Space')&&cool<=0){cool=.8;tutoShot=true;const a=me.h+man.yaw;let best=null,d=90;for(const f of foes){if(f.sinking)continue;const q=f.o.position,l=q.distanceTo(p);if(l<d&&Math.abs(angle(Math.atan2(q.x-p.x,q.z-p.z)-a))<.35){d=l;best=f;}}const to=best?best.o.position:{x:p.x+Math.sin(a)*45,z:p.z+Math.cos(a)*45};const crewCannons=me.crew.filter(c=>c.userData.assignment==='Cañones').length,shots=Math.min(4,guns+crewCannons);for(let n=0;n<shots;n++){const off=(n-(shots-1)/2)*4;shoot(me.o,{x:to.x+Math.cos(a)*off*.6,z:to.z-Math.sin(a)*off*.6},true);}}
  if(noticeTimer<=0){stepHint($('hint'),man.helm?'W/S · VELOCIDAD   A/D · TIMÓN   E · SOLTAR':nearHelm()?'E · TOMAR EL TIMÓN':loot>=5&&(guns<3||life<100)?'R · MEJORAR CAÑONES / REPARAR':'J · SALTAR / DESEMBARCAR');$('hint').classList.toggle('show',!!$('hint').textContent);}
 }
 updateProjectiles(dt);
 updateBlastEffects(dt);
 updateSinking(dt);
 if(on&&life<=0&&!playerSinking)beginPlayerSink();
 collectChests(boardedEnemy?sw:p,boardedEnemy?4:9);
 if(on&&!playerSinking&&got>=10)end('¡Tesoro conseguido!',`Eres el terror de los mares. Barcos hundidos: ${sunk}.`);
}

// --- Menú de inicio: botones extra y cámara cinematográfica ---
const actions=$('panel').querySelector('.startActions');
actions.insertAdjacentHTML('beforeend','<button id="btnMulti" type="button">🌐 Multijugador</button><button id="btnCfg" type="button">⚙ Configuración</button><button id="btnCred" type="button">📜 Créditos</button><button id="btnHome" type="button">⌂ Menú principal</button>');
document.body.insertAdjacentHTML('beforeend','<dialog id="credits"><h2>Créditos</h2><p>Mar de Calaveras<br>Motor engine.js (MIT) · Enrique Rocha<br>Gráficos con Three.js</p><form method="dialog"><button>Cerrar</button></form></dialog>');
$('go').textContent='▶ Jugar';if($('btnBattleRoyale'))$('btnBattleRoyale').textContent='⚔ Battle Royale';
$('btnMulti').onclick=()=>$('panel').classList.toggle('multi');
$('btnCfg').onclick=e=>{e.stopPropagation();$('gfxBtn').click();};
$('btnCred').onclick=()=>$('credits').showModal();
$('btnHome').onclick=()=>location.reload();
let menuMix=1;const menuEye=new THREE.Vector3(),menuAt=new THREE.Vector3(),menuQ=new THREE.Quaternion(),menuM=new THREE.Matrix4(),menuSun=new THREE.Vector3();
function menuCamera(cam,dt){
 menuMix=on?damp(menuMix,0,2.4,dt):1;if(menuMix<.002)return;
 const tall=cam.aspect<1;me.o.updateMatrixWorld();
 me.o.localToWorld(menuEye.set(tall?7:8,4.5,tall?25:17));me.o.localToWorld(menuAt.set(tall?0:-6,tall?-1:2.5,0));
 menuQ.setFromRotationMatrix(menuM.lookAt(menuEye,menuAt,cam.up));
 cam.position.lerp(menuEye,menuMix);cam.quaternion.slerp(menuQ,menuMix);
 if(!on){ // sol bajo de amanecer a la derecha del encuadre, y espuma en la proa
  menuSun.set(.75,.12,-.65).applyQuaternion(menuQ);menuSun.y=.13;world.uniforms.uSun.value.copy(menuSun.normalize());
  me.o.localToWorld(menuAt.set((Math.random()-.5)*2,.2,5));
  if(!reducedMotion)spray.emit(menuAt.x,menuAt.y,menuAt.z,R(-2,2),R(1,4),R(-2,2),R(.3,.8),R(.4,1));}
 cam.updateMatrixWorld(true);
}
function frame(dt){ if(paused)return; for(const k of chests){ k.rotation.y+=dt*(reducedMotion?.18:1); k.position.y=.6+wave(k.position.x,k.position.z,time); }
 const seaCenter=away()?sw:p;if(gfx.waves||!sea.userData.set){sea.userData.set=1;moveSea(seaCenter.x,seaCenter.z);}else sea.position.set(Math.round(seaCenter.x/4.8)*4.8,0,Math.round(seaCenter.z/4.8)*4.8);if(boardedEnemy&&foes.includes(boardedEnemy)){boardedEnemy.o.updateMatrixWorld();sw.copy(boardedEnemy.o.localToWorld(_v1.copy(boardedLocal)));}
 const showDown=on&&diving;$('downButton').hidden=!showDown;if(!showDown)releaseDown();
 me.o.updateMatrixWorld();const cam=world.camera;cam.position.set(man.x,3.0+(man.helm?0:Math.sin(man.bob)*.025)+hop+(man.ropeStep||0),man.z);me.o.localToWorld(cam.position);if(away())cam.position.copy(sw);
 if(away())cam.quaternion.identity();else cam.quaternion.copy(me.o.quaternion);cam.quaternion.multiply(_q1.setFromEuler(_e1.set(man.pitch,Math.PI+man.yaw,0,'YXZ')));
 if(camShake>0){cam.position.x+=(Math.random()-.5)*camShake*.35;cam.position.y+=(Math.random()-.5)*camShake*.28;}
 swordDrawAmount=damp(swordDrawAmount,swordEquipped?1:0,13,dt);
 const swing=swordSwing>0?1-swordSwing/.42:0;
 // El arma es un objeto de la escena, no un hijo de la cámara: sigue la cámara en espacio mundo.
 // Así el renderizador de Three.js sí la dibuja en móviles y escritorio.
 menuCamera(cam,dt);cam.updateMatrixWorld(true);
 const swordOffset=_v2.set((hands[1]==='sword'?-.49:.49)+Math.sin(time*2.1)*.016,-.46+Math.sin(man.bob)*.035+(1-swordDrawAmount)*.76,-1.30).applyQuaternion(cam.quaternion);
 swordRig.position.copy(cam.position).add(swordOffset);
 swordRig.quaternion.copy(cam.quaternion).multiply(_q1.setFromEuler(_e1.set(-.16,hands[1]==='sword'?.18:-.18,hands[1]==='sword'?.24:-.24,'XYZ')));
 swordRig.visible=on&&swordEquipped&&swordDrawAmount>.035&&!diving;
 handsView(cam);
 swordPivot.position.y=(1-swordDrawAmount)*-.72;
 swordPivot.rotation.set(-.24-Math.sin(swing*Math.PI)*.98,-.12+Math.sin(swing*Math.PI)*.18,-.24+Math.sin(swing*Math.PI)*1.18);
 man.fov=damp(man.fov||72,on&&man.sprint?76.5:72,7,dt);if(Math.abs(cam.fov-man.fov)>.01){cam.fov=man.fov;cam.updateProjectionMatrix();}
 under.visible=diving||gfx.bottom;
 for(const b of islandBatches){const c=b.userData.cullCenter||b.position,r=b.userData.cullRadius||0,dx=cam.position.x-c.x,dz=cam.position.z-c.z,dist=Math.max(0,Math.hypot(dx,dz)-r);if(b.userData.lod==='near')b.visible=dist<560;else if(b.userData.lod==='far')b.visible=dist>=500&&dist<1650;else b.visible=dist<1320;}
 for(const ch of worldChunks.values()){const dx=ch.root.userData.cullCenterX-cam.position.x,dz=ch.root.userData.cullCenterZ-cam.position.z;const streamReach=CHUNK_SIZE*(CHUNK_RADIUS+.65);ch.root.visible=dx*dx+dz*dz<streamReach*streamReach;ch.caves.visible=(diving||gfx.bottom)&&ch.root.visible;} if(diving){deepCaches.forEach((c,i)=>{if(!c.found){c.group.rotation.y+=dt*.18;c.group.position.y=c.baseY+Math.sin(time*1.7+i)*.24;}}); world.sun.castShadow=false; school.forEach((f,i)=>{ const c=centers[f.c], a=f.a+time*.5; dum.position.set(c[0]+Math.cos(a)*f.r,c[1]+f.y,c[2]+Math.sin(a)*f.r); dum.rotation.set(0,-a,0); dum.scale.setScalar(1); dum.updateMatrix(); fish.setMatrixAt(i,dum.matrix); }); fish.instanceMatrix.needsUpdate=true;
 for(const chunk of underwaterChunks){const dx=chunk.userData.cullCenterX-cam.position.x,dz=chunk.userData.cullCenterZ-cam.position.z,reach=chunk.userData.cullRadius+(chunk.boundingSphere?.radius??0);chunk.visible=dx*dx+dz*dz<reach*reach;}
 } else world.sun.castShadow=gfx.shadows; world.shadowAt(away()?sw:p); coins.forEach(q=>q.rotation.set(1.57,0,time*2)); smoke.update();spray.update();bladeSparks.update();cannonFire.update();sound.set('mar',.25,380); sound.set('viento',on?me.v*.006:.03,700); }
// Sable 3D de abordaje: geometría real dentro de la escena, sincronizada con la cámara.
// Hoja curva de acero, bisel, canal central, guarda de latón, empuñadura envuelta y mano visible.
function createDetailedHand({ side = 1, pose = 'sword', skin = skinMat, sleeve = sleeveMat, cuff = cuffMat } = {}) {
  const root = new THREE.Group();
  const s = side; // 1 = derecha, -1 = izquierda

  // Antebrazo con manga cónica y pliegues de tela.
  const arm = new THREE.Group();
  arm.position.set(0, -.30, .06);
  arm.rotation.set(.18, 0, -s * .14);
  root.add(arm);
  mesh(new THREE.CylinderGeometry(.092, .135, .52, 14), sleeve, arm, 0, -.22, 0);
  for (let i = 0; i < 3; i++) {
    const fold = mesh(new THREE.TorusGeometry(.104 + i * .009, .016, 8, 18), sleeve, arm, 0, -.06 - i * .11, 0);
    fold.rotation.x = Math.PI / 2 + .08 * (i % 2 ? 1 : -1);
  }
  // Puño dorado / cuero con costuras.
  mesh(new THREE.CylinderGeometry(.098, .104, .095, 16), cuff, arm, 0, .04, 0);
  const rim = mesh(new THREE.TorusGeometry(.098, .011, 8, 18), cuff, arm, 0, .085, 0);
  rim.rotation.x = Math.PI / 2;

  // Muñeca visible uniendo el antebrazo y la palma.
  mesh(new THREE.CylinderGeometry(.068, .074, .085, 12), skin, root, 0, -.22, .055);

  // Palma esculpida (más ancha en nudillos, más fina en muñeca).
  const palmShape = new THREE.Shape();
  palmShape.moveTo(-.066, -.10);
  palmShape.quadraticCurveTo(-.088, .01, -.086, .085);
  palmShape.quadraticCurveTo(0, .115, .086, .085);
  palmShape.quadraticCurveTo(.092, .01, .066, -.10);
  palmShape.quadraticCurveTo(0, -.12, -.066, -.10);
  const palmGeo = new THREE.ExtrudeGeometry(palmShape, { depth: .048, bevelEnabled: true, bevelThickness: .022, bevelSize: .018, bevelSegments: 4 });
  palmGeo.center();
  const palm = mesh(palmGeo, skin, root, 0, -.105, .078);
  palm.rotation.x = -.12;

  // Base muscular del pulgar (eminencia tenar).
  const thenar = mesh(new THREE.SphereGeometry(.052, 12, 10), skin, root, -s * .068, -.145, .058);
  thenar.scale.set(.9, 1.35, .82);

  // 4 dedos articulados con 3 falanges cada uno, nudillos y uñas sutiles.
  const gripRadius = pose === 'torch' ? .058 : .064;
  const widths = [.021, .0225, .021, .018];
  const lengths = [.072, .080, .074, .058];
  const nailMat = new THREE.MeshStandardMaterial({ color: 0xe3b99f, roughness: .45 });
  for (let i = 0; i < 4; i++) {
    const t = (i - 1.5);
    const x = s * t * .044;
    const baseY = -.012 + (1.5 - Math.abs(t)) * .012;
    const knuckle = mesh(new THREE.SphereGeometry(widths[i] * 1.18, 10, 8), skin, root, x, baseY, .088);
    knuckle.scale.set(1.05, .92, .95);

    const fingerRoot = new THREE.Group();
    fingerRoot.position.set(x, baseY, .088);
    fingerRoot.rotation.set(pose === 'torch' ? -1.18 : -1.28, 0, -s * t * .055);
    root.add(fingerRoot);

    // Falange proximal
    const f1 = mesh(new THREE.CapsuleGeometry(widths[i], lengths[i], 5, 8), skin, fingerRoot, 0, lengths[i] * .55, 0);
    // Falange media
    const mid = new THREE.Group();
    mid.position.set(0, lengths[i] + .008, 0);
    mid.rotation.x = -1.12;
    fingerRoot.add(mid);
    mesh(new THREE.CapsuleGeometry(widths[i] * .92, lengths[i] * .76, 5, 8), skin, mid, 0, lengths[i] * .42, 0);
    // Falange distal + uña
    const tip = new THREE.Group();
    tip.position.set(0, lengths[i] * .8 + .004, 0);
    tip.rotation.x = -.62;
    mid.add(tip);
    mesh(new THREE.CapsuleGeometry(widths[i] * .82, lengths[i] * .52, 5, 8), skin, tip, 0, lengths[i] * .28, 0);
    const nail = mesh(new THREE.BoxGeometry(widths[i] * 1.15, lengths[i] * .3, .006), nailMat, tip, 0, lengths[i] * .36, widths[i] * .76);
    nail.rotation.x = -.08;
    // Pequeño ajuste radial para abrazar el mango.
    f1.position.z = -gripRadius * .12;
  }

  // Pulgar opuesto (2 falanges) rodeando el otro lado del mango.
  const thumbRoot = new THREE.Group();
  thumbRoot.position.set(-s * .078, -.105, .052);
  thumbRoot.rotation.set(-.58, s * .72, s * .85);
  root.add(thumbRoot);
  mesh(new THREE.CapsuleGeometry(.024, .068, 5, 8), skin, thumbRoot, 0, .042, 0);
  const thumbTip = new THREE.Group();
  thumbTip.position.set(0, .078, 0);
  thumbTip.rotation.set(-.72, 0, -s * .22);
  thumbRoot.add(thumbTip);
  mesh(new THREE.CapsuleGeometry(.021, .054, 5, 8), skin, thumbTip, 0, .034, 0);
  mesh(new THREE.BoxGeometry(.024, .018, .006), nailMat, thumbTip, 0, .045, .018);

  return root;
}

const swordRig=new THREE.Group(),swordPivot=new THREE.Group();swordRig.add(swordPivot);scene.add(swordRig);
const sleeveMat=pbrMat([.055,.105,.17],'cloth',{roughness:.95,normalStrength:.3,aoIntensity:.4}),cuffMat=pbrMat([.78,.53,.24],'metal',{metalness:.86,roughness:.32,normalStrength:.2,aoIntensity:.45}),handMat=skinMat,
      bladeMat=pbrMat([.63,.76,.82],'metal',{metalness:.94,roughness:.24,normalStrength:.26,aoIntensity:.42}),edgeMat=pbrMat([.88,.94,.96],'metal',{metalness:.96,roughness:.2,normalStrength:.18,aoIntensity:.35}),rubyMat=mat([.42,.025,.018],{},{metalness:.42,roughness:.2});
// Empuñadura con cuero oscuro y vueltas claras.
const grip=mesh(new THREE.CylinderGeometry(.052,.062,.39,10),wood,swordPivot,0,-.12,0);grip.rotation.z=-.035;
for(let i=0;i<6;i++){const wrap=mesh(new THREE.TorusGeometry(.057,.012,6,14),cuffMat,swordPivot,0,-.29+i*.057,0);wrap.rotation.x=Math.PI/2;}
mesh(new THREE.SphereGeometry(.095,10,8),gold,swordPivot,0,-.36,0);
const pommelGem=mesh(new THREE.OctahedronGeometry(.065,1),rubyMat,swordPivot,0,-.39,.035);pommelGem.rotation.z=.2;
// Guarda curva tipo cesta con extremos esféricos y quillons hacia delante.
const guardCurve=new THREE.CatmullRomCurve3([new THREE.Vector3(-.28,.02,.02),new THREE.Vector3(-.27,.15,.015),new THREE.Vector3(-.16,.22,-.005),new THREE.Vector3(0,.24,-.025),new THREE.Vector3(.16,.22,-.005),new THREE.Vector3(.27,.15,.015),new THREE.Vector3(.28,.02,.02)]);
mesh(new THREE.TubeGeometry(guardCurve,28,.032,8,false),cuffMat,swordPivot);
mesh(new THREE.BoxGeometry(.37,.065,.085),gold,swordPivot,0,.045,0);
for(const x of [-.28,.28])mesh(new THREE.SphereGeometry(.052,8,7),gold,swordPivot,x,.02,.02);
// Hoja ancha, afilada y ligeramente curvada: no es un plano ni un icono.
const bladeShape=new THREE.Shape();bladeShape.moveTo(-.075,0);bladeShape.lineTo(.075,0);bladeShape.quadraticCurveTo(.145,.32,.15,.68);bladeShape.quadraticCurveTo(.14,1.04,.055,1.42);bladeShape.quadraticCurveTo(.03,1.49,0,1.52);bladeShape.quadraticCurveTo(-.035,1.42,-.065,1.1);bladeShape.quadraticCurveTo(-.105,.58,-.075,0);
const bladeGeo=new THREE.ExtrudeGeometry(bladeShape,{depth:.065,bevelEnabled:true,bevelSegments:3,steps:1,bevelSize:.018,bevelThickness:.018});
mesh(bladeGeo,bladeMat,swordPivot,0,.205,-.032);
// Canal central y filo luminoso para que la hoja se lea claramente en pantalla.
mesh(new THREE.BoxGeometry(.018,.9,.012),edgeMat,swordPivot,.008,.72,.038);
mesh(new THREE.BoxGeometry(.012,.84,.009),cuffMat,swordPivot,-.052,.67,.039);
// Mano anatómica agarrando la empuñadura.
const swordHand=createDetailedHand({side:1,pose:'sword',skin:handMat,sleeve:sleeveMat,cuff:cuffMat});
swordHand.position.set(.01,-.08,.04); swordHand.scale.setScalar(1.38); swordPivot.add(swordHand);
swordRig.scale.setScalar(.78);swordRig.traverse(o=>{if(o.isMesh){o.castShadow=false;o.receiveShadow=false;}});swordRig.visible=false;

world.ready().then(()=>{document.documentElement.dataset.pbr='ready';}).catch(e=>{console.warn('No se pudieron cargar algunos mapas PBR; se conservarán los materiales base.',e);document.documentElement.dataset.pbr='fallback';});

// --- Multijugador: Coop (mismo barco) y PvE (dos barcos) ---
const NET={link:null,peer:null,other:null,avatar:null,tick:0,echo:false};
const plainShoot=shoot;
function localShoot(from,to,mine){ plainShoot(from,to,mine);
 const a=from.position,l=Math.hypot(to.x-a.x,to.z-a.z)||1,dx=(to.x-a.x)/l,dz=(to.z-a.z)/l;
 for(let i=0;i<12;i++){const f=R(2,11);smoke.emit(a.x+dx*6,3+R(-.3,.5),a.z+dz*6,dx*f+R(-1.5,1.5),R(0,1.6),dz*f+R(-1.5,1.5),R(1.4,3.4),R(1.2,2.6));}
}
shoot=function(from,to,mine){ localShoot(from,to,mine); const l=NET.link; if(l&&mine&&!NET.echo&&l.ws.readyState===1){const a=from.position;l.ws.send(JSON.stringify({t:'fire',x:a.x,z:a.z,tx:to.x,tz:to.z}));} };
function netJoin(l){
 NET.link=l; NET.peer=null; let n=0;
 l.ws.onmessage=e=>{const m=JSON.parse(e.data);
  if(m.t==='state'){if(!NET.peer)setNotice('Tu compañero está conectado',3);NET.peer=m;}
  else if(m.t==='fire'&&on){NET.echo=true;localShoot({position:new THREE.Vector3(m.x,3,m.z)},{x:m.tx,z:m.tz},true);NET.echo=false;}
  else if(m.t==='loot'&&l.host){loot=Math.max(0,loot+m.d);hud();}
  else if(m.t==='bye'){netClear();setNotice('Tu compañero se desconectó',3);}};
 l.ws.onclose=()=>{netClear();NET.link=null;setNotice('Conexión perdida',3);};
 if(!l.host){ for(const f of foes)scene.remove(f.o); foes.length=0; if(l.mode==='pve')p.x=28; }
}
function netClear(){ if(NET.other)scene.remove(NET.other); if(NET.avatar)NET.avatar.removeFromParent(); NET.other=NET.avatar=NET.peer=null; }
function netApply(){
 const l=NET.link,m=NET.peer; if(!m)return; const coop=l.mode==='coop';
 if(!NET.avatar)NET.avatar=pirateModel('crew',[.5,.08,.08]);
 const a=NET.avatar;
 if(m.away){ if(a.parent!==scene)scene.add(a); a.scale.setScalar(2.3); a.position.set(m.away[0],m.away[1]-3,m.away[2]); a.rotation.y=m.yaw+0; }
 else{
  let deck=me.o;
  if(!coop){ if(!NET.other)NET.other=ship([.2,.45,.7]); deck=NET.other; const o=NET.other.position;o.x+=(m.x-o.x)*.25;o.z+=(m.z-o.z)*.25;floatShip(NET.other,m.h,time,.016); }
  if(a.parent!==deck)deck.add(a); a.scale.setScalar(1); a.position.set(m.man[0],1.78,m.man[1]); a.rotation.y=m.yaw;
 }
 if(l.host)return;
 // El invitado copia los enemigos del anfitrión
 spawnIn=1e9;
 const ids=new Set(m.foes.map(q=>q[0]));
 for(const f of foes)if(!ids.has(f.netId)&&!f.sinking)beginEnemySink(f);
 for(const [id,x,z,h,hp] of m.foes){
  let f=foes.find(q=>q.netId===id);
  if(!f){f={netId:id,o:ship([.28,.02,.02]),h,hp:999,cd:2.5,state:'approach',crew:[],captainAlive:true,stun:0,bumpAt:0,side:1};f.o.position.set(x,0,z);foes.push(f);addEnemyCrew(f);}
  if(f.sinking)continue; const o=f.o.position;o.x+=(x-o.x)*.25;o.z+=(z-o.z)*.25;f.h=h;f.hp=999;
 }
 if(coop){ man.helm=false; me.v=0; p.x+=(m.x-p.x)*.25; p.z+=(m.z-p.z)*.25; me.h+=angle(m.h-me.h)*.25; life=m.life; if(life<=0&&!playerSinking)beginPlayerSink(); }
}
let nextFoeId=1;
function netSend(){
 const l=NET.link; if(l.ws.readyState!==1)return;
 const s={t:'state',x:p.x,z:p.z,h:me.h,man:[man.x,man.z],yaw:man.yaw,away:away()?[sw.x,sw.y,sw.z]:null,life,loot};
 if(l.host)s.foes=foes.filter(f=>!f.sinking&&!f.captured).map(f=>[f.netId??=nextFoeId++,f.o.position.x,f.o.position.z,f.h,f.hp]);
 l.ws.send(JSON.stringify(s));
}
function netStep(dt){
 const l=window.MDC_NET;
 if(l&&on){netJoin(l);window.MDC_NET=null;}
 if(NET.link&&on)netApply();
 step(dt);
 if(NET.link&&on&&(NET.tick+=dt)>=.1){NET.tick=0;netSend();}
}
// --- Estela, olas y salpicaduras ---
const foam=createParticles(world,{color:[.9,.97,1],gravity:3.5,drag:1.4,opacity:.8,max:2600});
const mist=createParticles(world,{color:[.92,.97,1],gravity:.5,drag:1.8,opacity:.34,max:900,puffs:puffTex});
const waveGeo=new THREE.CircleGeometry(1,10).rotateX(-Math.PI/2), wakes=[], lastPos=new WeakMap();
for(let i=0;i<220;i++){const m=new THREE.Mesh(waveGeo,new THREE.MeshBasicMaterial({color:0xcfeef5,transparent:true,opacity:0,depthWrite:false}));m.visible=false;m.renderOrder=150;scene.add(m);wakes.push({m,age:9,life:1,vx:0,vz:0,a:0});}
let wakeAt=0;
function addWake(x,z,h,vx,vz,a){const w=wakes[wakeAt=(wakeAt+1)%wakes.length];w.age=0;w.life=R(1.6,2.6);w.vx=vx;w.vz=vz;w.a=a;w.m.position.set(x,0,z);w.m.rotation.y=h;w.m.visible=true;}
function shipWake(o,h,dt){
 let s=lastPos.get(o); if(!s){lastPos.set(o,s={x:o.position.x,z:o.position.z,v:0,t:0});return;}
 const d=Math.hypot(o.position.x-s.x,o.position.z-s.z); s.x=o.position.x;s.z=o.position.z;
 s.v+=((d<5?d/Math.max(dt,.001):0)-s.v)*Math.min(1,dt*4);
 const k=clamp(s.v/14,0,1); if(k<.08)return;
 const fx=Math.sin(h),fz=Math.cos(h),rx=fz,rz=-fx, at=(f,r)=>[s.x+fx*f+rx*r,s.z+fz*f+rz*r];
 for(const side of [-1,1]){
  for(let i=0;i<Math.ceil(5*k);i++){const [x,z]=at(R(8,11),side*R(.8,2.6)),out=side*R(2,6)*k;foam.emit(x,wave(x,z,time)+.4,z,rx*out+fx*s.v*.35,R(1.5,6)*k,rz*out+fz*s.v*.35,R(.35,1.1),R(.5,1.1));}
 }
 s.t+=dt; if(s.t<.09)return; s.t=0;
 for(const [f,r] of [[10,-2.5],[10,2.5],[-11,0]]){const [x,z]=at(f,r);mist.emit(x,wave(x,z,time)+.7,z,rx*r*.5*k+R(-.6,.6),R(.4,1.8)*k,rz*r*.5*k+R(-.6,.6),R(1.6,3.2)*(.5+k),R(.8,1.5));}
 for(const side of [-1,1]){const [x,z]=at(6,side*4.6);addWake(x,z,h,rx*side*3.2*k,rz*side*3.2*k,.5*k);}
 const [x,z]=at(-11,R(-1.5,1.5));addWake(x,z,h,0,0,.38*k);
 for(let i=0;i<4;i++)foam.emit(x+R(-2,2),wave(x,z,time)+.2,z+R(-2,2),R(-1,1),R(.5,2.5)*k,R(-1,1),R(.4,1),R(.6,1.3));
}
function wakeStep(dt){
 if(!on||paused)return;
 if(!gfx.fx){for(const w of wakes)w.m.visible=false;foam.update();mist.update();return;}
 shipWake(me.o,me.h,dt); if(NET.other)shipWake(NET.other,NET.other.rotation.y,dt); for(const f of foes)if(!f.sinking)shipWake(f.o,f.h,dt);
 for(const w of wakes){if(!w.m.visible)continue;w.age+=dt;const t=w.age/w.life;if(t>=1){w.m.visible=false;continue;}
  const q=w.m.position;q.x+=w.vx*dt;q.z+=w.vz*dt;q.y=wave(q.x,q.z,time)+.22;w.m.scale.set(.7+t*1.8,1,1.6+t*2.6);w.m.material.opacity=w.a*(1-t);}
 foam.update();mist.update();
}
// --- Palancas para teléfono: velocidad (izquierda) y timón (derecha) ---
const touch=matchMedia('(pointer:coarse)').matches;
document.head.insertAdjacentHTML('beforeend',`<style>.lever{position:fixed;z-index:30;touch-action:none;user-select:none;-webkit-user-select:none;background:rgba(12,30,38,.6);border:2px solid #c9a35a;border-radius:40px;color:#f6dfab;font:700 11px system-ui;text-align:center}.lever[hidden]{display:none}.lever i{position:absolute;width:56px;height:56px;border-radius:50%;background:#c9a35a;transform:translate(-50%,-50%);pointer-events:none}.lever b{position:absolute;left:0;right:0;top:-18px;text-shadow:0 1px 3px #000}#levSpeed{left:calc(22px + env(safe-area-inset-left));bottom:calc(22px + env(safe-area-inset-bottom));width:68px;height:180px}#levTurn{right:calc(16px + env(safe-area-inset-right));bottom:calc(210px + env(safe-area-inset-bottom));width:180px;height:68px}</style>`);
function lever(id,label,vertical,spring,change){
 const el=document.createElement('div');el.id=id;el.className='lever';el.hidden=true;el.innerHTML='<b>'+label+'</b><i></i>';document.body.appendChild(el);
 const knob=el.querySelector('i');let pointer=null;
 const set=v=>{change(v);if(vertical){knob.style.left='50%';knob.style.top=(148-v*116)+'px';}else{knob.style.top='50%';knob.style.left=(90+v*58)+'px';}};
 const move=e=>{if(e.pointerId!==pointer)return;const r=el.getBoundingClientRect();set(vertical?clamp((r.bottom-32-e.clientY)/116,0,1):clamp((e.clientX-r.left-90)/58,-1,1));};
 el.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();pointer=e.pointerId;el.setPointerCapture(pointer);move(e);});
 el.addEventListener('pointermove',move);
 const up=e=>{if(e.pointerId!==pointer)return;pointer=null;if(spring)set(0);};
 el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up);
 set(0);return {el,set,release(){pointer=null;}};
}
let throttle=0, rudder=0, atHelm=false;
const levSpeed=lever('levSpeed','VELOCIDAD',true,false,v=>throttle=v), levTurn=lever('levTurn','TIMÓN',false,true,v=>rudder=v);
function leverStep(dt){
 const show=touch&&on&&!paused&&man.helm;
 if(show!==atHelm){atHelm=show;levSpeed.release();levTurn.release();levSpeed.set(clamp(gear/18,0,1));levTurn.set(0);levSpeed.el.hidden=levTurn.el.hidden=!show;stick.style.visibility=show?'hidden':'';if(show){touchMove.x=touchMove.y=0;}}
 if(show){gear=throttle*18;me.h-=rudder*.7*dt;wheel.rotation.z+=rudder*2*dt;}
}
// --- Cuevas submarinas junto al punto de partida ---
{ const rock=pbrMat([.14,.17,.17],'stone',{roughness:.98,side:THREE.DoubleSide}), glow=new THREE.MeshStandardMaterial({color:0x35e0d0,emissive:0x35e0d0,emissiveIntensity:2.5});
 const tunnel=new THREE.CylinderGeometry(9,11,26,12,3,true,-Math.PI/2,Math.PI).rotateX(-Math.PI/2), stone=new THREE.DodecahedronGeometry(1,0), shard=new THREE.ConeGeometry(.5,3,5);
 for(const [cx,cz,a] of [[55,40,.3],[-70,25,1.9],[20,-85,-.8],[-45,-70,2.6]]){
  const g=new THREE.Group(); g.position.set(cx,bed(cx,cz),cz); g.rotation.y=a; under.add(g); mesh(tunnel,rock,g);
  for(let i=0;i<22;i++){const t=(i%11)/10*Math.PI,m=mesh(stone,rock,g,Math.cos(t)*R(9,11),Math.sin(t)*R(9,11),(i<11?13:-13)+R(-1,1));m.scale.setScalar(R(1.5,3.2));m.rotation.set(R(0,3),R(0,3),0);}
  for(let i=0;i<9;i++)mesh(shard,glow,g,R(-6,6),1.2,R(-11,11)).scale.setScalar(R(.6,1.6));
 }
}
// --- Menú de gráficos y rendimiento ---
const PRESETS={
 bajo:{res:.6,shadows:false,waves:false,fx:false,clear:false,bottom:false,fxaa:false,clouds:false,shafts:false,caustics:false,lanterns:false},
 medio:{res:.8,shadows:false,waves:true,fx:true,clear:true,bottom:true,fxaa:true,clouds:true,shafts:false,caustics:true,lanterns:true},
 alto:{res:1,shadows:true,waves:true,fx:true,clear:true,bottom:true,fxaa:true,clouds:true,shafts:true,caustics:true,lanterns:true},
 ultra:{res:1.2,shadows:true,waves:true,fx:true,clear:true,bottom:true,fxaa:true,clouds:true,shafts:true,caustics:true,lanterns:true}
};
const gfx={...PRESETS.alto,sens:1};try{Object.assign(gfx,JSON.parse(localStorage.getItem('gfx')||'{}'));}catch{}
gfx.sens=clamp(+gfx.sens||1,.5,2);
const saveGfx=()=>{try{localStorage.setItem('gfx',JSON.stringify(gfx));}catch{}};
function applyGfx(){
 canvas.dataset.scale=gfx.res;world.resize();sea.material.opacity=gfx.clear?.72:1;world.sun.castShadow=gfx.shadows;
 if(world.look){world.look.fxaa=gfx.fxaa?1:0;world.look.shafts=gfx.shafts?.075:0;}
 if(world.uniforms?.uClouds)world.uniforms.uClouds.value=gfx.clouds?1:0;
 const ov=$('underwaterFx');if(ov)ov.hidden=!diving||!(gfx.caustics??true);
 sea.userData.set=0;saveGfx();
}
{
 document.head.insertAdjacentHTML('beforeend',
  '<style>'+
  '#gfxBtn{position:fixed;z-index:60;top:calc(6px + env(safe-area-inset-top));left:50%;transform:translateX(-50%);font-size:18px;padding:5px 12px}'+
  '#gfxBtn,#gfxBox,#gfxBox button,#gfxBox select{background:#0d222c;color:#f6dfab;border:1px solid #c9a35a;border-radius:10px}'+
  '#gfxBox{position:fixed;z-index:61;top:50px;left:50%;transform:translateX(-50%);padding:12px;width:280px;max-height:78vh;overflow:auto;font:13px system-ui;box-shadow:0 12px 32px rgba(0,0,0,.5)}'+
  '#gfxBox[hidden]{display:none}#gfxBox .presets{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin-bottom:8px}'+
  '#gfxBox .fpsRow{display:flex;justify-content:space-between;font-weight:700;color:#8cf5a5;margin:0 0 8px;font-size:12px}'+
  '#gfxBox label{display:flex;justify-content:space-between;align-items:center;margin:7px 0}#gfxBox button{padding:6px;cursor:pointer;font-size:12px}#gfxBox button.wide{width:100%;margin-top:8px;padding:8px}'+
  '</style>');
 document.body.insertAdjacentHTML('beforeend','<button id="gfxBtn" aria-label="Gráficos">⚙</button><div id="gfxBox" hidden></div>');
 const box=$('gfxBox'),names={shadows:'Sombras',waves:'Olas animadas',fx:'Espuma y bruma',clear:'Agua transparente',bottom:'Ver fondo y cuevas',fxaa:'Antialiasing (FXAA)',clouds:'Nubes volumétricas',shafts:'Rayos solares',caustics:'Efectos bajo el agua',lanterns:'Faroles nocturnos'};
 let fpsAvg=60,lastFpsT=performance.now(),framesF=0;
 function fpsTick(){framesF++;const t=performance.now();if(t-lastFpsT>=600){fpsAvg=Math.round(framesF*1000/(t-lastFpsT));framesF=0;lastFpsT=t;const el=$('gfxFps');if(el)el.textContent=fpsAvg+' FPS';}requestAnimationFrame(fpsTick);}
 requestAnimationFrame(fpsTick);
 const draw=()=>{box.innerHTML='<div class="fpsRow"><span>Gráficos y rendimiento</span><span id="gfxFps">'+fpsAvg+' FPS</span></div>'+
  '<div class="presets">'+Object.keys(PRESETS).map(n=>'<button data-p="'+n+'">'+n[0].toUpperCase()+n.slice(1)+'</button>').join('')+'</div>'+
  '<label>Resolución<select data-k="res">'+[.5,.6,.8,1,1.2].map(v=>'<option value="'+v+'" '+(v===gfx.res?'selected':'')+'>'+Math.round(v*100)+' %</option>').join('')+'</select></label>'+
  Object.entries(names).map(([k,n])=>'<label>'+n+'<input type="checkbox" data-k="'+k+'" '+(gfx[k]?'checked':'')+'></label>').join('')+
  '<label>Sensibilidad de cámara <output id="sensOut">'+gfx.sens.toFixed(1)+'×</output></label><input type="range" data-k="sens" aria-label="Sensibilidad de cámara" min="0.5" max="2" step="0.1" value="'+gfx.sens+'" style="width:100%">'+
  '<button class="wide" data-act="tuto">Ver tutorial de controles (?)</button>';};
 box.onclick=e=>{const n=e.target.dataset.p;if(n){Object.assign(gfx,PRESETS[n]);applyGfx();draw();return;}if(e.target.dataset.act==='tuto'){box.hidden=true;window.__openControlsGuide?.();}};
 box.oninput=e=>{if(e.target.dataset.k!=='sens')return;gfx.sens=+e.target.value;$('sensOut').textContent=gfx.sens.toFixed(1)+'×';saveGfx();};
 box.onchange=e=>{const k=e.target.dataset.k;if(k==='sens')return;gfx[k]=k==='res'?+e.target.value:e.target.checked;applyGfx();};
 $('gfxBtn').onclick=()=>{box.hidden=!box.hidden;draw();};
 for(const el of [box,$('gfxBtn')])for(const ev of ['pointerdown','touchstart','keydown'])el.addEventListener(ev,e=>e.stopPropagation());
}
applyGfx();
// --- Juice: sacudida de cámara, combos, popups y barriles flotantes ---
let camShake=0,comboCount=0,comboTimer=0,barrelTimer=18,popTimer=0;
const floatingBarrels=[];
function addShake(amount=.25){camShake=Math.min(.85,camShake+amount);}
document.head.insertAdjacentHTML('beforeend','<style>#lootPop{position:fixed;left:50%;top:34%;transform:translateX(-50%);z-index:55;pointer-events:none;font:900 22px system-ui;color:#ffe28a;text-shadow:0 2px 10px rgba(0,0,0,.85);opacity:0;transition:opacity .18s,transform .55s}#lootPop.show{opacity:1;transform:translate(-50%,-22px)}</style>');
document.body.insertAdjacentHTML('beforeend','<div id="lootPop"></div>');
function showLootPop(text,color='#ffe28a'){const el=$('lootPop');if(!el)return;el.textContent=text;el.style.color=color;el.classList.remove('show');void el.offsetWidth;el.classList.add('show');popTimer=1.15;}
function registerActionCombo(baseLoot,label='¡GOLPE!'){comboTimer=8;comboCount=Math.min(5,comboCount+1);const bonus=comboCount>1?comboCount-1:0;loot+=baseLoot+bonus;hud();showLootPop(comboCount>1?label+' +'+(baseLoot+bonus)+' botín · x'+comboCount:'+'+baseLoot+' botín',comboCount>1?'#ff9e44':'#ffe28a');addShake(.22+comboCount*.05);}
function spawnFloatingBarrel(){
 if(floatingBarrels.length>=4)return;
 const ang=Math.random()*Math.PI*2,dist=26+Math.random()*58,bx=p.x+Math.sin(ang)*dist,bz=p.z+Math.cos(ang)*dist,g=new THREE.Group();
 const barrel=mesh(new THREE.CylinderGeometry(.62,.62,1.15,10),wood,g,0,0,0);barrel.rotation.z=Math.PI/2;
 const ring=mesh(new THREE.TorusGeometry(.92,.06,6,18),gold,g,0,.22,0);ring.rotation.x=Math.PI/2;
 const glowPin=mesh(new THREE.OctahedronGeometry(.26,1),new THREE.MeshBasicMaterial({color:0xffd45e}),g,0,1.15,0);glowPin.name='pin';
 g.position.set(bx,.22,bz);scene.add(g);floatingBarrels.push({g,pin:glowPin,x:bx,z:bz,phase:Math.random()*6.28});
}
let extraStep=()=>{};
// Brújula de tesoros: la flecha gira hacia el objetivo y brilla al acercarte
document.head.insertAdjacentHTML('beforeend',`<style>#treasure{display:flex;align-items:center;gap:10px;white-space:nowrap}#treasure[hidden]{display:none!important}
#treasure i{width:34px;height:34px;flex:none;background:#ffd45a;clip-path:polygon(50% 0,92% 92%,50% 70%,8% 92%);transition:transform .12s linear}
#treasure b{display:block;font-size:13px}#treasure small{display:block;font-size:11px;opacity:.85}
#treasure.near i{background:#6dffa0;animation:tp .7s infinite alternate}@keyframes tp{to{filter:brightness(1.7) drop-shadow(0 0 6px #6dffa0)}}</style>`);
function guide(el,rel,d,name){
 if(!el.firstElementChild||el.firstElementChild.tagName!=='I')el.innerHTML='<i></i><span><b></b><small></small></span>';
 const side=Math.abs(rel)<.25?'Sigue recto':Math.abs(rel)>2.6?'Está detrás de ti':rel>0?'Gira a la izquierda':'Gira a la derecha';
 el.firstElementChild.style.transform='rotate('+(-rel)+'rad)'; el.classList.toggle('near',d<25);
 el.querySelector('b').textContent=name+' · '+Math.round(d)+' m'; el.querySelector('small').textContent=d<25?'¡Está muy cerca!':side;
}
// --- Extras: sonido, día/noche, tormentas, buceo, artillero y menús ---
{
const U=world.uniforms, base=['uSunCol','uZenith','uHorizon','uGlow','uGround'].map(k=>[U[k].value,U[k].value.clone()]), swell0=SWELL.map(w=>w[4]);
const sun0=world.sun.intensity, torch=new THREE.PointLight(0xffb46a,0,58,1.5); scene.add(torch);
const torchWorldPos=new THREE.Vector3();

let sea_t=0,creak=0,gunCool=0,lastLoot=null,sails=+localStorage.getItem('sails')||0,bub=0;
// Diseño del diario (misiones y mejoras)
document.head.insertAdjacentHTML('beforeend',`<style>body.dv #questText{display:none!important}
#shipMenu{background:rgba(3,12,18,.82)!important;backdrop-filter:blur(6px)}
#shipCard{width:min(440px,94vw)!important;max-height:90vh!important;overflow:auto;background:linear-gradient(#17313d,#0b1a22)!important;border:1px solid #d9b26a!important;border-radius:22px!important;padding:16px!important;font-family:system-ui!important;color:#f4ead2!important}
#shipCard .menuHead{display:flex;justify-content:space-between;align-items:center}#shipCard h2{margin:0;font-size:20px;color:#ffd98a}#menuClose{width:40px;height:40px;border-radius:50%!important}
#shipCard .menuTabs{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:14px 0}#shipCard button{font:600 14px system-ui!important;text-transform:none!important;letter-spacing:0!important;color:#f4ead2;background:#ffffff12;border:1px solid #ffffff22;border-radius:14px}
#shipCard .menuTab{padding:10px 2px}#shipCard .menuTab.active{background:#e5b866!important;color:#1a1207!important}
#shipCard .menuBox{background:#00000038!important;border:0!important;border-radius:14px!important;padding:12px 14px!important;margin:8px 0}#shipCard strong{display:block;color:#ffd98a;font-size:12px;margin-bottom:4px}#shipCard small{font-size:14px;line-height:1.45;color:#f4ead2}
#shipCard .menuAction{display:block;width:100%;text-align:left;padding:14px 16px!important;margin:8px 0;background:linear-gradient(90deg,#8b5a24,#6b3f18)!important;border-color:#e5b866!important}#shipCard .menuAction.alt{background:#1e4353!important}
#shipCard .help{font-size:12px;opacity:.65}</style>`);
const names={KeyM:'📜  Aceptar o cobrar encargo',KeyH:'🧑‍✈️  Contratar marinero · 3 💰',KeyG:'🔁  Cambiar trabajo de la tripulación',KeyR:'🔧  Cañones y casco · 5 💰',KeyC:'🎨  Cambiar diseño del barco'};
for(const b of document.querySelectorAll('#shipCard [data-fire]'))if(names[b.dataset.fire])b.textContent=names[b.dataset.fire];
for(const q of document.querySelectorAll('#shipCard .menuBox'))if(!q.querySelector('strong'))q.remove();
// Tiburones
const skin=new THREE.MeshStandardMaterial({color:0x55646e,roughness:.6});
const sharks=[0,1,2,3].map(i=>{const g=new THREE.Group();mesh(new THREE.SphereGeometry(1,10,8),skin,g).scale.set(.6,.6,2.4);mesh(new THREE.ConeGeometry(.45,1.2,4),skin,g,0,.85,0);mesh(new THREE.ConeGeometry(.8,1.4,3),skin,g,0,0,-2.7).rotation.x=-Math.PI/2;g.visible=false;scene.add(g);return {g,a:i*1.6,bite:0};});
// Tesoros en las cuevas del punto de partida
const gold=new THREE.MeshStandardMaterial({color:0xffc83d,metalness:.9,roughness:.25,emissive:0x664400});
const hoards=[[55,40],[-70,25],[20,-85],[-45,-70]].map(([x,z])=>{const m=mesh(new THREE.DodecahedronGeometry(1.3),gold,under,x,bed(x,z)+1.4,z);return m;});
// Interfaz
document.head.insertAdjacentHTML('beforeend',`<style>#gunBtn{position:fixed;z-index:35;right:16px;top:38%;width:72px;height:72px;border-radius:50%;background:#7a1f16;color:#fff;border:3px solid #c9a35a;font-weight:700}#gunBtn[hidden]{display:none}#gfxBtn{position:static;transform:none}#gfxBox{left:auto;right:8px;transform:none;top:56px}.help{display:block;margin:6px 0;line-height:1.35;opacity:.85}</style>`);
document.body.insertAdjacentHTML('beforeend','<button id="gunBtn" hidden>CAÑÓN</button>');
$('menuToggle').before($('gfxBtn'));
const help=(id,t)=>$(id).insertAdjacentHTML('afterend','<small class="help">'+t+'</small>');
help('menuQuestStatus','Acepta, cumple y vuelve a tocar para cobrar.');
help('menuCrewStatus','Máximo 4. Debes estar a bordo.');
help('menuShipStatus','Las velas suben tu velocidad.');
const sb=document.createElement('button');$('menuShipStatus').parentElement.appendChild(sb);
const label=()=>sb.textContent=sails<3?'Mejorar velas ('+sails+'/3) · 8 botín':'Velas al máximo';label();
sb.className='menuAction';sb.onclick=()=>{if(!on||away()||loot<8||sails>=3){setNotice('Necesitas 8 de botín y estar a bordo.',2);return;}loot-=8;sails++;localStorage.setItem('sails',sails);label();hud();sound.note(660);};
$('gunBtn').addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();if(gunCool>0||paused)return;gunCool=1.3;shoot(me.o,{x:p.x+Math.sin(man.yaw)*60,z:p.z+Math.cos(man.yaw)*60},true);});
const prev=shoot;
shoot=function(from,to,mine){prev(from,to,mine);}; // el estampido ya lo pone playVariedSfx('cannon') en shoot()
addEventListener('keydown',e=>{if(e.code==='KeyG'&&!$('gunBtn').hidden)$('gunBtn').dispatchEvent(new PointerEvent('pointerdown'));});
// --- Desgaste visual progresivo del barco (humo, fuego, escora y madera oscura) ---
const shipFireGroup=new THREE.Group(); shipFireGroup.position.set(0,2.2,-.5); me.o.add(shipFireGroup);
const shipFireMat=new THREE.MeshBasicMaterial({color:0xff7b1f,transparent:true,opacity:.85,blending:THREE.AdditiveBlending,depthWrite:false});
for(let i=0;i<3;i++){
  const fl=mesh(new THREE.ConeGeometry(.42,.95,7),shipFireMat,shipFireGroup,(i-1)*1.05,.25,R(-1.6,1.2));
  fl.visible=false;
}
let wearSmokeT=0;
function updateShipWear(dt){
  const pct=clamp(life/100,0,1);
  // Tinte gradual del casco según desgaste.
  if(typeof playerHullMat!=='undefined'&&playerHullMat.color){
    const tone=.52+.48*pct;
    playerHullMat.color.setRGB(playerHullBase.r*tone,playerHullBase.g*tone*.96,playerHullBase.b*tone*.92);
  }
  // Escora (inclinación) sutil cuando está muy dañado.
  const listTilt=pct<.35?(1-pct/.35)*.14:0;
  me.o.rotation.z+=listTilt;
  // Humo constante bajo 60%, denso bajo 30%.
  if(pct<.6){
    wearSmokeT-=dt;
    if(wearSmokeT<=0){
      wearSmokeT=pct<.25?.14:.34;
      const sx=p.x+R(-2.2,2.2), sz=p.z+R(-3.0,3.0);
      puff(sx,2.8,sz,pct<.25?4:2);
    }
  }
  // Llamas visibles en cubierta bajo 25%.
  const showFire=pct<.25;
  for(const fl of shipFireGroup.children){
    fl.visible=showFire;
    if(showFire) fl.scale.set(1,.75+.45*Math.sin(time*14+fl.position.x*4),1);
  }
}
extraStep=dt=>{
 if(dmgFlashAmt>0){dmgFlashAmt=Math.max(0,dmgFlashAmt-dt*2.4);const df=$('dmgFlash');if(df)df.style.opacity=dmgFlashAmt.toFixed(3);}
 if(dmgNumT>0){dmgNumT-=dt;if(dmgNumT<=0)$('dmgNum')?.classList.remove('show');}
 // Reloj compartido: un día dura 8 min y hay tormenta 1 min de cada 5
 const ear=away()?sw:p; sound.ear.x=ear.x;sound.ear.z=ear.z;sound.ear.yaw=man.yaw;
 const now=Date.now()/1000, cycle=now/480*Math.PI*2;
 const sunAngle=on?cycle:.16, sunY=Math.sin(sunAngle), sunX=Math.cos(sunAngle)*.82, sunZ=-.58;
 const sunDirNow=U.uSun.value.set(sunX,sunY,sunZ).normalize();
 U.uMoon.value.copy(sunDirNow).negate();
 const day=clamp((sunY+.12)/.55,0,1), s=now%300, storm=on?(clamp(Math.min(s-240):0,300-s)/12,0,1);
 U.uDay.value=day; U.uStorm.value=storm;
 // Iluminación hemisférica dinámica para el agua, cubierta y cielo.
 if(diving){hemiFill.color.setRGB(.12,.58,.72);hemiFill.groundColor.setRGB(.02,.10,.16);hemiFill.intensity=.65;}
 else if(sunY>0){hemiFill.color.setRGB(.55+.35*day,.68+.26*day,.95);hemiFill.groundColor.setRGB(.12,.22,.28);hemiFill.intensity=(.28+.30*day)*(1-storm*.35);}
 else{hemiFill.color.setRGB(.20,.34,.62);hemiFill.groundColor.setRGB(.03,.06,.11);hemiFill.intensity=.34*(1-storm*.35);}
 const nightLantern=clamp(1-day+.35*storm,0,1);
 if((gfx.lanterns??true)&&!diving&&nightLantern>.12){const lanternWorld=new THREE.Vector3(0,2.9,-3.1);me.o.updateMatrixWorld(true);me.o.localToWorld(lanternWorld);shipLanternLight.position.copy(lanternWorld);shipLanternLight.intensity=(36+34*nightLantern)*(.90+.06*Math.sin(now*9.7)+.04*Math.sin(now*17.3));}
 else shipLanternLight.intensity=0;
 // Cuando el sol se oculta, la luz direccional sigue a la luna con tono azulado suave.
 if(sunY>0){
   world.sun.position.copy(ear).addScaledVector(sunDirNow,220);
   world.sun.color.setRGB(1,.92-.25*(1-day),.8-.35*(1-day));
   world.sun.intensity=sun0*(.22+.78*day)*(1-storm*.58);
 } else {
   world.sun.position.copy(ear).addScaledVector(U.uMoon.value,220);
   world.sun.color.setRGB(.48,.62,.95);
   world.sun.intensity=sun0*.24*(1-storm*.62);
 }
 const light=(.12+.88*day)*(1-storm*.52);
 const lit=hands.includes('torch')&&!diving;
 if(lit&&typeof torchFlameAnchor!=='undefined'){
   torchFlameAnchor.getWorldPosition(torchWorldPos);
   torch.position.copy(torchWorldPos);
   const flicker=.88+.07*Math.sin(now*14.3)+.045*Math.sin(now*27.1)+.025*Math.sin(now*41.7);
   torch.color.setHex(0xffb46a);
   torch.intensity=(torchRaise>0?145:92)*flicker;
   torch.distance=torchRaise>0?72:48;
 } else {
   torch.intensity=0;
 }
 document.body.classList.toggle('dv',diving);
 base.forEach(([v,o])=>v.copy(o).multiplyScalar(light)); scene.environmentIntensity=light;
 SWELL.forEach((w,i)=>w[4]=swell0[i]*(1+storm*1.4));

 // Actualizar popups, combos, cámara y barriles con recompensa.
 if(popTimer>0){popTimer-=dt;if(popTimer<=0)$('lootPop')?.classList.remove('show');}
 if(comboTimer>0){comboTimer-=dt;if(comboTimer<=0)comboCount=0;}
 if(camShake>0)camShake=Math.max(0,camShake-dt*1.9);
 if(on&&!paused){
  barrelTimer-=dt;if(barrelTimer<=0){barrelTimer=22+Math.random()*14;spawnFloatingBarrel();}
  const actor=away()?sw:p;
  for(let i=floatingBarrels.length-1;i>=0;i--){
   const b=floatingBarrels[i];b.phase+=dt*2.4;b.g.position.y=.18+Math.sin(b.phase)*.22;b.g.rotation.y+=dt*.65;
   const pin=b.pin;if(pin)pin.position.y=1.15+Math.sin(b.phase*1.7)*.2;
   const dist=Math.hypot(actor.x-b.x,actor.z-b.z);
   if(dist<8.5){scene.remove(b.g);floatingBarrels.splice(i,1);if(Math.random()<.45&&life<100){life=Math.min(100,life+12);showLootPop('¡Barril de provisiones! +12 casco','#8cf5a5');}else registerActionCombo(2,'¡BARRIL!');sound.note(880,{level:.22,last:.35});}
   else if(dist>220){scene.remove(b.g);floatingBarrels.splice(i,1);}
  }
 }
 if(!on||paused)return;
 gunCool-=dt; const net=NET.link, coop=net?.mode==='coop';
 $('gunBtn').hidden=!(coop&&!net.host&&!away());
 if(!away()){p.x+=Math.sin(me.h)*me.v*.14*sails*dt;p.z+=Math.cos(me.h)*me.v*.14*sails*dt;
  // Solo suena oleaje suave si realmente navegas rápido o en tormenta (sin golpes repetitivos).
  sea_t-=dt;
  if(sea_t<0&&(me.v>3||storm>.35)){
    sea_t=2.8+Math.random()*2.6;
    playVariedSfx('waterLap',clamp(me.v/24+storm*.4,.12,.65));
  }
  creak-=dt;
  if(creak<0&&(me.v>5||storm>.4)){
    creak=6+Math.random()*8;
    playVariedSfx('creak',.18+storm*.25);
  }
  if(storm>.65&&Math.random()<dt*.06)playVariedSfx('thunder',.75);}
 if(diving){
  bub-=dt;if(bub<0){bub=.35;mist.emit(sw.x+R(-.5,.5),sw.y,sw.z+R(-.5,.5),0,R(1,2.5),0,.25,1);}
  for(const h of hoards){h.rotation.y+=dt;const d=h.position.distanceTo(sw);if(d<11)o2=Math.min(40,o2+dt*6);if(h.visible&&d<4){h.visible=false;loot+=8;hud();sound.note(990);setNotice('¡Tesoro de cueva! +8 botín',3);}}}

 // Iluminación real de las dos cuevas/tesoros sin descubrir más cercanos.
 if(diving){
  let best=null,bestD=1e9,best2=null,bestD2=1e9;
  for(const c of seaCaves){if(c.found)continue;const d=c.position.distanceTo(sw);if(d<bestD){best2=best;bestD2=bestD;best=c;bestD=d;}else if(d<bestD2){best2=c;bestD2=d;}}
  if(best&&bestD<55){caveLightA.position.copy(best.position).add(_v1.set(0,.8,-1.8));caveLightA.intensity=52*(.85+.15*Math.sin(now*3.1));}else caveLightA.intensity=0;
  if(best2&&bestD2<55){caveLightB.position.copy(best2.position).add(_v1.set(0,.8,-1.8));caveLightB.intensity=36*(.85+.15*Math.cos(now*2.7));}else caveLightB.intensity=0;
  for(const c of seaCaves){if(c.found)continue;const core=c.core;if(core){core.rotation.y+=dt*1.4;core.position.y=-.85+Math.sin(now*2.4+c.seed)*.22;}}
 }else{caveLightA.intensity=0;caveLightB.intensity=0;}
 plankton.visible=diving;
 if(diving){plankton.position.set(sw.x,sw.y,sw.z);plankton.rotation.y+=dt*.035;uwFxEl.hidden=!(gfx.caustics??true);const op=clamp(1-(-sw.y)/42,.35,1);if(Math.abs(op-uwOpacity)>.02){uwOpacity=op;uwFxEl.style.opacity=op;}}
 else uwFxEl.hidden=true;
 for(const k of sharks){k.g.visible=diving&&sw.y<-5;if(!k.g.visible)continue;k.bite-=dt;k.a+=dt*.5;const q=k.g.position;
  if(q.distanceTo(sw)>60)q.set(sw.x+Math.sin(k.a)*35,sw.y,sw.z+Math.cos(k.a)*35);
  const near=q.distanceTo(sw)<16&&k.bite<0, tx=near?sw.x:sw.x+Math.sin(k.a)*14, tz=near?sw.z:sw.z+Math.cos(k.a)*14;
  const d=new THREE.Vector3(tx-q.x,sw.y-q.y,tz-q.z),l=d.length();if(l>.1){q.addScaledVector(d,Math.min(1,(near?7:5)*dt/l));k.g.rotation.y=Math.atan2(d.x,d.z);}
  if(near&&q.distanceTo(sw)<2){k.bite=5;life=Math.max(5,life-8);hud();triggerDamageFeedback(8,'player');setNotice('¡Un tiburón te mordió!',2);}}
 // Botín compartido en Coop
 if(coop){if(!net.host){if(lastLoot!==null&&loot!==lastLoot&&net.ws.readyState===1)net.ws.send(JSON.stringify({t:'loot',d:loot-lastLoot}));if(NET.peer?.loot!==undefined)loot=NET.peer.loot;lastLoot=loot;}}else lastLoot=null;
 updateShipWear(dt);
};
}
// --- Manos (derecha e izquierda), antorcha e islas con más detalle ---
// --- Manos (derecha e izquierda), antorcha detallada con llama GLSL y chispas ---
const torchFlames=[],torchRig=new THREE.Group(), torchFlameAnchor=new THREE.Object3D();
let torchRaise=0, isleWait=0, torchFlameMat=null, torchSparks=[]; const decor=new Map();
{
  const tWood=pbrMat([.22,.10,.035],'wood',{roughness:.88});
  const tIron=pbrMat([.16,.16,.18],'metal',{metalness:.88,roughness:.36});
  const tCloth=pbrMat([.28,.16,.07],'cloth',{roughness:1});
  const emberMat=new THREE.MeshStandardMaterial({color:0x4a1604,emissive:0xff4c0d,emissiveIntensity:2.2,roughness:.9});

  // Mango torneado y reforzado con aros metálicos.
  mesh(new THREE.CylinderGeometry(.032,.042,.66,12),tWood,torchRig,0,-.02,0);
  mesh(new THREE.SphereGeometry(.044,10,8),tIron,torchRig,0,-.35,0);
  for(const y of [-.20,.14,.25]){
    const band=mesh(new THREE.TorusGeometry(.040,.008,7,14),tIron,torchRig,0,y,0);
    band.rotation.x=Math.PI/2;
  }

  // Cabeza de tela alquitranada + brasas + jaula de hierro.
  mesh(new THREE.CylinderGeometry(.078,.055,.16,12),tCloth,torchRig,0,.31,0);
  mesh(new THREE.SphereGeometry(.068,10,8),emberMat,torchRig,0,.38,0).scale.set(1,.72,1);
  for(let i=0;i<4;i++){
    const a=i*Math.PI/2+.35;
    const cage=new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a)*.048,.23,Math.sin(a)*.048),
      new THREE.Vector3(Math.cos(a)*.095,.34,Math.sin(a)*.095),
      new THREE.Vector3(Math.cos(a)*.078,.42,Math.sin(a)*.078)
    ]);
    mesh(new THREE.TubeGeometry(cage,10,.008,6,false),tIron,torchRig);
  }
  const crown=mesh(new THREE.TorusGeometry(.082,.009,7,18),tIron,torchRig,0,.40,0);
  crown.rotation.x=Math.PI/2;

  // Ancla exacta donde nace la luz dinámica.
  torchFlameAnchor.position.set(0,.46,0);
  torchRig.add(torchFlameAnchor);

  // Llama volumétrica con shader animado.
  torchFlameMat=new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, side:THREE.DoubleSide,
    uniforms:{ uTime:{value:0} },
    vertexShader:`uniform float uTime; varying vec2 vUv; varying float vH;
      void main(){
        vUv=uv; vH=clamp((position.y+.18)/.42,0.,1.);
        vec3 p=position;
        float sway=sin(uTime*11.+p.y*16.)*.038*vH*vH+cos(uTime*17.+p.z*12.)*.018*vH;
        p.x+=sway; p.z+=cos(uTime*9.5+p.y*14.)*.022*vH*vH;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`uniform float uTime; varying vec2 vUv; varying float vH;
      void main(){
        float pulse=.88+.12*sin(uTime*18.+vH*10.);
        vec3 core=vec3(1.,.96,.62), mid=vec3(1.,.46,.08), tip=vec3(.82,.12,.02);
        vec3 col=mix(core,mid,smoothstep(.08,.52,vH));
        col=mix(col,tip,smoothstep(.52,.98,vH));
        float alpha=(1.0-smoothstep(.12,1.,vH))*pulse*.92;
        gl_FragColor=vec4(col*2.1,alpha);
      }`
  });
  for(const [sx,sy,ry] of [[1,1,0],[.72,1.18,1.1]]){
    const fg=new THREE.ConeGeometry(.095*sx,.36*sy,14,8,true);
    const fl=new THREE.Mesh(fg,torchFlameMat);
    fl.position.set(0,.50,0); fl.rotation.y=ry; fl.name='flame'; torchFlames.push(fl);
    torchRig.add(fl);
  }
  // Halo suave alrededor de la llama.
  const glow=new THREE.Mesh(new THREE.SphereGeometry(.16,12,10),new THREE.MeshBasicMaterial({color:0xff7b24,transparent:true,opacity:.22,blending:THREE.AdditiveBlending,depthWrite:false}));
  glow.position.set(0,.46,0); torchRig.add(glow);

  // Chispas ascendentes ligeras.
  for(let i=0;i<6;i++){
    const sp=mesh(new THREE.SphereGeometry(.009,5,4),new THREE.MeshBasicMaterial({color:0xffd46a,transparent:true,opacity:.85,blending:THREE.AdditiveBlending,depthWrite:false}),torchRig,0,.48,0);
    sp.userData={phase:i/6,speed:.55+Math.random()*.45,rad:.04+Math.random()*.045};
    torchSparks.push(sp);
  }

  // Mano detallada sujetando el mango de la antorcha.
  const torchHand=createDetailedHand({side:-1,pose:'torch',skin:skinMat,sleeve:sleeveMat,cuff:cuffMat});
  torchHand.position.set(0,.02,.04); torchHand.scale.setScalar(1.05); torchRig.add(torchHand);

  torchRig.traverse(o=>{if(o.isMesh){o.castShadow=false;o.receiveShadow=false;}});
  scene.add(torchRig); torchRig.visible=false;
}
const slot=$('hotbar').children[1]; slot.outerHTML='<button class="slot" id="torchSlot" aria-label="Antorcha, tecla 2"><span class="key">2</span><span class="glyph" style="font-size:22px">🔥</span><span class="itemName">Antorcha</span></button>';
function toggleTorch(){ if(!on)return; const i=hands.indexOf('torch'); if(i>=0)hands[i]=null; else { const free=hands.indexOf(null); if(free>=0)hands[free]='torch'; } syncHands(); sound.note(520,{level:.1,last:.3}); }
$('torchSlot').onclick=toggleTorch; addEventListener('keydown',e=>{if(e.code==='Digit2'||e.code==='KeyT')toggleTorch();});
document.head.insertAdjacentHTML('beforeend',`<style>#attackButton{display:none!important}#gunBtn{top:24%}.handBtn{position:fixed;z-index:34;top:46%;width:82px;height:82px;border-radius:50%;border:3px solid #c9a35a;background:rgba(13,34,44,.85);color:#fff;font:700 12px system-ui;touch-action:none}.handBtn b{display:block;font-size:26px}.handBtn[hidden]{display:none}#hand0{right:12px}#hand1{left:12px}#torchSlot.selected{outline:2px solid #ffb347}</style>`);
document.body.insertAdjacentHTML('beforeend','<button class="handBtn" id="hand0" hidden></button><button class="handBtn" id="hand1" hidden></button>');
const useHand=i=>{ if(!on||paused)return; if(hands[i]==='sword')attackSword(); else if(hands[i]==='torch'){torchRaise=2.5;sound.thud(.3,500);} };
for(const i of [0,1])$('hand'+i).addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();useHand(i);});
function syncHands(){
 const i=hands.indexOf('sword'); if(swordEquipped&&i<0){const f=hands.indexOf(null);if(f>=0)hands[f]='sword';} if(!swordEquipped&&i>=0)hands[i]=null;
 $('torchSlot').classList.toggle('selected',hands.includes('torch'));
 for(const n of [0,1]){const b=$('hand'+n),it=hands[n];b.hidden=!on||!it;const key=it+n;if(it&&b.dataset.k!==key){b.dataset.k=key;b.innerHTML='<b>'+(it==='sword'?'⚔':'🔥')+'</b>'+(it==='sword'?'Atacar':'Levantar')+'<br>'+(n?'izq.':'der.');}}
}
function handsView(cam){
 const i=hands.indexOf('torch'); torchRig.visible=on&&i>=0&&!diving; if(!torchRig.visible)return;
 const t=performance.now()*.001;
 const up=torchRaise>0?.22:0;
 torchRig.position.set((i?-1:1)*.52,-.46+up+Math.sin(man.bob)*.032,-1.16).applyQuaternion(cam.quaternion).add(cam.position);
 torchRig.quaternion.copy(cam.quaternion).multiply(_q1.setFromEuler(_e1.set(-.18,(i?-1:1)*.08,(i?1:-1)*.10,'XYZ')));
 if(torchFlameMat) torchFlameMat.uniforms.uTime.value=t;
 for(const f of torchFlames) f.scale.set(1,.9+.16*Math.sin(t*15.+f.rotation.y),1);
 for(const sp of torchSparks){
   const u=(t*sp.userData.speed+sp.userData.phase)%1;
   sp.position.set(Math.sin(t*4+sp.userData.phase*12)*sp.userData.rad,.46+u*.42,Math.cos(t*3.6+sp.userData.phase*9)*sp.userData.rad);
   sp.material.opacity=(1-u)*.85;
   sp.scale.setScalar(1-u*.65);
 }
 torchRig.updateMatrixWorld(true);
}
// Islas: césped, arbustos, flores, cocos y espuma en la orilla
const green=c=>new THREE.MeshStandardMaterial({color:c,roughness:.95,flatShading:true});
const grassMat=green(0x4f8f34), bushMat=green(0x2f7030), flowerMat=green(0xff6f91), cocoMat=green(0x5a3418), pebbleMat=green(0x8d8a80);
const capGeo=new THREE.SphereGeometry(1,28,12,0,Math.PI*2,0,Math.PI*.5), tuft=new THREE.ConeGeometry(.22,1,4), ball1=new THREE.IcosahedronGeometry(1,0), shore=new THREE.RingGeometry(.98,1.13,48).rotateX(-Math.PI/2);
const foamMat=new THREE.MeshBasicMaterial({color:0xeaffff,transparent:true,opacity:.55,depthWrite:false});
{const a=capGeo.attributes.position;for(let i=0;i<a.count;i++){const x=a.getX(i),z=a.getZ(i),n=1+Math.sin(x*11+z*5)*.09+Math.sin(z*17)*.05;a.setXYZ(i,x*n,a.getY(i),z*n);}capGeo.computeVertexNormals();}
function decorate({x,z,r}){
 const g=new THREE.Group(); g.position.set(x,0,z); let k=Math.abs(x*13+z*7)+1; const rnd=(a,b)=>{k=(k*16807)%2147483647;return a+(k%10000)/10000*(b-a);};
 mesh(capGeo,grassMat,g,0,-.5,0).scale.set(r*.76,r*.235,r*.76);
 const ground=q=>Math.max(-.4+r*.22*Math.sqrt(Math.max(0,1-(q/r)**2)), -.5+r*.235*Math.sqrt(Math.max(0,1-(q/(r*.76))**2)));
 const scatter=(geo,mat,n,lo,hi,sy,s0,s1)=>{const m=new THREE.InstancedMesh(geo,mat,n),d=new THREE.Object3D();for(let i=0;i<n;i++){const a=rnd(0,6.28),q=r*rnd(lo,hi),s=rnd(s0,s1);d.position.set(Math.cos(a)*q,ground(q)+s*sy*.4,Math.sin(a)*q);d.rotation.y=rnd(0,6);d.scale.set(s,s*sy,s);d.updateMatrix();m.setMatrixAt(i,d.matrix);}g.add(m);};
 scatter(tuft,grassMat,110,0,.72,1.2,.5,1.1); scatter(ball1,bushMat,22,.1,.65,.75,.6,1.5); scatter(ball1,flowerMat,30,.05,.68,1,.14,.25); scatter(ball1,cocoMat,10,.2,.6,1,.22,.34); scatter(ball1,pebbleMat,34,.8,.98,.6,.2,.8);
 const ring=mesh(shore,foamMat,g,0,.3,0); ring.scale.set(r,1,r); g.userData={ring,r}; scene.add(g); return g;
}
function isleStep(dt){
 torchRaise-=dt; syncHands();
 isleWait-=dt; if(isleWait<0){isleWait=.6; const o=away()?sw:p, near=new Set(isles.filter(i=>Math.hypot(i.x-o.x,i.z-o.z)<260+i.r));
  for(const i of near)if(!decor.has(i)){decor.set(i,decorate(i));break;}
  for(const [i,g] of decor)if(!near.has(i)){scene.remove(g);g.children.forEach(c=>c.isInstancedMesh&&c.dispose());decor.delete(i);} }
 for(const g of decor.values()){const s=g.userData.r*(1+Math.sin(time*1.6+g.position.x)*.025);g.userData.ring.scale.set(s,1,s);}
}
rnd01=Math.random;
hud(); world.run({step:dt=>{leverStep(dt);netStep(dt);wakeStep(dt);extraStep(dt);isleStep(dt);},frame});

// --- Mini tutorial visual de cuatro pasos y ayuda de controles ---
var tutoShot;
{
 const tc=matchMedia('(pointer:coarse)').matches;
 const steps=[
  {pc:'<kbd>WASD</kbd> + <kbd>E</kbd>',mb:'🕹️ + ☸️',txt:tc?'Camina al timón y tócalo':'Camina al timón y pulsa E',ok:()=>man.helm},
  {pc:'<kbd>Espacio</kbd>',mb:'💣',txt:tc?'Dispara cañones':'Dispara los cañones',ok:()=>tutoShot},
  {pc:'<kbd>2</kbd> / <kbd>T</kbd>',mb:'🔥',txt:tc?'Saca la antorcha':'Equipa la antorcha',ok:()=>hands.includes('torch')},
  {pc:'<kbd>E</kbd> + <kbd>J</kbd>',mb:'☸️ + ↗️',txt:tc?'Deja el timón y salta a abordar':'Suelta el timón y salta al barco rival',ok:()=>!!boardedEnemy}
 ];
 let i=0,done=false;try{done=!!localStorage.getItem('mdc_tutorial_v2');}catch{}
 document.head.insertAdjacentHTML('beforeend',
  '<style>'+
  '#tutoCard{position:fixed;left:50%;top:calc(114px + env(safe-area-inset-top));transform:translateX(-50%);z-index:28;display:flex;align-items:center;gap:10px;max-width:90vw;background:rgba(10,27,36,.92);border:1.5px solid #c9a35a;border-radius:14px;padding:7px 12px;color:#ffe9c0;font:700 12.5px system-ui;box-shadow:0 8px 22px rgba(0,0,0,.45)}'+
  '#tutoCard[hidden]{display:none!important}#tutoCard kbd{display:inline-block;padding:2px 6px;border-radius:6px;background:#1b3b4a;border:1px solid #d9b56a;color:#fff;font:800 11px system-ui}'+
  '#tutoCard .sym{font-size:18px;letter-spacing:1px}#tutoCard button{background:#183340;color:#f6dfab;border:1px solid #c9a35a;border-radius:8px;padding:4px 8px;font:700 11px system-ui}'+
  '#helpIconBtn{position:fixed;z-index:59;right:10px;bottom:calc(10px + env(safe-area-inset-bottom));width:34px;height:34px;border-radius:50%;background:rgba(13,34,44,.88);color:#f6dfab;border:1.5px solid #c9a35a;font:800 16px system-ui}'+
  '#ctrlOverlay{position:fixed;inset:0;z-index:80;background:rgba(4,14,20,.78);display:flex;align-items:center;justify-content:center;padding:16px}#ctrlOverlay[hidden]{display:none!important}'+
  '#ctrlModal{background:#0d222c;border:2px solid #c9a35a;border-radius:16px;padding:16px 18px;width:min(380px,92vw);color:#f6dfab;font:13.5px system-ui}#ctrlModal h3{margin:0 0 10px;font-size:16px;text-align:center}'+
  '#ctrlGrid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px}#ctrlGrid .cell{background:#132f3d;border:1px solid rgba(201,163,90,.45);border-radius:10px;padding:8px;display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center;font-size:12px}'+
  '#ctrlGrid kbd{padding:3px 7px;border-radius:6px;background:#1f4859;border:1px solid #d9b56a;color:#fff;font:800 12px system-ui}#ctrlGrid .sym{font-size:22px}'+
  '#ctrlClose{width:100%;padding:9px;border-radius:10px;background:#c9a35a;color:#0d222c;border:0;font:800 13px system-ui}'+
  '</style>');
 const box=document.createElement('div');box.id='tutoCard';box.hidden=true;
 const badge=document.createElement('span'),label=document.createElement('span'),skip=document.createElement('button');skip.textContent='Saltar';box.append(badge,label,skip);document.body.append(box);
 const helpBtn=document.createElement('button');helpBtn.id='helpIconBtn';helpBtn.textContent='?';helpBtn.setAttribute('aria-label','Controles');document.body.append(helpBtn);
 const ov=document.createElement('div');ov.id='ctrlOverlay';ov.hidden=true;
 const pcRows=[['WASD','Moverse'],['Ratón','Mirar'],['E','Timón / Usar'],['Espacio','Cañones'],['J','Saltar / Abordar'],['1','Espada'],['2 / T','Antorcha'],['F','Atacar'],['M','Misiones'],['R','Reparar / Mejorar'],['H','Contratar'],['C','Diseño barco / Bajar'],['Shift','Correr']];
 const mbRows=[['🕹️','Moverse'],['👆','Mirar'],['☸️','Timón'],['💣','Cañones'],['↗️','Saltar / Abordar'],['⚔️','Espada'],['🔥','Antorcha'],['🤿','Bucear (↓ baja)'],['🏃','Joystick a fondo: correr']];
 const cells=(tc?mbRows:pcRows).map(([k,n])=>'<div class="cell">'+(tc?'<span class="sym">'+k+'</span>':'<kbd>'+k+'</kbd>')+'<span>'+n+'</span></div>').join('');
 ov.innerHTML='<div id="ctrlModal"><h3>'+(tc?'Controles táctiles':'Controles de PC')+'</h3><div id="ctrlGrid">'+cells+'</div><button id="ctrlClose">¡Entendido!</button></div>';document.body.append(ov);
 const openGuide=()=>{ov.hidden=false;};window.__openControlsGuide=openGuide;helpBtn.onclick=openGuide;
 $('ctrlClose').onclick=()=>{ov.hidden=true;};ov.onclick=e=>{if(e.target===ov)ov.hidden=true;};
 for(const el of [box,helpBtn,ov])for(const ev of ['pointerdown','touchstart','keydown'])el.addEventListener(ev,e=>e.stopPropagation());
 const finish=()=>{done=true;box.hidden=true;try{localStorage.setItem('mdc_tutorial_v2','1');}catch{}};skip.onclick=finish;
 setInterval(()=>{if(done)return;box.hidden=!on||paused||!ov.hidden;if(box.hidden){tutoShot=false;return;}if(i<1)tutoShot=false;if(steps[i].ok()){i++;if(i>=steps.length){finish();setNotice('¡Ya dominas tu barco, capitán!',3);return;}}badge.innerHTML=tc?'<span class="sym">'+steps[i].mb+'</span>':steps[i].pc;label.textContent=(i+1)+'/'+steps.length+' · '+steps[i].txt;},250);
 if(tc){
  const clean=t=>t.replace(/\s*\((M|H|G|R|C|E|J|F|P|T)\)/g,'').replace(/^[MQ]\s*·\s*/,'').replace(/ con H\b/,'');
  const fix=el=>{if(!el)return;const run=()=>{const t=el.textContent,c=clean(t);if(c!==t)el.textContent=c;};run();new MutationObserver(run).observe(el,{childList:true,characterData:true,subtree:true});};
  ['questText','hint','menuQuestStatus'].forEach(id=>fix($(id)));document.querySelectorAll('.menuAction').forEach(fix);
  $('text').innerHTML='Recupera tesoros, aborda barcos y explora cuevas.<br><br>🕹️ Joystick para moverte · 👆 Arrastra para mirar.';
 }
}

 // --- Acceso directo al modo Battle Royale desde el menú de inicio ---
 {
  const panel=$('panel');
  if(panel&&!$('btnBattleRoyale')){
   document.head.insertAdjacentHTML('beforeend','<style>#btnBattleRoyale{display:inline-flex;align-items:center;justify-content:center;gap:8px;margin-top:10px;padding:10px 18px;border-radius:12px;border:2px solid #e07a3d;background:linear-gradient(135deg,#6f1d14,#a8321c);color:#ffe9c0;font:800 14px system-ui;cursor:pointer;text-decoration:none;box-shadow:0 6px 16px rgba(0,0,0,.38);transition:transform .14s,filter .14s}#btnBattleRoyale:hover{transform:translateY(-1px);filter:brightness(1.12)}</style>');
   const brBtn=document.createElement('a');brBtn.id='btnBattleRoyale';brBtn.href='./royale.html';brBtn.textContent='⚔️ Modo Battle Royale';brBtn.setAttribute('aria-label','Ir al modo Battle Royale');
   const anchor=$('btnJoinRoom')||$('go');if(anchor&&anchor.parentElement)anchor.parentElement.appendChild(brBtn);else panel.appendChild(brBtn);
   brBtn.addEventListener('pointerdown',e=>e.stopPropagation());brBtn.addEventListener('touchstart',e=>e.stopPropagation());
  }
 }

// --- Fase 3: una sola barra de aire y botón ? fuera de los controles ---
document.head.insertAdjacentHTML('beforeend',`<style>
body.dv #oxygen{bottom:calc(96px + env(safe-area-inset-bottom))!important;top:auto!important}
body.dv #hint{bottom:calc(168px + env(safe-area-inset-bottom))!important;top:auto!important}
#helpIconBtn{right:auto!important;bottom:auto!important;left:calc(12px + env(safe-area-inset-left))!important;top:calc(54px + env(safe-area-inset-top))!important;z-index:62!important;padding:0!important}
@media(max-width:600px){#helpIconBtn{top:calc(12px + env(safe-area-inset-top))!important}}
@media(max-width:600px) and (orientation:portrait){body.dv #oxygen{bottom:calc(208px + env(safe-area-inset-bottom))!important}body.dv #hint{bottom:calc(270px + env(safe-area-inset-bottom))!important}}
</style>`);
