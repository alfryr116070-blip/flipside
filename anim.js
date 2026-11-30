// 翻面 Flipside · 角色动作（从动作预览页搬过来，按角色实例化）
// 每个角色两套骨架：一套「计算用」放在自己的动作空间里（站正、准星朝 +Z、脚在 y=0），所有混合、IK、扶正都在这里算；
// 算完把每根骨头的本地姿态抄到「显示用」那套（挂在游戏角色身上）。这样上城倒挂的角色也不用改任何数学。
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),lerp=(a,b,t)=>a+(b-a)*t;
const damp=(a,b,r,dt)=>a+(b-a)*(1-Math.exp(-r*dt));
const wrap=a=>{a=(a+Math.PI)%(2*Math.PI);if(a<0)a+=2*Math.PI;return a-Math.PI;};
const dampAng=(a,b,r,dt)=>a+wrap(b-a)*(1-Math.exp(-r*dt));
const sstep=x=>{x=clamp(x,0,1);return x*x*(3-2*x);};
const dirOf=(yaw,pitch)=>V(Math.cos(pitch)*Math.sin(yaw),Math.sin(pitch),Math.cos(pitch)*Math.cos(yaw));
const rightOf=yaw=>V(-Math.cos(yaw),0,Math.sin(yaw));

// 各动作片段原始速度（m/s）
const NAT={sprint:7.14,run:4.76,walk:1.904,crouch:2.02};
const LATD={l:1,r:1,b:1,bl:1,br:1};
const DIRS=['f','fl','l','bl','b','br','r','fr'];
const LOCO=/^(walk|run|sprint|crouch)_(f|b|l|r|fl|fr|bl|br)$|^p_run_|^p_runrelax$|^s_rundown$/;
const LOWER=new Set(['Hips','LeftUpLeg','LeftLeg','LeftFoot','LeftToeBase','LeftToe_End','RightUpLeg','RightLeg','RightFoot','RightToeBase','RightToe_End']);
const boneOf=t=>t.name.slice(0,t.name.lastIndexOf('.')).replace(/^mixamorig:?/,'');
function dirPairs(ang){let d=((ang*180/Math.PI)%360+360)%360;const i=Math.floor(d/45)%8,t=(d-i*45)/45;return [[DIRS[i],1-t],[DIRS[(i+1)%8],t]];}

// 每把枪的持枪方式（和预览页 STANCE 一样）
const P4={f:'p_run_f',fl:'p_run_f',fr:'p_run_f',l:'p_run_l',r:'p_run_r',b:'p_run_b',bl:'p_run_b',br:'p_run_b'};
const SUP={under:(z,y,zmin)=>({p:[.006,y,z],x:[0,0,1],y:[-1,.55,0],zmin})};
const ST_RIFLE={sup:SUP.under(.33,-.098,.19),idle:'idle',aim:'idle_aim',move:d=>'sprint_'+d,aimMove:d=>'run_'+d,cIdle:'crouch_idle',cAim:'crouch_aim',cMove:d=>'crouch_'+d,
 lh:1,kick:.05,push:.07,sight:[0,.10,-.03],relief:.10,weld:.10,hand:[0,0,0],jumpUp:null,muzzle:[0,-.0032,.613]};
export const STANCE={
 rifle:ST_RIFLE,
 smg:{...ST_RIFLE,sup:{p:[.034,-.112,.152],x:[0,1,.25],y:[-.75,0,.65]},lh:.8,kick:.032,push:.045,sight:[0,.065,0],relief:.09,weld:.08,hand:[-.03,.04,-.08],muzzle:[0,-.0259,.46]},
 sniper:{...ST_RIFLE,sup:SUP.under(.30,-.105,.20),idle:'s_low',move:()=>'s_rundown',lh:1.12,kick:.15,push:.11,sight:[0,.084,-.042],relief:.07,weld:.2,hand:[0,.01,-.03],bolt:true,muzzle:[0,-.0027,.925]},
 pistol:{sup:{p:[.046,-.088,-.052],x:[0,.95,.3],y:[-.55,-.3,.8]},relaxTilt:.2,idle:'p_ready',aim:'p_aim',move:()=>'p_runrelax',aimMove:d=>P4[d],cIdle:'p_ready',cAim:'p_aim',cMove:null,
  lh:1,kick:.11,push:.05,sight:[0,.005,-.09],relief:.42,weld:0,hand:[0,0,0],procReload:true,jumpUp:true,muzzle:[0,-.0297,.18]}};
const GRIP=V(-.02,-.075,-.06),SUPPORT=V(.01,-.045,.16);
const BOLT_K=V(-.085,-.035,-.11);
const BOLT_PATH=[[0,null],[.22,[0,0,0]],[.32,[.02,.045,0]],[.5,[.02,.045,-.09]],[.66,[.02,.045,0]],[.76,[0,0,0]],[1,null]];
const STEP_T=.2,STEP_H=.055,STEP_D=.1;

// 解析一次角色资源（GLB + 动作信息），之后每个角色实例都从这里克隆
export function prepChar(gltf,info){
 const clips={};for(const c of gltf.animations){
  clips[c.name]={c,lo:new THREE.AnimationClip(c.name+'_lo',c.duration,c.tracks.filter(t=>LOWER.has(boneOf(t)))),
   up:new THREE.AnimationClip(c.name+'_up',c.duration,c.tracks.filter(t=>!LOWER.has(boneOf(t))))};}
 return {scene:gltf.scene,clips,info};}

// 命中框：[部位, 起点骨, 终点骨, 半径]
const HBDEF=[['head','Head','HeadTop_End',.115],['body','Neck','Head',.07],['body','Spine1','Neck',.15],['body','Hips','Spine1',.155],
 ['arm','LeftArm','LeftForeArm',.062],['arm','LeftForeArm','LeftHand',.05],['arm','LeftHand','LeftHandMiddle1',.05],
 ['arm','RightArm','RightForeArm',.062],['arm','RightForeArm','RightHand',.05],['arm','RightHand','RightHandMiddle1',.05],
 ['leg','LeftUpLeg','LeftLeg',.095],['leg','LeftLeg','LeftFoot',.07],['leg','LeftFoot','LeftToeBase',.06],
 ['leg','RightUpLeg','RightLeg',.095],['leg','RightLeg','RightFoot',.07],['leg','RightFoot','RightToeBase',.06]];
// 散架的零件：按每个顶点权重最大的骨头分组
const PARTS=[['Head','Neck','HeadTop_End'],['Spine2','LeftShoulder','RightShoulder'],['Spine1'],['Hips','Spine'],
 ['LeftArm'],['LeftForeArm'],['LeftHand'],['RightArm'],['RightForeArm'],['RightHand'],
 ['LeftUpLeg'],['LeftLeg'],['LeftFoot','LeftToeBase','LeftToe_End'],['RightUpLeg'],['RightLeg'],['RightFoot','RightToeBase','RightToe_End']];

