// The valley of Hailfare. Heights are pure arithmetic, so the ground can be asked about before anything is drawn.
const {sin,cos,abs,min,max,PI,hypot,floor,atan2,sqrt,round}=Math;
const clamp=(v,a=0,b=1)=>max(a,min(b,v)),lerp=(a,b,t)=>a+(b-a)*t,sm=(a,b,x)=>{x=clamp((x-a)/(b-a));return x*x*(3-2*x)},wrap=a=>atan2(sin(a),cos(a));
const h2=(x,y)=>{const v=sin(x*127.1+y*311.7)*43758.5453;return v-floor(v)};
export const ns=(x,y)=>{const a=floor(x),b=floor(y);let f=x-a,g=y-b;f=f*f*(3-2*f);g=g*g*(3-2*g);return lerp(lerp(h2(a,b),h2(a+1,b),f),lerp(h2(a,b+1),h2(a+1,b+1),f),g)};
const fb=(x,y)=>ns(x,y)*.55+ns(x*2.1+9,y*2.1+4)*.3+ns(x*4.3+1,y*4.3+8)*.15,rs=k=>{const v=sin(k*91.7)*4375.5;return v-floor(v)};
export const RAD=190,LAKE=[-98,64,29],SPRING=[70,64,4.2];
const curve=(P,n)=>{const o=[];for(let i=0;i<P.length-1;i++){const a=P[max(0,i-1)],b=P[i],c=P[i+1],d=P[min(P.length-1,i+2)];for(let k=0;k<n;k++){const t=k/n,q=j=>.5*((2*b[j])+(-a[j]+c[j])*t+(2*a[j]-5*b[j]+4*c[j]-d[j])*t*t+(-a[j]+3*b[j]-3*c[j]+d[j])*t*t*t);o.push([q(0),q(1)])}}o.push(P.at(-1));return o};
const dist=(L,x,z)=>{let b=1e9;for(let i=0;i<L.length-1;i++){const[ax,az]=L[i],[bx,bz]=L[i+1],dx=bx-ax,dz=bz-az,t=clamp(((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)),q=(ax+dx*t-x)**2+(az+dz*t-z)**2;if(q<b)b=q}return sqrt(b)};
export const RIVER=curve([[212,-12],[160,2],[118,6],[86,22],[58,42],[30,49],[2,58],[-28,61],[-56,57],[-76,60]],7);
export const ROADS=[curve([[20,176],[22,152],[31,132],[44,114],[47,99],[42,80],[35,64],[30,49],[25,36],[15,23],[8,10]],5),curve([[8,10],[9,-8],[18,-28],[29,-48],[35,-64],[35,-84]],5),curve([[8,10],[-14,3],[-40,-8],[-66,-19],[-88,-27]],5),curve([[15,23],[44,12],[76,-7],[102,-27],[116,-40]],5),curve([[-92,-46],[-95,-64],[-87,-88],[-73,-108],[-62,-126]],5),curve([[25,36],[38,33],[50,31]],4),curve([[22,152],[-10,142],[-44,118],[-70,92]],4)];
export const riverD=(x,z)=>dist(RIVER,x,z),roadD=(x,z)=>{let b=1e9;for(const r of ROADS)b=min(b,dist(r,x,z));return b};
const lo=(x,z)=>1.2+6*ns(x*.0105+3,z*.0105+7)+13*sm(-30,-150,z)+3.5*sm(60,170,abs(x));
// [x,z,radius of level ground, soft edge, height]
export const FLAT=[[20,150,13,12,3.2],[47,99,9,10,null],[8,8,30,16,2.6],[54,29,9,9,1.6],[-95,-34,21,12,8.5],[125,-49,17,12,7.4],[35,-108,33,14,8.6],[-60,-146,18,10,19]];
for(const f of FLAT)f[4]??=lo(f[0],f[1]);
const cup=(x,z,X,Z,r0,r1,h,dir,op)=>{const dx=x-X,dz=z-Z,d=hypot(dx,dz);if(d>r1+16||d<r0-2)return 0;const o=sm(op,op+.45,abs(wrap(atan2(dx,dz)-dir)));return h*sm(r0,r0+4.5,d)*sm(r1+15,r1,d)*o*(.8+.4*ns(x*.12,z*.12))};
export const LH=(x,z)=>{const d=hypot(x,z),L=lo(x,z),rd=roadD(x,z),rv=riverD(x,z),lk=hypot(x-LAKE[0],z-LAKE[1]);
 let open=sm(9,20,rd)*sm(14,26,rv)*sm(LAKE[2]+6,LAKE[2]+18,lk);for(const f of FLAT)open*=sm(f[2]+3,f[2]+16,hypot(x-f[0],z-f[1]));
 let y=L+2.6*(fb(x*.05+2,z*.05+6)-.5)+.10*sin(x*.55)*cos(z*.47);
 y+=open*(sm(.57,.63,ns(x*.026+11,z*.026+5))*5.2+sm(.66,.71,ns(x*.026+11,z*.026+5))*4.6);          // crags with sheer sides
 y=lerp(y,L+.12*sin(x*.5)*cos(z*.4),sm(8,2.6,rd));
 for(const[X,Z,r,e,h]of FLAT)y=lerp(y,h+.10*sin(x*.6)*cos(z*.5),sm(r+e,r,hypot(x-X,z-Z)));
 y+=cup(x,z,125,-49,17,22,11,-2.2,.36)+cup(x,z,-60,-146,17,23,19,.12,.30);                            // the den and the hollow
 {const m=hypot(x+95,z+47);y+=5.2*sm(10,2.5,m)}                                                       // the barrow mound
 y=lerp(y,.1,sm(15,5.5,rv));y=lerp(y,-.30,sm(LAKE[2]+8,LAKE[2]-1,lk));
 return y+sm(RAD-9,RAD+16,d)*26};
export const HX=(x,z)=>LH(x,z)-.85*sm(4.4,2.2,riverD(x,z))*sm(LAKE[2]-3,LAKE[2]+2,hypot(x-LAKE[0],z-LAKE[1]))-.75*sm(SPRING[2]+.8,SPRING[2]-1.4,hypot(x-SPRING[0],z-SPRING[1]));
export const zone=(x,z)=>hypot(x-LAKE[0],z-LAKE[1])<LAKE[2]-.6?'ice':riverD(x,z)<2.7?'water':hypot(x-SPRING[0],z-SPRING[1])<SPRING[2]-.5?'spring':'';
export const forest=(x,z)=>{const f=ns(x*.021+40,z*.021+13);return sm(.36,.62,f)*.95+.05+(hypot(x-84,z-96)<46?.6:0)};

export const HOUSE=[[-6,-6,.5,9,5.2],[26,2,-1.1,8.5,5],[-14,17,1.5,11.5,6],[24,-14,.25,7.5,4.8],[2,31,-.35,7,4.6],[-20,-2,.9,7,4.6],[8,-20,1.25,8,5],[56,37,.15,9,5.6]];
export const WATCH={x:35,z:-108,g:-84,w:27,n:-133,y:8.6};
export const GRAN=[21,-125,PI/2+.04,11,6.4];

/** Everything you can see. X is the toolbox the battle map also builds with. */
export function build(X){const{T,S,PH,LO,H,G,at,box,post,solid,slab,fire,prop,pick,cart,stakes,flag,house,fence,FRZ,LEAF,PLT,FIRG,FIRM,FPM,firG,GM,put,M,CULLED,SMALL,THINGS,SMK,TREES,MT,wm,woody,irony,std,stoneM,ugG,mat,place}=X;
 const V=(x,y,z)=>new T.Vector3(x,y,z),W={};
 /* ground in tiles: fine near you, coarse far away */
 const CS=40,N0=11,tiles=[],hiN=PH?34:58,loN=PH?9:16;
 const tramp=(x,z)=>{let w=sm(3.4,1.1,roadD(x,z))*.95;for(const[X0,Z0,r]of[[8,8,15],[20,150,9],[47,99,7],[-95,-31,13],[35,-90,8],[35,-108,20],[125,-49,14],[54,30,7]])w=max(w,.95-sm(r*.25,r,hypot(x-X0,z-Z0)));for(const q of HOUSE)w=max(w,1-sm(q[3]*.3,q[3]*.95,hypot(x-q[0],z-q[1])));return max(w,.9*sm(6.5,3.4,riverD(x,z)))};
 const cA=new T.Color(),c1=new T.Color(0xe6e8f0),c2=new T.Color(0xc9ccd9),c3=new T.Color(0xb9bccb),c4=new T.Color(0x6d6a72),c5=new T.Color(0x9fb4cc);
 const tile=(i,j,n)=>{const x0=(i-N0/2)*CS,z0=(j-N0/2)*CS,m=n+3,P=new Float32Array(m*m*3),N=new Float32Array(m*m*3),C=new Float32Array(m*m*3),A=new Float32Array(m*m),I=[],e=n>30?.5:1.2;
  for(let b=0;b<m;b++)for(let a=0;a<m;a++){const k=b*m+a,ed=a==0||b==0||a==m-1||b==m-1,x=x0+clamp(a-1,0,n)/n*CS,z=z0+clamp(b-1,0,n)/n*CS,y=H(x,z),dx=H(x+e,z)-H(x-e,z),dz=H(x,z+e)-H(x,z-e),l=1/hypot(dx,dz,2*e);
   P.set([x,ed?y-1.6:y,z],k*3);N.set([-dx*l,2*e*l,-dz*l],k*3);const t=.5+.5*sin(x*2.7+sin(z*1.9)*2)*cos(z*2.3);cA.copy(c1).lerp(c2,t*.35).lerp(c3,clamp((abs(dx)+abs(dz))/(2*e)*.35-.12));const zn=zone(x,z);if(zn=='water'||zn=='spring')cA.lerp(c4,.75);if(hypot(x+60,z+146)<26)cA.lerp(c5,.55);C.set([cA.r,cA.g,cA.b],k*3);A[k]=n>30||PH?tramp(x,z):tramp(x,z);
   if(a<m-1&&b<m-1)I.push(k,k+m,k+1,k+1,k+m,k+m+1)}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(P,3));g.setAttribute('normal',new T.BufferAttribute(N,3));g.setAttribute('color',new T.BufferAttribute(C,3));g.setAttribute('aT',new T.BufferAttribute(A,1));g.setIndex(I);g.computeBoundingSphere();return g};
 for(let j=0;j<N0;j++)for(let i=0;i<N0;i++){const cx=(i+.5-N0/2)*CS,cz=(j+.5-N0/2)*CS;if(hypot(cx,cz)>RAD+38)continue;const lg=tile(i,j,loN),m=new T.Mesh(lg,GM);m.receiveShadow=true;S.add(m);tiles.push({i,j,cx,cz,m,lg,hg:null})}
 W.ground=(x,z,all)=>{let best=null,bd=1e9;for(const t of tiles){const d=max(abs(t.cx-x),abs(t.cz-z));if(d<CS*.5+(PH?22:34)){if(!t.hg&&d<bd){bd=d;best=t}else if(t.hg)t.m.geometry=t.hg}else if(d>CS*.5+(PH?34:50)){t.m.geometry=t.lg;if(t.hg&&d>110){t.hg.dispose();t.hg=null}}}if(best){best.hg=tile(best.i,best.j,hiN);best.m.geometry=best.hg;if(all)W.ground(x,z,all)}};
 /* things that repeat: only those near you are ever sent to the graphics chip */
 const fields=[],M4=new T.Matrix4(),Q=new T.Quaternion(),UP=V(0,1,0),P0=V(),S0=V(),E0=new T.Euler();
 const field=(geo,mt,L,a,b,cap,sh)=>{const im=new T.InstancedMesh(geo,mt,cap);im.count=0;im.frustumCulled=false;im.castShadow=!!sh&&!PH;im.receiveShadow=!!sh&&!PH;im.instanceMatrix.setUsage(T.DynamicDrawUsage);S.add(im);if(L.some(q=>q.c)){im.setColorAt(0,new T.Color(1,1,1))}fields.push({im,L,a,b,cap});return im};
 const fill=(f,x,z)=>{let n=0;const near=[];for(const q of f.L){const d=hypot(q.x-x,q.z-z);if(d>=f.a&&d<f.b)near.push([d,q])}if(near.length>f.cap)near.sort((a,b)=>a[0]-b[0]);for(const[,q]of near){if(n>=f.cap)break;q.m??=(()=>{E0.set(q.rx||0,q.r||0,q.rz||0,'YXZ');return new T.Matrix4().compose(V(q.x,q.y,q.z),new T.Quaternion().setFromEuler(E0),V(q.sx??q.s,q.sy??q.s,q.sz??q.s))})();f.im.setMatrixAt(n,q.m);if(q.c)f.im.setColorAt(n,q.c);n++}f.im.count=n;f.im.instanceMatrix.needsUpdate=true;if(f.im.instanceColor)f.im.instanceColor.needsUpdate=true};
 const clear=(x,z,m=0)=>{if(roadD(x,z)<4.2+m||riverD(x,z)<5+m||hypot(x-LAKE[0],z-LAKE[1])<LAKE[2]+3+m)return false;for(const f of FLAT)if(hypot(x-f[0],z-f[1])<f[2]+2+m)return false;return!HOUSE.some(q=>hypot(x-q[0],z-q[1])<q[3]*.5+3.5+m)};
 // firs
 {const L=[];for(let i=0;i<9000&&L.length<(PH?900:1500);i++){const a=rs(i+300)*PI*2,d=sqrt(rs(i+700.3))*(RAD-3),x=cos(a)*d,z=sin(a)*d;if(rs(i+12.1)>forest(x,z)*sm(-190,-60,z+60*rs(i+4))||!clear(x,z)||abs(H(x+1,z)-H(x-1,z))+abs(H(x,z+1)-H(x,z-1))>1.7)continue;if(L.some(t=>abs(t.x-x)<2.6&&abs(t.z-z)<2.6))continue;const k=.8+rs(i+9)*.85,q=.8+rs(i+55)*.34,sx=k*(.92+rs(i+31)*.25);L.push({x,z,y:H(x,z)-.15,r:i*2.4,sx,sz:sx,sy:k*(.95+rs(i)*.4),c:new T.Color(q,q*(.98+rs(i+77)*.05),q)});post(x,z,.26*k,H(x,z)-1,H(x,z)+5*k);TREES.push([x,z,k])}
  if(PH){field(firG,FPM(),L,0,92,240)}else{field(FIRG(),FIRM(),L,0,52,90,1);const fm=FPM();fm.color.setRGB(.95,1.0,.90);field(firG,fm,L,52,215,1500)}W.firs=L.length}
 // boulders and outcrops
 {const K=['rk0','rk1','rk2','rk3'].map(k=>[k,[]]),CL=[];const add=(k,x,z,s,r,dy=-.2)=>{const y=H(x,z);K[k][1].push({x,z,y:y+dy*s,s,r});post(x,z,1.08*s,y-2,y+((k==2?1.9:1.05)-.2)*s)};
  for(let i=0,n=0;i<1400&&n<(PH?120:210);i++){const a=rs(i+40.7)*PI*2,d=sqrt(rs(i+80.2))*(RAD-6),x=cos(a)*d,z=sin(a)*d;if(!clear(x,z,.5)||abs(H(x+1,z)-H(x-1,z))>1.4)continue;n++;add(n%4,x,z,.6+rs(i+5)**2*2,rs(i)*6.3)}
  for(let i=0;i<13;i++){const a=i/13*PI*2+.2;add(i%4,LAKE[0]+cos(a)*(LAKE[2]+1.4),LAKE[1]+sin(a)*(LAKE[2]+1.4),.8+rs(i)*.9,i,-.3)}
  for(let i=0;i<26;i++){const p=RIVER[2+floor(rs(i+2)*(RIVER.length-6))],s=rs(i+8)<.5?-1:1;add(i%4,p[0]+rs(i)*2,p[1]+s*(4+rs(i+3)*1.6),.35+rs(i+6)*.7,i*2,-.25)}
  K.forEach(([k,L])=>{const o=M[k][0],g=o.geometry.clone().applyMatrix4(o.matrixWorld);field(g,o.material,L,0,PH?80:150,PH?60:90,1)});
  const cl=(x,z,s,r,sy=1)=>CL.push({x,z,y:H(x,z)-1.4*s,sx:s,sz:s,sy:s*sy,r});
  for(let i=0,n=0;i<900&&n<(PH?14:30);i++){const a=rs(i+17.7)*PI*2,d=40+rs(i+3.3)*140,x=cos(a)*d,z=sin(a)*d;if(!clear(x,z,3)||abs(H(x+1.4,z)-H(x-1.4,z))+abs(H(x,z+1.4)-H(x,z-1.4))<2.2)continue;n++;cl(x,z,.7+rs(i)*.6,rs(i+1)*6.3)}
  const o=M.cliff[0],g=o.geometry.clone().applyMatrix4(o.matrixWorld);field(g,o.material,CL,0,PH?90:190,PH?16:46,1)}
 // grass, sedge and bramble, on a carpet of cells that rolls along under you
 {const CE=8,K=PH?7:13,PC=PH?11:20,N=K*K*PC,g=ugG.clone(),iT=new Float32Array(N);g.setAttribute('iT',new T.InstancedBufferAttribute(iT,1));const im=new T.InstancedMesh(g,X.ugM,N);im.frustumCulled=false;im.receiveShadow=!PH;im.setColorAt(0,cA.setRGB(1,1,1));S.add(im);const have=new Map(),Z=new T.Matrix4().makeScale(0,0,0);
  W.grass=(x,z,all)=>{const ci=floor(x/CE),cj=floor(z/CE),h=K>>1;let bud=all?1e9:5,ch=0;for(let j=cj-h;j<=cj+h;j++)for(let i=ci-h;i<=ci+h;i++){const sl=((i%K+K)%K)*K+(j%K+K)%K,key=i*1000+j;if(have.get(sl)==key)continue;if(bud--<=0)break;have.set(sl,key);ch=1;for(let q=0;q<PC;q++){const n=sl*PC+q,u=rs(i*7.13+j*3.77+q*1.93),v=rs(i*2.91+j*9.17+q*4.31),X0=(i+u)*CE,Z0=(j+v)*CE,k=rs(X0*3.1+Z0*1.7);im.setMatrixAt(n,Z);if(hypot(X0,Z0)>RAD||zone(X0,Z0))continue;const r=roadD(X0,Z0),rv=riverD(X0,Z0),bank=1-sm(3.2,8,rv);if(r<2.3)continue;const cl=.5+.5*sin(X0*.31+sin(Z0*.23)*2.1)*cos(Z0*.27+sin(X0*.19)*1.7),fo=forest(X0,Z0),pr=max(bank*.95,fo*.42,sm(.6,.95,cl)*.9,.06)*(tramp(X0,Z0)>.55&&bank<.2?.12:1);if(k>pr)continue;const y=H(X0,Z0);if(abs(H(X0+.7,Z0)-H(X0-.7,Z0))+abs(H(X0,Z0+.7)-H(X0,Z0-.7))>1.5||G(X0,Z0,99)-y>.05)continue;const kk=rs(X0+Z0*2.3),big=kk>.84,hh=(big?.95+rs(X0)*.7:.38+rs(X0+2)*.42)*(bank>.4?1.25:1),t=floor(kk*97);iT[n]=big?[3,6,7][t%3]:bank>.3?[1,2,5,1][t%4]:[1,2,1,0,5,4][t%6];Q.setFromAxisAngle(UP,kk*41);im.setMatrixAt(n,M4.compose(P0.set(X0,y-.04,Z0),Q,S0.set(hh*1.15,hh,hh*1.15)));const vv=.75+rs(Z0)*.5,gd=rs(X0*1.7);im.setColorAt(n,cA.setRGB(vv*lerp(1,1.7,gd),vv*lerp(1,1.32,gd),vv*lerp(.85,.72,gd)))}}
   if(ch){im.instanceMatrix.needsUpdate=true;im.instanceColor.needsUpdate=true;g.attributes.iT.needsUpdate=true}}}
 /* water */
 {const P=[],U=[],I=[];RIVER.forEach(([x,z],i)=>{const a=RIVER[max(0,i-1)],b=RIVER[min(RIVER.length-1,i+1)],l=hypot(b[0]-a[0],b[1]-a[1]),nx=-(b[1]-a[1])/l,nz=(b[0]-a[0])/l;for(const s of[-1,1]){P.push(x+nx*s*4.1,-.22-.7*sm(LAKE[2]+4,LAKE[2]-1,hypot(x+nx*s*4.1-LAKE[0],z+nz*s*4.1-LAKE[1])),z+nz*s*4.1);U.push(i*.3,s)}if(i<RIVER.length-1){const k=i*2;I.push(k,k+1,k+2,k+1,k+3,k+2)}});const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(P,3));g.setAttribute('uv',new T.Float32BufferAttribute(U,2));g.setIndex(I);g.computeVertexNormals();const w=wm.clone();w.opacity=.93;w.side=T.DoubleSide;FRZ(w,0);S.add(new T.Mesh(g,w));
  const sp=wm.clone();sp.color.set(0x4f8a8a);FRZ(sp,0);const c=new T.Mesh(new T.CircleGeometry(SPRING[2]-.1,28),sp);c.rotation.x=-PI/2;c.position.set(SPRING[0],LH(SPRING[0],SPRING[1])-.24,SPRING[1]);S.add(c);
  const ic=new T.Mesh(new T.CircleGeometry(LAKE[2]+1.6,64),FRZ(LO?new T.MeshLambertMaterial({emissive:0x1c2a30}):new T.MeshStandardMaterial({emissive:0x0c1418,roughness:.09,metalness:.05,envMapIntensity:1.7}),1));ic.rotation.x=-PI/2;ic.position.set(LAKE[0],-.27,LAKE[1]);ic.receiveShadow=true;S.add(ic)}
 const wd=woody(std({}),.62,1.05),dk=woody(std({}),.6,.5),up=woody(std({}),.7,.75,1),ir=irony(mat(0x4a474c,.55,.8),1.1),glow=new T.MeshBasicMaterial({color:0xffa040});
 const grp=(x,z,a,y=H(x,z))=>{const g=new T.Group();g.position.set(x,y,z);g.rotation.y=a;S.add(g);CULLED.push([g,x,z]);return g},bx=(g,w,h,d,m,x,y,z,ry=0,rx=0,rz=0)=>{const o=put(new T.BoxGeometry(w,h,d),m,x,y,z,g);o.rotation.set(rx,ry,rz,'YXZ');o.receiveShadow=true;return o},cyl=(g,r0,r1,h,m,x,y,z,n=8,rx=0,rz=0)=>{const o=put(new T.CylinderGeometry(r0,r1,h,n),m,x,y,z,g);o.rotation.set(rx,0,rz);return o};
 /* the bridge */
 {const a=atan2(-10,-26)+PI,x=30,z=49.5,y=1.02,g=grp(x,z,a,y);for(let i=0;i<19;i++)bx(g,3.9+rs(i)*.3,.14,.66,wd,rs(i+4)*.06,-.07+rs(i+9)*.03,(i-9)*.7);for(const s of[-1,1]){bx(g,.26,.3,13.6,dk,s*1.7,-.28,0);bx(g,.11,.11,13.4,dk,s*1.95,.92,0);for(let i=0;i<7;i++)cyl(g,.08,.1,2.6,up,s*1.95,-.3,(i-3)*2.15)}box(x,z,a,-1.95,1.95,-6.7,6.7,y-.5,y+.02);for(const s of[-1,1])box(x+cos(a)*s*1.95,z-sin(a)*s*1.95,a,-.1,.1,-6.7,6.7,y-.5,y+1)}
 /* Holloford */
 for(const q of HOUSE)house(...q);
 [[-1,-13,6,-14],[-15,-11,-20,-8],[20,-4,30,-5],[32,-2,33,7],[-22,22,-14,24],[-4,34,-8,28],[14,-25,2,-25.5],[49,42,49,34],[62,42,63,33]].forEach(q=>fence(...q));
 {const g=grp(11,13,.3);for(let i=0;i<10;i++){const a=i/10*PI*2;bx(g,.62,.85,.3,stoneM,cos(a)*.95,.42,sin(a)*.95,-a+PI/2)}for(const s of[-1,1])cyl(g,.08,.1,2.5,up,s*1.1,1.25,0);cyl(g,.08,.08,2.3,dk,0,2.1,0,7,0,PI/2);bx(g,2.7,.09,1.0,dk,0,2.75,.42,0,.62);bx(g,2.7,.09,1.0,dk,0,2.75,-.42,0,-.62);cyl(g,.17,.14,.3,dk,.2,1.35,0);const w=new T.Mesh(new T.CircleGeometry(.85,16),new T.MeshBasicMaterial({color:0x0b1218}));w.rotation.x=-PI/2;w.position.y=.55;g.add(w);post(11,13,1.15,H(11,13)-1,H(11,13)+.9)}
 cart(17,15,2.2,0);cart(-9,8,.4,0);[[4,16,'crate'],[4.8,16.6,'crate'],[-3,2,'barrel'],[-3.8,2.5,'barrel'],[21,8,'barrel'],[-11,24,'crate'],[-10,24.6,'barrel'],[50,33,'crate'],[51,33.7,'crate'],[52.3,34.2,'barrel'],[19,-9,'barrel']].forEach(([x,z,k])=>prop(k,x,z));
 // lamps on posts, so the village has an evening
 W.lamps=[];const lamp=(x,z,y0=H(x,z))=>{const g=grp(x,z,rs(x)*6,y0);cyl(g,.06,.09,2.7,up,0,1.35,0);bx(g,.7,.07,.07,dk,.3,2.62,0);const o=put(new T.BoxGeometry(.2,.28,.2),glow,.56,2.36,0,g);o.castShadow=false;bx(g,.26,.05,.26,ir,.56,2.53,0);bx(g,.26,.05,.26,ir,.56,2.2,0);W.lamps.push([x+cos(g.rotation.y)*.56,y0+2.36,z-sin(g.rotation.y)*.56])};[[3,3],[18,20],[-10,10],[14,-4],[27,38],[46,33],[33,60]].forEach(q=>lamp(...q));
 // the mill: a wheel in the race
 {const g=new T.Group();g.position.set(62.2,1.5,38.8);g.rotation.y=.6;S.add(g);CULLED.push([g,62,38]);const wh=W.wheel=new T.Group();g.add(wh);for(const s of[-.55,.55]){const r=put(new T.TorusGeometry(2.1,.11,6,22),dk,0,0,s,wh)}for(let i=0;i<12;i++){const a=i/12*PI*2;const o=put(new T.BoxGeometry(.1,.62,1.25),wd,cos(a)*2.1,sin(a)*2.1,0,wh);o.rotation.z=a+PI/2;if(i%2==0){const b=put(new T.BoxGeometry(.1,4.1,.1),dk,0,0,i%4?.5:-.5,wh);b.rotation.z=a}}const ax=put(new T.CylinderGeometry(.14,.14,3.4,8),dk,0,0,-1,g);ax.rotation.x=PI/2}
 /* the Rangers' camp */
 const cl2=X.cl2,tent=(x,z,a)=>{const g=grp(x,z,a),v=new T.BufferGeometry();v.setAttribute('position',new T.Float32BufferAttribute([-1.5,0,-1.9,0,2.2,-1.9,1.5,0,-1.9,-1.5,0,1.9,0,2.2,1.9,1.5,0,1.9],3));v.setIndex([0,1,4,0,4,3,1,2,5,1,5,4,0,2,1]);const n=v.toNonIndexed();n.computeVertexNormals();put(n,cl2,0,0,0,g);for(const s of[-1.95,1.95])cyl(g,.05,.06,2.6,up,0,1.2,s);cyl(g,.05,.05,4.2,dk,0,2.24,0,7,PI/2);box(x,z,a,-1.1,1.1,-1.8,1.8,H(x,z)-1,H(x,z)+2.3)};
 tent(13,157,.5);tent(27.5,157,-.6);tent(11,147,1.3);tent(31,149,-1.4);flag(16,143,1);flag(26,143,1);prop('crate',15,151.5);prop('crate',15.8,152);prop('barrel',26,153.4);
 /* the wreck */
 cart(48.5,97,.8,.55);cart(43.5,103,2.4,0);cart(53,104.5,1.2,-.45);[[46,95,'crate'],[51,99,'crate'],[45,99.6,'barrel'],[52,96,'crate']].forEach(([x,z,k])=>prop(k,x,z));stakes(56,100,1.4,3);
 /* the barrow: a door of stone, and a ring that used to be whole */
 const mono=(x,z,h,w,a,l=0)=>{const y=H(x,z),g=new T.BoxGeometry(w,h,w*.55,2,5,2),p=g.attributes.position;for(let i=0;i<p.count;i++){const u=p.getY(i)/h+.5;p.setX(i,p.getX(i)*(1-.24*u)+(rs(i+x)-.5)*.13);p.setZ(i,p.getZ(i)*(1-.2*u)+(rs(i*2+z)-.5)*.11);if(u>.98)p.setY(i,p.getY(i)+(rs(i+7)-.5)*.35)}g.computeVertexNormals();const m=new T.Mesh(g,stoneM);m.position.set(x,y+h*.42,z);m.rotation.set(l,a,l*.6,'YXZ');m.castShadow=!PH;m.receiveShadow=true;S.add(m);CULLED.push([m,x,z]);post(x,z,w*.5,y-1,y+h*.9)};
 for(let i=0;i<14;i++){const a=i/14*PI*2+.22;if(i==0||i==5||i==9)continue;mono(-95+sin(a)*14,-31+cos(a)*14,3.1+rs(i)*1.7,1.25,a,(rs(i+4)-.5)*.2)}
 mono(-97,-40.3,3.3,1.15,.05);mono(-93,-40.3,3.3,1.15,-.05);{const m=new T.Mesh(new T.BoxGeometry(5.6,.75,1.3),stoneM);m.position.set(-95,H(-95,-40)+3.2,-40.3);m.rotation.z=.03;m.castShadow=!PH;S.add(m);CULLED.push([m,-95,-40]);const d=new T.Mesh(new T.PlaneGeometry(3,2.9),new T.MeshBasicMaterial({color:0x000000,map:(()=>{const c=document.createElement('canvas');c.width=c.height=128;const x=c.getContext('2d'),q=x.createRadialGradient(64,118,4,64,104,92);q.addColorStop(0,'#6fc4e6');q.addColorStop(.22,'#1d6a94');q.addColorStop(.55,'#0a2238');q.addColorStop(1,'#020408');x.fillStyle=q;x.fillRect(0,0,128,128);const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;return t})()}));d.position.set(-95,H(-95,-40)+1.4,-40.75);S.add(d);W.door=d}
 slab(-88.5,-24.5,2.6,.7,1.5,.7);slab(-103,-23,2.2,.6,1.4,2.1);
 /* the Old Watch */
 {const{x:cx,z:cz,g:gz,w:hw,n:nz,y:Y}=WATCH,F0=Y,L=14.5,wl=(n,x,z,a,len,s=1)=>{const g=at(n,x,z,{ry:a,y0:F0-.1});if(s!=1)g.scale.z=s;box(x,z,a,-.95,2.05,-len/2,len/2,F0-1,F0+7.7);box(x,z,a,-2.1,-.95,-len/2,len/2,F0-1,F0+6.25)};
  at('gate',cx,gz,{ry:-PI/2,y0:F0-.1});for(const q of[-1,1])box(cx,gz,-PI/2,-1.3,1.3,q<0?-3.7:1.75,q<0?-1.75:3.7,F0-1,F0+7.6);box(cx,gz,-PI/2,-1.3,1.3,-1.8,1.8,F0+5,F0+7.6);
  for(const q of[-1,1])wl('wallA',cx+q*(3.6+L*.75),gz,-PI/2,L*1.5+1,1.55);const deep=gz-nz,mid=(gz+nz)/2;for(const q of[-1,1]){const a=q>0?0:PI;wl('wallB',cx+q*hw,gz-deep*.25,a,deep/2+.6,deep/2/L+.03);if(q<0){wl('wallA',cx+q*hw,gz-deep*.64,a,deep*.28,.95);/* the postern: a gap by the north west tower */}else wl('wallA',cx+q*hw,gz-deep*.75,a,deep/2+.6,deep/2/L+.03)}
  for(const q of[-1,0,1])wl('wallB',cx+q*hw*.67,nz,PI/2,hw*.68,hw*.67/L+.03);for(const x of[-hw,hw])for(const z of[gz,nz]){at('tower',cx+x,z,{sc:.72,y0:F0-.3});post(cx+x,z,4.7,F0-1,F0+7.95)}
  // the leaves of the gate
  W.gate=[];const g0=-.6;for(const q of[-1,1]){const p=new T.Group();p.position.set(cx+q*1.72,F0,gz+.6);S.add(p);for(let i=0;i<5;i++)put(new T.BoxGeometry(.08,3.3,.08),ir,-q*(.12+i*.37),1.65,0,p);for(let i=0;i<4;i++)put(new T.BoxGeometry(1.66,.1,.06),ir,-q*.86,.25+i*.95,0,p);W.gate.push([p,q])}W.gateS=box(cx,gz+.6,0,-1.72,1.72,-.1,.1,F0-1,F0+3.4);
  // the granary, and what is being built
  house(...GRAN);W.engines=[];const eng=(x,z,a)=>{const g=grp(x,z,a,H(x,z));for(const s of[-1,1]){bx(g,.34,.34,5.2,dk,s*1.1,.55,0);bx(g,.28,3.3,.28,wd,s*1.1,2.1,.2);bx(g,.2,3.4,.2,wd,s*1.1,1.9,1.35,0,-.65);bx(g,.2,3.4,.2,wd,s*1.1,1.9,-1.0,0,.65);for(const e of[-1.8,1.8])cyl(g,.55,.55,.2,dk,s*1.4,.55,e,14,0,PI/2)}cyl(g,.16,.16,2.7,ir,0,3.6,.2,9,0,PI/2);const arm=bx(g,.26,.26,6.4,wd,0,3.9,-.9,0,.42);bx(g,1.0,.9,.8,stoneM,0,2.65,1.75);bx(g,2.5,.26,.3,dk,0,.55,2.4);bx(g,2.5,.26,.3,dk,0,.55,-2.4);const o={x,z,g,on:true,s:box(x,z,a,-1.4,1.4,-2.7,2.7,H(x,z)-1,H(x,z)+2.6)};W.engines.push(o);return o};
  eng(cx+13,cz+7,.6);eng(cx+15,cz-9,-.5);eng(cx-15,cz+8,2.4);cart(cx-6,cz+13,.4,0);cart(cx+6,cz-2,2.2,.4);[[cx-3,gz-6,'crate'],[cx-3.8,gz-6.6,'crate'],[cx+20,cz+1,'barrel'],[cx+20.8,cz+1.5,'barrel'],[cx+9,cz+3,'urn'],[cx+18,cz-5,'urn'],[cx-11,cz+4,'urn'],[cx-18,cz+14,'crate'],[cx+2,cz-14,'urn'],[cx-20,cz-3,'crate']].forEach(([x,z,k])=>prop(k,x,z));stakes(cx-9,gz+9,.3,6);stakes(cx+10,gz+10,-.4,6);stakes(cx-2,gz+20,.1,5);
  W.cage=[];const cage=(x,z)=>{const g=grp(x,z,rs(x),H(x,z)),d=new T.Group();for(let i=0;i<9;i++)for(const[a,b]of[[i/8*2-1,-1],[i/8*2-1,1],[-1,i/8*2-1]])put(new T.CylinderGeometry(.03,.03,2.2,5),ir,a*1.15,1.1,b*1.15,g);for(let i=0;i<9;i++)put(new T.CylinderGeometry(.03,.03,2.2,5),ir,0,1.1,i/8*2.3-.0,d);d.position.set(1.15,0,-1.15);g.add(d);bx(g,2.5,.12,2.5,dk,0,2.24,0);bx(g,2.5,.12,2.5,dk,0,.03,0);W.cage.push({x,z,g,d,s:box(x,z,g.rotation.y,-1.25,1.25,-1.25,1.25,H(x,z)-1,H(x,z)+2.3)})};cage(cx-19,cz-9);
  for(const q of[-1,1])flag(cx+q*5.2,gz+5,0);flag(cx-8,cz-20,0);flag(cx+10,cz-21,0)}
 /* the den */
 [[118,-56],[131,-57],[134,-44],[121,-60]].forEach(([x,z],i)=>{const g=grp(x,z,i*1.7);for(let k=0;k<6;k++){const o=cyl(g,.05,.07,.8+rs(k+x)*.7,X.bone,rs(k)*1.6-.8,.1,rs(k+4)*1.6-.8,5,PI/2+rs(k+2)*.3,rs(k+9)*3)}});at('log',119,-44,{ry:.8,sc:1.4});
 /* fires that Rangers can light */
 W.FIRE=[['camp','The Rangers\' camp',20,150],['wood','The wreck road',37,86],['vil','Holloford green',6,10],['lake','The frozen lake',-66,88],['bar','The barrow road',-72,-17],['den','The east rocks',104,-24],['wat','Below the Old Watch',27,-56],['ice','The warm mountain',-72,-112]];W.fires=W.FIRE.map(([id,n,x,z])=>{fire(x,z);const t=THINGS.pop();return{id,n,x,z,y:H(x,z),th:t,l:X.FIRES.at(-1)}});
 /* wind to ride */
 for(const[x,z,top]of[[-70,-96,17],[60,-60,15],[84,20,14],[-30,100,14],[100,60,14]])X.DRAFTS.push({x,z,r:2.1,y:H(x,z),top:H(x,z)+top});
 /* things to forage: mint for the mercy, berries and mushrooms for the road */
 const pk=(k,n,s)=>{for(let i=0,c=0;i<400&&c<n;i++){const a=rs(i+s)*PI*2,d=20+sqrt(rs(i+s+.5))*(RAD-40),x=cos(a)*d,z=sin(a)*d;if(!clear(x,z,-1)||abs(H(x+1,z)-H(x-1,z))>1)continue;c++;pick(k,x,z)}};pk('berry',26,3.1);pk('mint',22,71.7);pk('shroom',14,130.3);[[24,24],[-24,30],[40,20],[-34,6],[60,12]].forEach(([x,z])=>pick('mint',x,z));
 W.step=(x,z,all)=>{W.ground(x,z,all);W.grass(x,z,all);if(all||hypot(x-(W.fx??1e9),z-(W.fz??0))>(PH?5:4)){W.fx=x;W.fz=z;for(const f of fields)fill(f,x,z)}};
 W.CU=CULLED;W.clear=clear;W.grp=grp;W.bx=bx;W.cyl=cyl;W.mats={wd,dk,up,ir,glow,stoneM};return W}