export function makeAnimator(P,gunModels,opt={}){
 const {clips,info}=P;
 // ---- 计算用骨架（不渲染）----
 const model=SkeletonUtils.clone(P.scene),root=new THREE.Group();root.add(model);
 let skin=null;model.traverse(o=>{if(o.isSkinnedMesh)skin=o;});
 const B={};model.traverse(o=>{if(o.isBone)B[o.name.replace(/^mixamorig:?/,'')]=o;});
 const mixer=new THREE.AnimationMixer(model);
 const A={};
 for(const k in clips){const c=clips[k];const a={name:k,dur:c.c.duration,clip:c.c,lo:mixer.clipAction(c.lo),up:mixer.clipAction(c.up),wl:0,wu:0};
  {const ht=c.c.tracks.find(t=>t.name.endsWith('Hips.quaternion'));a.hq=ht?ht.createInterpolant(new Float32Array(4)):null;}
  for(const x of [a.lo,a.up]){x.play();x.setEffectiveTimeScale(0);x.setEffectiveWeight(0);}
  A[k]=a;}
 function hipsMinT(name){const tr=A[name].clip.tracks.find(t=>t.name.endsWith('Hips.position'));let mi=0;for(let i=1;i<tr.times.length;i++)if(tr.values[i*3+1]<tr.values[mi*3+1])mi=i;return tr.times[mi];}
 const JT0=hipsMinT('jump_up')+.03,JD0=Math.max(0,hipsMinT('jump_down')-.16);
 function setPose(name,t){for(const k in A){const a=A[k];a.lo.setEffectiveWeight(k===name?1:0);a.up.setEffectiveWeight(k===name?1:0);a.lo.time=a.up.time=t;}mixer.update(0);root.updateMatrixWorld(true);}
 setPose('idle',0);
 {skin.computeBoundingBox();const bb=skin.boundingBox.clone().applyMatrix4(skin.matrixWorld);model.position.y-=bb.min.y;root.updateMatrixWorld(true);}
 const wp=n=>B[n].getWorldPosition(V());
 function hframe(side){const h=wp(side+'Hand'),m=wp(side+'HandMiddle1'),i=wp(side+'HandIndex1'),p=wp(side+'HandPinky1');
  const y=m.clone().sub(h).normalize(),t=i.clone().sub(p),x=t.clone().addScaledVector(y,-t.dot(y)).normalize(),z=V().crossVectors(x,y);
  return {M:new THREE.Matrix4().makeBasis(x,y,z),palm:h.clone().lerp(m,.55)};}
 function frame3(z,upHint){const Z=z.clone().normalize(),X=V().crossVectors(upHint,Z).normalize(),Y=V().crossVectors(Z,X);return new THREE.Matrix4().makeBasis(X,Y,Z);}
 const GREF=info.gun_ref,CI=info.clips;
 // 枪挂在右手上的基准（步枪类、手枪各一套）
 setPose('idle_aim',0);
 const gBase=(()=>{const HR0=hframe('Right');const Ml=frame3(SUPPORT.clone().sub(GRIP),V(0,1,0)),Mw=frame3(V(...GREF.lh).applyMatrix4(HR0.M),V(...GREF.up).applyMatrix4(HR0.M));
  const gq=new THREE.Quaternion().setFromRotationMatrix(Mw.clone().multiply(Ml.clone().transpose()));
  const m=new THREE.Matrix4().compose(HR0.palm.clone().sub(GRIP.clone().applyQuaternion(gq)),gq,V(1,1,1));
  const o={p:V(),q:new THREE.Quaternion(),s:V()};B.RightHand.matrixWorld.clone().invert().multiply(m).decompose(o.p,o.q,o.s);return o;})();
 setPose('p_aim',0);
 const gBaseP=(()=>{const HP=hframe('Right');const q=new THREE.Quaternion().setFromRotationMatrix(frame3(V(0,0,1),V(0,1,0)));
  const m=new THREE.Matrix4().compose(HP.palm.clone().sub(GRIP.clone().applyQuaternion(q)),q,V(1,1,1));
  const o={p:V(),q:new THREE.Quaternion(),s:V()};B.RightHand.matrixWorld.clone().invert().multiply(m).decompose(o.p,o.q,o.s);return o;})();
 setPose('idle',0);
 const ANK0=(wp('LeftFoot').y+wp('RightFoot').y)/2;
 const EYE_L=(()=>{const h=wp('Head');return B.Head.worldToLocal(h.add(V(0,.075,.09)).add(V(-.032,0,0)));})();
 // 头顶：有 HeadTop_End 就用，没有就顺着「脖子→头」往上延 0.2 米
 const headTop=()=>B.HeadTop_End?wp('HeadTop_End'):wp('Head').add(wp('Head').sub(wp('Neck')).normalize().multiplyScalar(.2));
 const HEIGHT=headTop().y;
 const gun=new THREE.Group();B.RightHand.add(gun);
 let ST=ST_RIFLE,GB=gBase,gKick=V(0,0,1).applyQuaternion(gBase.q).multiply(gBase.s),MUZZLE=V(0,0,.6);
 gun.position.copy(gBase.p);gun.quaternion.copy(gBase.q);gun.scale.copy(gBase.s);

 // ---- 显示用骨架（挂到游戏角色身上）----
 const vmodel=SkeletonUtils.clone(P.scene),container=new THREE.Group();container.add(vmodel);vmodel.position.copy(model.position);
 let vskin=null;vmodel.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;o.frustumCulled=false;if(o.isSkinnedMesh)vskin=o;}});
 const VB={};vmodel.traverse(o=>{if(o.isBone)VB[o.name.replace(/^mixamorig:?/,'')]=o;});
 const pairs=Object.keys(B).filter(k=>VB[k]).map(k=>[B[k],VB[k]]);
 const vgun=new THREE.Group();VB.RightHand.add(vgun);
 const gunMesh={};for(const k in gunModels){const g=gunModels[k].clone(true);g.visible=false;vgun.add(g);gunMesh[k]=g;g.traverse(o=>{if(o.isMesh)o.castShadow=true;});}
 const flashMats=[];vmodel.traverse(o=>{if(o.isMesh){o.material=o.material.clone();flashMats.push(o.material);}});
 // 散架：每个顶点归到一个零件
 const partOf=(()=>{const g=vskin.geometry,si=g.attributes.skinIndex,sw=g.attributes.skinWeight,bones=vskin.skeleton.bones.map(b=>b.name.replace(/^mixamorig:?/,''));
  const map={};PARTS.forEach((ns,i)=>ns.forEach(n=>map[n]=i));const out=new Uint8Array(si.count);
  const parentPart=n=>{let b=VB[n];while(b){const k=b.name.replace(/^mixamorig:?/,'');if(map[k]!=null)return map[k];b=b.parent;}return 3;};
  for(let i=0;i<si.count;i++){let bi=0,bw=-1;for(let j=0;j<4;j++){const w=sw.getComponent(i,j);if(w>bw){bw=w;bi=si.getComponent(i,j);}}const n=bones[bi];out[i]=map[n]!=null?map[n]:parentPart(n);}
  return out;})();

 // ---- 状态 ----
 const S={vel:V(),speed:0,onGround:true,bodyYaw:0,aimYaw:0,aimPitch:0,ads:0,combat:0,aimW:0,sinceShot:9,reloadT:-1,RELOAD:2,
  jump:null,jt:0,loopT:0,landT:-1,phase:0,idleT:0,recV:0,walk:false,boltT:9,rw:0,finish:false,m0:0,mMax:0,lastAng:0,prevGround:true,drawT:0};
 const aimDir=V(0,0,1),aimPoint=V(0,1.4,40);
 const TL={},TU={};
 function T(name,wl,wu=wl){if(wl>1e-4)TL[name]=(TL[name]||0)+wl;if(wu>1e-4)TU[name]=(TU[name]||0)+wu;}
 const FT={Left:{st:'free',P:V(),P0:V(),t:0,w:0},Right:{st:'free',P:V(),P0:V(),t:0,w:0}};
 const _q=new THREE.Quaternion(),_I=new THREE.Quaternion(),_hu=new THREE.Quaternion(),_hq=new THREE.Quaternion(),_h0=new THREE.Quaternion(),_qa=new THREE.Quaternion(),_qb=new THREE.Quaternion();
 let LQ_OFF=null;

 function setGun(k){ST=STANCE[k]||ST_RIFLE;GB=k==='pistol'?gBaseP:gBase;gKick=V(0,0,1).applyQuaternion(GB.q).multiply(GB.s);MUZZLE.set(...ST.muzzle);
  for(const g in gunMesh)gunMesh[g].visible=g===k;S.boltT=9;}

 function animate(dt){
  for(const k in TL)delete TL[k];for(const k in TU)delete TU[k];
  const c=sstep(S.combat),ads=sstep(S.ads);
  const cy=Math.cos(S.bodyYaw),sy=Math.sin(S.bodyYaw);
  const lf=S.vel.x*sy+S.vel.z*cy,ll=S.vel.x*cy-S.vel.z*sy;
  const ang=S.speed>.25?Math.atan2(ll,lf):(S.lastAng||0);if(S.speed>.25)S.lastAng=ang;const dp=dirPairs(ang);
  let m=sstep(S.speed/1.6);
  {const ph2=(S.phase*2)%1,off=Math.min(ph2,1-ph2)>.03;
   if(S.onGround&&!S.crouch&&off&&(S.finish||(m<.97&&S.m0>m+1e-4&&S.mMax>.25)))S.finish=true;
   if(S.finish)m=Math.max(m,.9);if(m>.5)S.mMax=1;else if(!S.finish&&m<.02)S.mMax=0;S.m0=sstep(S.speed/1.6);}
  let wj=0;if(!S.onGround)wj=1;else if(S.landT>=0)wj=(1-sstep(S.landT/.42))*(1-.6*m);
  const wg=1-wj;
  if(wg>0&&S.crouch){ // 蹲：腿用蹲姿，上半身按枪种
   T('crouch_idle',wg*(1-m)*(1-c),0);T('crouch_aim',wg*(1-m)*c,0);
   T(ST.cIdle,0,wg*(ST.cMove?(1-m):1)*(1-c));T(ST.cAim,0,wg*(ST.cMove?(1-m):1)*c);
   for(const [d,w] of dp){T('crouch_'+d,wg*m*w,0);if(ST.cMove)T(ST.cMove(d),0,wg*m*w);}
   S.rate=S.speed/NAT.crouch;}
  else if(wg>0){
   T('idle',wg*(1-m)*(1-c),0);T('idle_aim',wg*(1-m)*c,0);
   T(ST.idle,0,wg*(1-m)*(1-c));T(ST.aim,0,wg*(1-m)*c);
   let natD=0,natW=0;
   for(const [d,w] of dp){
    const k=wg*m*w,lat=LATD[d],cw=k*Math.max(c,ads);
    let ws=0,wr=0,ww=0;if((lat&&cw>0)||S.walk||S.finish)ww=1;else{const v=S.speed;if(v>=NAT.run){ws=clamp((v-NAT.run)/(NAT.sprint-NAT.run),0,1);wr=1-ws;}else{wr=clamp((v-NAT.walk)/(NAT.run-NAT.walk),0,1);ww=1-wr;}}
    T('sprint_'+d,k*ws,0);T('run_'+d,k*wr,0);T('walk_'+d,k*ww,0);
    natD+=k*(ws*NAT.sprint*A['sprint_'+d].dur+wr*NAT.run*A['run_'+d].dur+ww*NAT.walk*A['walk_'+d].dur);natW+=k;
    T(ST.move(d),0,k*(1-c)*(1-ads));T(ST.aimMove(d),0,k*(c*(1-ads)+ads));}
   S.rate=natW>1e-4?S.speed/(natD/natW):0;
   if(S.finish)S.rate=Math.max(S.rate,2.2);}
  if(wj>0){const jn=S.jump==='up'?'jump_up':S.jump==='loop'?'jump_loop':'jump_down';
   if(ST.jumpUp){T(jn,wj,0);T(c>.5?ST.aim:ST.idle,0,wj);}else T(jn,wj);}
  // 换弹 / 切枪：只换上半身
  let rw=0;if(S.reloadT>=0)rw=Math.min(sstep(S.reloadT/.15),sstep((S.RELOAD-S.reloadT)/.25));
  const dw=S.drawT>0?sstep(S.drawT/.25)*.8:0;rw=Math.max(rw,dw);
  if(rw>0){for(const k in TU)TU[k]*=(1-rw);if(ST.procReload||S.reloadT<0)TU[ST.idle]=(TU[ST.idle]||0)+rw;else TU.reload=rw;}
  S.rw=rw;
  if(S.jump==='up'){S.jt+=dt;if(S.jt>=A.jump_up.dur){S.jump=S.onGround?null:'loop';S.loopT=0;}}
  else if(S.jump==='loop')S.loopT+=dt;
  else if(S.jump==='down')S.jt=Math.min(S.jt+dt,A.jump_down.dur);
  {const p0=S.phase,p1=p0+dt*(S.rate||0);if(S.finish&&Math.floor(p1*2)!==Math.floor(p0*2)){S.phase=(Math.floor(p1*2)/2)%1;S.finish=false;}else S.phase=p1%1;}S.idleT+=dt;
  let sl=0,su=0;
  for(const k in A){const a=A[k],tl=TL[k]||0,tu=TU[k]||0;const rr=(k.startsWith('jump')&&(tl>a.wl))?30:14;
   if(S.snap){a.wl=tl;a.wu=tu;}else{a.wl=damp(a.wl,tl,rr,dt);a.wu=damp(a.wu,tu,rr,dt);}if(a.wl<1e-3&&tl===0)a.wl=0;if(a.wu<1e-3&&tu===0)a.wu=0;sl+=a.wl;su+=a.wu;}
  for(const k in A){const a=A[k];a.lo.setEffectiveWeight(sl>0?a.wl/sl:0);a.up.setEffectiveWeight(su>0?a.wu/su:0);
   let t;if(LOCO.test(k))t=S.phase*a.dur;
   else if(k==='jump_up')t=S.jump==='up'?Math.min(S.jt,a.dur):a.dur;
   else if(k==='jump_loop')t=S.loopT%a.dur;
   else if(k==='jump_down')t=S.jump==='down'?S.jt:JD0;
   else if(k==='reload')t=S.reloadT>=0?S.reloadT/S.RELOAD*a.dur:0;
   else t=S.idleT%a.dur;
   a.lo.time=a.up.time=t;}
  mixer.update(0);
  meshSpaceUpper();
  footPlant(dt);
  gun.position.copy(GB.p).addScaledVector(gKick,-ST.push*Math.min(1,S.recV));gun.quaternion.copy(GB.q);
  if(ST.relaxTilt){const w=(1-sstep(S.combat))*(1-S.rw);if(w>.01){root.updateMatrixWorld(true);
   const hw=B.RightHand.getWorldQuaternion(new THREE.Quaternion()),q=new THREE.Quaternion().setFromAxisAngle(rightOf(S.aimYaw),-ST.relaxTilt*w);
   const pw=B.RightHand.parent.getWorldQuaternion(new THREE.Quaternion());B.RightHand.quaternion.copy(pw.invert().multiply(q).multiply(hw));root.updateMatrixWorld(true);}}
  const cw=sstep(S.combat)*(1-S.rw);
  if(cw>.01&&(ST.hand[0]||ST.hand[1]||ST.hand[2])){const f=aimDir.clone();f.y=0;f.normalize();const r=rightOf(S.aimYaw);
   moveRightHand(r.multiplyScalar(ST.hand[0]*cw).add(V(0,ST.hand[1]*cw,0)).addScaledVector(f,ST.hand[2]*cw));}
  S.aimW=S.snap?sstep(S.combat)*(1-.85*S.rw):damp(S.aimW,sstep(S.combat)*(1-.85*S.rw),12,dt);
  for(let it=0;it<2;it++){uprightFix(S.aimW);aimFix(S.aimW);}
  gunLevel(S.aimW);
  headLevel();
  adsAlign();
  let G=gunHold();
  if(G&&G.short>.004){moveRightHand(V(0,0,1).applyQuaternion(gun.getWorldQuaternion(new THREE.Quaternion())).multiplyScalar(-Math.min(.12,G.short*1.15)));G=gunHold();}
  const lt=leftTarget()||(G&&G.palm.clone());
  const rw2=S.rw;let ow=G?1-rw2:0;
  if(G&&lt){if(ST.procReload){lt.copy(G.palm);ow=1-rw2*.7;}else lt.lerp(G.palm,1-rw2);}
  boltCycle(lt);
  pistolReload(lt);
  leftIK(lt,G&&G.q,ow);}
 function footPlant(dt){
  const E=(S.onGround&&!S.crouch&&!S.jump&&S.landT<0)?Math.max(1-sstep((S.speed-1.0)/1.4),S.finish?1:0):0;
  root.updateMatrixWorld(true);
  const an={},aq={};for(const s of ['Left','Right']){an[s]=wp(s+'Foot');aq[s]=B[s+'Foot'].getWorldQuaternion(new THREE.Quaternion());}
  const still=S.speed<.15&&!S.finish;
  for(const s of ['Left','Right']){const F=FT[s],os=s==='Left'?'Right':'Left',o=FT[os],a=an[s],h=a.y;
   if(E<.3)F.st='free';
   else if(F.st==='free'){if(h<ANK0+.025){F.st='lock';F.P.copy(a);}}
   else if(F.st==='lock'){const d=Math.hypot(a.x-F.P.x,a.z-F.P.z);
    if(!still&&h>ANK0+.06)F.st='free';else if(d>.5)F.st='free';
    else if(still&&d>STEP_D&&o.st!=='step'){const od=Math.hypot(an[os].x-o.P.x,an[os].z-o.P.z);if(o.st!=='lock'||od<=d){F.st='step';F.P0.copy(F.P);F.t=0;}}}
   else if(F.st==='step'){F.t+=dt;if(F.t>=STEP_T){F.st='lock';F.P.copy(a);}}
   F.w=damp(F.w,F.st==='free'?0:1,F.st==='free'?12:24,dt);
   if(F.w<.01)continue;
   let tg;
   if(F.st==='step'){const u=sstep(F.t/STEP_T);tg=F.P0.clone().lerp(a,u);tg.y=Math.max(tg.y,lerp(F.P0.y,a.y,u)+Math.sin(Math.PI*Math.min(1,F.t/STEP_T))*STEP_H);}
   else tg=V(F.P.x,F.st==='lock'?Math.max(F.P.y,a.y):a.y,F.P.z);
   tg=a.clone().lerp(tg,F.w*E+(F.st==='step'?F.w*(1-E):0));
   for(let it=0;it<2;it++){twoBoneIK(B[s+'UpLeg'],B[s+'Leg'],B[s+'Foot'],tg);root.updateMatrixWorld(true);}
   B[s+'Foot'].quaternion.copy(B[s+'Leg'].getWorldQuaternion(new THREE.Quaternion()).invert().multiply(aq[s]));root.updateMatrixWorld(true);}}
 function meshSpaceUpper(){
  let sw=0,first=true;_hu.set(0,0,0,0);
  for(const k in A){const a=A[k],w=a.up.getEffectiveWeight();if(w<=1e-4||!a.hq)continue;
   const r=a.hq.evaluate(a.up.time);_hq.set(r[0],r[1],r[2],r[3]);
   if(first){_h0.copy(_hq);first=false;}else if(_hq.dot(_h0)<0)_hq.set(-_hq.x,-_hq.y,-_hq.z,-_hq.w);
   _hu.x+=w*_hq.x;_hu.y+=w*_hq.y;_hu.z+=w*_hq.z;_hu.w+=w*_hq.w;sw+=w;}
  if(sw<1e-4)return;_hu.normalize();
  B.Spine.quaternion.premultiply(B.Hips.quaternion.clone().invert().multiply(_hu));}
 function headLevel(){
  root.updateMatrixWorld(true);
  const f=aimDir.clone();f.y=0;if(f.lengthSq()<1e-6)return;f.normalize();
  const r=V().crossVectors(f,V(0,1,0)).normalize();
  const hw=B.Head.getWorldQuaternion(new THREE.Quaternion()),u=V(0,1,0).applyQuaternion(hw);
  const k=lerp(.5,.9,sstep(S.combat));
  const u2=u.clone().addScaledVector(r,-u.dot(r)*k).normalize();
  const wa=sstep(S.ads)*(1-S.rw);if(wa>0&&ST.weld){u2.applyAxisAngle(f,ST.weld*wa);u2.applyAxisAngle(r,-.12*wa);}
  const q=new THREE.Quaternion().setFromUnitVectors(u,u2),pw=B.Head.parent.getWorldQuaternion(new THREE.Quaternion());
  B.Head.quaternion.copy(pw.clone().invert().multiply(q).multiply(hw));root.updateMatrixWorld(true);}
 function uprightFix(w){
  if(w<.01)return;root.updateMatrixWorld(true);
  const f=aimDir.clone();f.y=0;if(f.lengthSq()<1e-6)return;f.normalize();const r=rightOf(S.aimYaw);
  const v=wp('Neck').sub(wp('Hips'));const lean=Math.atan2(v.dot(r),v.y);
  const qs=new THREE.Quaternion().setFromAxisAngle(f,-(lean-.03)*w*.95/3);
  for(const b of [B.Spine,B.Spine1,B.Spine2]){const Pq=b.parent.getWorldQuaternion(new THREE.Quaternion());b.quaternion.premultiply(Pq.clone().invert().multiply(qs).multiply(Pq));}
  root.updateMatrixWorld(true);}
 function gunLevel(w){
  if(w<.01)return;root.updateMatrixWorld(true);
  const gq=gun.getWorldQuaternion(new THREE.Quaternion()),f=V(0,0,1).applyQuaternion(gq),u=V(0,1,0).applyQuaternion(gq);
  const r=V().crossVectors(f,V(0,1,0));if(r.lengthSq()<1e-6)return;r.normalize();
  const ut=V().crossVectors(r,f).normalize(),ang=Math.atan2(V().crossVectors(u,ut).dot(f),u.dot(ut));
  const qr=new THREE.Quaternion().setFromAxisAngle(V(0,0,1),ang*w),g=GRIP.clone().multiply(gun.scale);
  const before=g.clone().applyQuaternion(gun.quaternion);gun.quaternion.multiply(qr);
  gun.position.add(before.sub(g.clone().applyQuaternion(gun.quaternion)));root.updateMatrixWorld(true);}
 function aimFix(w){
  if(w<.01)return;const chain=[B.Spine,B.Spine1,B.Spine2];
  for(let it=0;it<(w>.95?2:1);it++){
   root.updateMatrixWorld(true);
   const bd=V(0,0,1).applyQuaternion(gun.getWorldQuaternion(_q)).normalize();
   const mz=gun.localToWorld(MUZZLE.clone());
   const td=aimPoint.clone().sub(mz);if(td.length()<1.2)td.copy(aimDir);td.normalize();
   if(S.recV>0){const ax=V().crossVectors(td,V(0,1,0)).normalize();td.applyAxisAngle(ax,ST.kick*Math.min(1,S.recV));}
   const yb=Math.atan2(bd.x,bd.z),yt=Math.atan2(td.x,td.z);let dy=yt-yb;dy=Math.atan2(Math.sin(dy),Math.cos(dy));
   const qy=new THREE.Quaternion().setFromAxisAngle(V(0,1,0),dy);const bd2=bd.clone().applyQuaternion(qy);
   const th=V(td.x,0,td.z);if(th.lengthSq()<1e-6)th.set(0,0,1);th.normalize();
   const dpp=Math.asin(clamp(td.y,-1,1))-Math.asin(clamp(bd2.y,-1,1));
   const q=new THREE.Quaternion().setFromAxisAngle(V().crossVectors(th,V(0,1,0)).normalize(),dpp).multiply(qy);
   const ang=2*Math.acos(clamp(q.w,-1,1)),k=(ang>1.25?1.25/ang:1)*(it?1:w);
   const qs=_I.clone().slerp(q,k/3);
   const Pq=chain.map(b=>b.parent.getWorldQuaternion(new THREE.Quaternion()));
   chain.forEach((b,i)=>{b.quaternion.premultiply(Pq[i].clone().invert().multiply(qs).multiply(Pq[i]));});}
  root.updateMatrixWorld(true);}
 function twoBoneIK(Aj,Bj,Cj,t){
  const a=Aj.getWorldPosition(V()),b=Bj.getWorldPosition(V()),c=Cj.getWorldPosition(V());
  const lab=b.distanceTo(a),lcb=b.distanceTo(c),lat=clamp(t.distanceTo(a),1e-4,lab+lcb-1e-4);
  const ca=c.clone().sub(a),ba=b.clone().sub(a),ta=t.clone().sub(a);
  const ac_ab_0=Math.acos(clamp(ca.clone().normalize().dot(ba.clone().normalize()),-1,1));
  const ba_bc_0=Math.acos(clamp(a.clone().sub(b).normalize().dot(c.clone().sub(b).normalize()),-1,1));
  const ac_at_0=Math.acos(clamp(ca.clone().normalize().dot(ta.clone().normalize()),-1,1));
  const ac_ab_1=Math.acos(clamp((lcb*lcb-lab*lab-lat*lat)/(-2*lab*lat),-1,1));
  const ba_bc_1=Math.acos(clamp((lat*lat-lab*lab-lcb*lcb)/(-2*lab*lcb),-1,1));
  const ax0=V().crossVectors(ca,ba);if(ax0.lengthSq()<1e-12)return;ax0.normalize();
  const ax1=V().crossVectors(ca,ta);if(ax1.lengthSq()<1e-12)ax1.copy(ax0);ax1.normalize();
  const ag=Aj.getWorldQuaternion(_qa).clone().invert(),bg=Bj.getWorldQuaternion(_qb).clone().invert();
  const r0=new THREE.Quaternion().setFromAxisAngle(ax0.clone().applyQuaternion(ag),ac_ab_1-ac_ab_0);
  const r1=new THREE.Quaternion().setFromAxisAngle(ax0.clone().applyQuaternion(bg),ba_bc_1-ba_bc_0);
  const r2=new THREE.Quaternion().setFromAxisAngle(ax1.clone().applyQuaternion(ag),ac_at_0);
  Aj.quaternion.multiply(r0.multiply(r2));Bj.quaternion.multiply(r1);}
 function leftTarget(){
  const off=V();let sw=0;
  for(const k in A){const a=A[k],w=a.up.getEffectiveWeight();if(w<=0)continue;const L=CI[k]&&CI[k].lh;if(!L)continue;
   const n=L.length/3,f=clamp(a.up.time*30,0,n-1),i=Math.floor(f),j=Math.min(n-1,i+1),u=f-i;
   off.x+=w*lerp(L[i*3],L[j*3],u);off.y+=w*lerp(L[i*3+1],L[j*3+1],u);off.z+=w*lerp(L[i*3+2],L[j*3+2],u);sw+=w;}
  if(sw<1e-3)return null;off.multiplyScalar(1/sw);
  off.multiplyScalar(lerp(ST.lh,1,ST.procReload?0:S.rw));
  root.updateMatrixWorld(true);const HR=hframe('Right');return HR.palm.clone().add(off.applyMatrix4(HR.M));}
 function gunHold(){
  const sp=ST.sup;if(!sp)return null;root.updateMatrixWorld(true);
  const gq=gun.getWorldQuaternion(new THREE.Quaternion());
  const x=V(...sp.x).normalize().applyQuaternion(gq),y=V(...sp.y).applyQuaternion(gq);y.addScaledVector(x,-y.dot(x)).normalize();
  const z=V().crossVectors(x,y),q=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,z));
  if(!LQ_OFF){const H=hframe('Left');LQ_OFF=new THREE.Quaternion().setFromRotationMatrix(H.M).invert().multiply(B.LeftHand.getWorldQuaternion(new THREE.Quaternion()));}
  q.multiply(LQ_OFF);
  const sh=wp('LeftArm'),L=(wp('LeftForeArm').distanceTo(sh)+wp('LeftHand').distanceTo(wp('LeftForeArm')))*.99;
  const offW=wp('LeftHandMiddle1').sub(wp('LeftHand')).multiplyScalar(.55).applyQuaternion(B.LeftHand.getWorldQuaternion(new THREE.Quaternion()).invert()).applyQuaternion(q);
  const pl=V(...sp.p),zmin=sp.zmin??pl.z;let w=gun.localToWorld(pl.clone());const d=()=>w.clone().sub(offW).distanceTo(sh);
  for(let i=0;i<14&&d()>L&&pl.z>zmin;i++){pl.z=Math.max(zmin,pl.z-.015);w=gun.localToWorld(pl.clone());}
  return {palm:w,q,short:Math.max(0,d()-L)};}
 function leftIK(tgt,qd,ow=0){
  if(!tgt)return;
  let hw=B.LeftHand.getWorldQuaternion(new THREE.Quaternion());if(qd&&ow>0)hw=hw.clone().slerp(qd,ow);
  const wr=wp('LeftHand'),pl=wr.clone().lerp(wp('LeftHandMiddle1'),.55);
  const off=pl.sub(wr).applyQuaternion(B.LeftHand.getWorldQuaternion(new THREE.Quaternion()).invert()).applyQuaternion(hw);
  const wt=tgt.clone().sub(off);for(let it=0;it<3;it++){twoBoneIK(B.LeftArm,B.LeftForeArm,B.LeftHand,wt);root.updateMatrixWorld(true);if(wp('LeftHand').distanceTo(wt)<.003)break;}
  B.LeftHand.quaternion.copy(B.LeftForeArm.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(hw));root.updateMatrixWorld(true);}
 function moveRightHand(delta){
  root.updateMatrixWorld(true);const hw=B.RightHand.getWorldQuaternion(new THREE.Quaternion());
  const rt=wp('RightHand').add(delta);for(let it=0;it<3;it++){twoBoneIK(B.RightArm,B.RightForeArm,B.RightHand,rt);root.updateMatrixWorld(true);if(wp('RightHand').distanceTo(rt)<.003)break;}
  B.RightHand.quaternion.copy(B.RightForeArm.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(hw));root.updateMatrixWorld(true);}
 function adsAlign(){
  const w=sstep(S.ads)*(1-S.rw);if(w<.01)return;root.updateMatrixWorld(true);
  const eye=B.Head.localToWorld(EYE_L.clone()),sight=gun.localToWorld(V(...ST.sight));
  const d=eye.addScaledVector(aimDir,ST.relief).sub(sight);if(d.length()>.3)d.setLength(.3);moveRightHand(d.multiplyScalar(w*.9));}
 function boltCycle(lt){
  if(!ST.bolt)return;const u=(S.boltT-.12)/(.9-.12);if(u<=0||u>=1)return;
  root.updateMatrixWorld(true);const Gw=gun.matrixWorld.clone();
  const at=i=>BOLT_PATH[i][1]?BOLT_K.clone().add(V(...BOLT_PATH[i][1])):GRIP.clone();
  let i=0;while(i<BOLT_PATH.length-2&&u>BOLT_PATH[i+1][0])i++;
  const k=sstep((u-BOLT_PATH[i][0])/(BOLT_PATH[i+1][0]-BOLT_PATH[i][0]));
  const pl=at(i).lerp(at(i+1),k).applyMatrix4(Gw);
  const wr=wp('RightHand'),palm=wr.clone().lerp(wp('RightHandMiddle1'),.55),hw=B.RightHand.getWorldQuaternion(new THREE.Quaternion());
  const bt=pl.sub(palm.sub(wr));for(let it=0;it<3;it++){twoBoneIK(B.RightArm,B.RightForeArm,B.RightHand,bt);root.updateMatrixWorld(true);if(wp('RightHand').distanceTo(bt)<.003)break;}
  B.RightHand.quaternion.copy(B.RightForeArm.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(hw));root.updateMatrixWorld(true);
  B.RightHand.matrixWorld.clone().invert().multiply(Gw).decompose(gun.position,gun.quaternion,V());root.updateMatrixWorld(true);}
 function pistolReload(lt){
  if(!ST.procReload||S.reloadT<0||!lt)return;
  const u=S.reloadT/S.RELOAD;root.updateMatrixWorld(true);
  const G=gun.matrixWorld,f=aimDir.clone();f.y=0;f.normalize();const r=rightOf(S.aimYaw);
  const belt=wp('Hips').addScaledVector(r,-.17).addScaledVector(f,.04).add(V(0,-.02,0));
  const K=[[0,lt.clone()],[.2,belt],[.3,belt],[.5,V(-.02,-.21,-.05).applyMatrix4(G)],[.6,V(-.02,-.15,-.05).applyMatrix4(G)],[.7,V(0,.03,-.02).applyMatrix4(G)],[.8,V(0,.03,-.09).applyMatrix4(G)],[1,lt.clone()]];
  let i=0;while(i<K.length-2&&u>K[i+1][0])i++;
  const k=sstep((u-K[i][0])/(K[i+1][0]-K[i][0]));lt.copy(K[i][1].clone().lerp(K[i+1][1],k));}

 // ---- 每帧：游戏给输入（都在动作空间：准星朝 +Z，向上 +Y） ----
 // I={vel,onGround,vy,ads,combat,walk,fired,reloadT,reloadDur,boltT,drawT,aimPitch,aimPoint,turn}
 function tick(dt,I){
  S.vel.copy(I.vel);S.speed=Math.hypot(I.vel.x,I.vel.z);
  if(I.turn)S.bodyYaw=wrap(S.bodyYaw-I.turn);
  // 跳：离地往上 → 起跳；掉下去 → 空中；落地 → 缓冲
  if(!I.onGround&&S.prevGround){S.jump=I.vy>2?'up':'loop';S.jt=JT0;S.loopT=0;S.landT=-1;}
  else if(I.onGround&&!S.prevGround){S.jump='down';S.jt=JD0;S.landT=0;}
  S.prevGround=I.onGround;S.onGround=I.onGround;
  if(S.landT>=0){S.landT+=dt;if(S.landT>.5){S.landT=-1;if(S.jump==='down')S.jump=null;}}
  S.ads=I.ads;S.walk=!!I.walk;S.crouch=!!I.crouch&&I.onGround;S.boltT=I.boltT??9;S.drawT=I.drawT||0;
  S.reloadT=I.reloadT;S.RELOAD=I.reloadDur||2;
  if(I.fired){S.sinceShot=0;S.recV=Math.min(1.3,S.recV+.75*I.fired);}else S.sinceShot+=dt;
  const combat=I.combat||S.sinceShot<1.1||S.ads>.4||S.walk;
  S.combat=damp(S.combat,combat?1:0,combat?16:3.5,dt);
  S.aimYaw=0;S.aimPitch=clamp(I.aimPitch,-1.15,1.15);
  aimDir.copy(dirOf(0,S.aimPitch));
  if(I.aimPoint)aimPoint.copy(I.aimPoint);else aimPoint.set(0,1.45,0).addScaledVector(aimDir,40);
  if(combat)S.bodyYaw=dampAng(S.bodyYaw,0,18,dt);
  else if(S.speed>.8)S.bodyYaw=dampAng(S.bodyYaw,Math.atan2(S.vel.x,S.vel.z),9,dt);
  root.rotation.y=S.bodyYaw;root.updateMatrixWorld(true);
  animate(dt);
  S.recV*=Math.exp(-dt*15);
  // 抄到显示用骨架
  container.rotation.y=Math.PI+S.bodyYaw;
  copyVis();}
 function copyVis(){for(const [h,v] of pairs){v.position.copy(h.position);v.quaternion.copy(h.quaternion);}
  vgun.position.copy(gun.position);vgun.quaternion.copy(gun.quaternion);vgun.scale.copy(gun.scale);}
 // 开枪那一刻：还没举枪 / 身体没转过来 → 直接进瞄准姿势（第一发就从举起来的枪口出去）
 function snapAim(){if(S.rw>.05)return false;if(S.combat>.97&&Math.abs(S.bodyYaw)<.03)return false;
  S.combat=1;S.bodyYaw=0;S.sinceShot=0;S.snap=true;root.rotation.y=0;root.updateMatrixWorld(true);animate(0);S.snap=false;container.rotation.y=Math.PI;copyVis();return true;}
 // 动作空间 → 角色身体本地（container 转了 π）
 // 计算骨架的世界 = 动作空间（已经含 bodyYaw）；显示骨架的 container 多转了 π，所以动作空间 → 身体本地只差一个 π
 const toBody=(p,out=V())=>out.set(-p.x,p.y,-p.z);
 // 命中框（身体本地坐标），每帧跟着骨头走
 function hitboxes(pad=0){const out=[];root.updateMatrixWorld(true);const sc=HEIGHT/1.75;
  for(const [k,a,b,r] of HBDEF){const pa=B[a]?wp(a):null,pb=b==='HeadTop_End'?headTop():B[b]?wp(b):null;if(!pa||!pb)continue;
   if(k==='head'){const d=pb.clone().sub(pa).normalize();pa.addScaledVector(d,.03*sc);pb.addScaledVector(d,-.1*sc);} // 头：球心在头骨中间，两头各让出半径
   out.push([k,toBody(pa).toArray(),toBody(pb).toArray(),r*sc+pad]);}
  return out;}
 // 枪口（身体本地坐标）
 function aimPoints(){root.updateMatrixWorld(true);return {head:toBody(wp('Head').lerp(headTop(),.4)),chest:toBody(wp('Spine2'))};}
 // 枪管方向、抛壳口（身体本地坐标）：开火特效用
 function gunDirBody(){root.updateMatrixWorld(true);const a=toBody(gun.localToWorld(MUZZLE.clone())),b=toBody(gun.localToWorld(MUZZLE.clone().add(V(0,0,-.15))));return a.sub(b).normalize();}
 function ejectBody(z){root.updateMatrixWorld(true);return toBody(gun.localToWorld(V(-.035,.035,z)));}
 function muzzleBody(){root.updateMatrixWorld(true);return toBody(gun.localToWorld(MUZZLE.clone()));}
 // 散架：把当前姿态烘成静态网格，按零件拆开（世界坐标），枪单独一块
 function shatterParts(){
  container.updateMatrixWorld(true);vskin.skeleton.update();
  const g=vskin.geometry,pos=g.attributes.position,nrm=g.attributes.normal,uv=g.attributes.uv,idx=g.index;
  const n=pos.count,P=new Float32Array(n*3),tmp=V();
  for(let i=0;i<n;i++){tmp.fromBufferAttribute(pos,i);vskin.applyBoneTransform(i,tmp);tmp.applyMatrix4(vskin.matrixWorld);P[i*3]=tmp.x;P[i*3+1]=tmp.y;P[i*3+2]=tmp.z;}
  const tris=PARTS.map(()=>[]);const tc=idx?idx.count/3:n/3;
  for(let t=0;t<tc;t++){const a=idx?idx.getX(t*3):t*3;tris[partOf[a]].push(t);}
  const parts=[];
  tris.forEach(list=>{if(!list.length)return;const m=list.length*3,pa=new Float32Array(m*3),ua=uv?new Float32Array(m*2):null;
   let j=0;for(const t of list)for(let v=0;v<3;v++){const i=idx?idx.getX(t*3+v):t*3+v;pa[j*3]=P[i*3];pa[j*3+1]=P[i*3+1];pa[j*3+2]=P[i*3+2];if(ua){ua[j*2]=uv.getX(i);ua[j*2+1]=uv.getY(i);}j++;}
   const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(pa,3));if(ua)geo.setAttribute('uv',new THREE.BufferAttribute(ua,2));geo.computeVertexNormals();
   geo.computeBoundingSphere();const c=geo.boundingSphere.center.clone();geo.translate(-c.x,-c.y,-c.z);
   const mat=vskin.material.clone();const mesh=new THREE.Mesh(geo,mat);mesh.castShadow=true;mesh.position.copy(c);parts.push(mesh);});
  // 枪
  const gk=Object.keys(gunMesh).find(k=>gunMesh[k].visible);
  if(gk){const g=gunMesh[gk].clone(true);vgun.updateMatrixWorld(true);gunMesh[gk].matrixWorld.decompose(g.position,g.quaternion,g.scale);parts.push(g);}
  return parts;}
 // 第一人称：把「端着这把枪」的姿势烘成静态的手臂 + 枪。坐标换成以眼睛为原点、朝 -Z 看（和镜头一样），
 // 另外给出枪口、准镜、抛壳口、右手（握把）在这个坐标里的位置
 function bakeViewModel(k){
  const prev=Object.keys(gunMesh).find(g=>gunMesh[g].visible)||k;setGun(k);reset();
  const I={vel:V(),onGround:true,vy:0,ads:0,combat:true,walk:false,crouch:false,fired:0,reloadT:-1,reloadDur:2,boltT:9,drawT:0,aimPitch:0,aimPoint:null,turn:0};
  for(let i=0;i<45;i++)tick(1/30,I);
  const body=container.parent;if(body)body.updateMatrixWorld(true);container.updateMatrixWorld(true);vskin.skeleton.update();
  const inv=body?body.matrixWorld.clone().invert():new THREE.Matrix4();
  const hp=VB.Head.getWorldPosition(V()).applyMatrix4(inv),eye=hp.add(V(0,.075,-.1));
  const toCam=p=>p.applyMatrix4(inv).sub(eye);
  // 手臂：只要三个顶点都在前臂 / 手上的三角形（上臂切口在画面里会露出锯齿）
  const g=vskin.geometry,pos=g.attributes.position,uv=g.attributes.uv,idx=g.index,n=pos.count,ARM=new Set([5,6,8,9]);
  const P=new Float32Array(n*3),done=new Uint8Array(n),tmp=V();const tris=[];const tc=idx?idx.count/3:n/3;
  for(let t=0;t<tc;t++){const a=idx?idx.getX(t*3):t*3,b=idx?idx.getX(t*3+1):t*3+1,c=idx?idx.getX(t*3+2):t*3+2;if(ARM.has(partOf[a])&&ARM.has(partOf[b])&&ARM.has(partOf[c]))tris.push(a,b,c);}
  const m=tris.length,pa=new Float32Array(m*3),ua=uv?new Float32Array(m*2):null;
  for(let j=0;j<m;j++){const i=tris[j];if(!done[i]){tmp.fromBufferAttribute(pos,i);vskin.applyBoneTransform(i,tmp);tmp.applyMatrix4(vskin.matrixWorld);toCam(tmp);P[i*3]=tmp.x;P[i*3+1]=tmp.y;P[i*3+2]=tmp.z;done[i]=1;}
   pa[j*3]=P[i*3];pa[j*3+1]=P[i*3+1];pa[j*3+2]=P[i*3+2];if(ua){ua[j*2]=uv.getX(i);ua[j*2+1]=uv.getY(i);}}
  const ag=new THREE.BufferGeometry();ag.setAttribute('position',new THREE.BufferAttribute(pa,3));if(ua)ag.setAttribute('uv',new THREE.BufferAttribute(ua,2));ag.computeVertexNormals();
  const am=vskin.material.clone();am.side=THREE.FrontSide;const arms=new THREE.Mesh(ag,am);arms.frustumCulled=false;
  // 枪
  vgun.updateMatrixWorld(true);const gm=gunMesh[k],G=gm.clone(true);G.visible=true;
  new THREE.Matrix4().makeTranslation(-eye.x,-eye.y,-eye.z).multiply(inv.clone().multiply(gm.matrixWorld)).decompose(G.position,G.quaternion,G.scale);
  G.traverse(o=>{if(o.isMesh){o.frustumCulled=false;o.castShadow=false;}});
  root.updateMatrixWorld(true);
  const fromAnim=pl=>toBody(gun.localToWorld(pl)).sub(eye);
  const out={arms,gun:G,muzzle:fromAnim(MUZZLE.clone()),sight:fromAnim(V(...ST.sight)),eject:fromAnim(V(-.035,.035,ST.muzzle[2]*.25)),
   grip:VB.RightHand.getWorldPosition(V()).applyMatrix4(inv).sub(eye),eye:eye.clone(),
   // 枪管方向和枪的「上」（第一人称里用来让枪管对准准心）
   bore:fromAnim(MUZZLE.clone()).sub(fromAnim(V(MUZZLE.x,MUZZLE.y,0))).normalize(),gup:fromAnim(V(0,1,0)).sub(fromAnim(V(0,0,0))).normalize()};
  setGun(prev);reset();return out;}
 function setFlash(on){for(const m of flashMats){if(!m.emissive)continue;if(on){m.userData.e0=m.userData.e0??m.emissive.getHex();m.emissive.setHex(0x8a1818);}else if(m.userData.e0!=null)m.emissive.setHex(m.userData.e0);}}
 function reset(){S.bodyYaw=0;S.phase=0;S.jump=null;S.landT=-1;S.prevGround=true;S.recV=0;S.sinceShot=9;S.combat=0;S.finish=false;for(const s in FT){FT[s].st='free';FT[s].w=0;}for(const k in A){A[k].wl=0;A[k].wu=0;}}
 setGun('rifle');
 return {container,tick,snapAim,bakeViewModel,setGun,hitboxes,aimPoints,muzzleBody,gunDirBody,ejectBody,shatterParts,setFlash,reset,S,height:HEIGHT,vmodel,skin:vskin,B,VB};}
