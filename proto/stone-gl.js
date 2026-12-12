/* =====================================================================
   石の層 v3 の地形を GPU（WebGL2）で塗る（2026-12-13 カクつき対策）
   ---------------------------------------------------------------------
   cave-look.js の terrain() は画面のドットを1つずつ CPU で塗っていて、石の層でも
   スマホ相当で1回 12〜15ms かかっていた（1ドット約20ナノ秒で、JS としてはもう限界）。
   ここではそのうち「石の層 v3」の床・北の壁・横の壁の塗りを、同じ式のまま
   フラグメントシェーダーに移す。結果は readPixels で今までの buf に読み戻すので、
   後ろの処理（小物・水溜り・波紋・putImageData）は一切変えていない。

   GPU に渡さないもの（cave-look.js 側で今まで通り CPU で塗る）
     - 降りる穴のまわり、地形ハザード（砂礫・鉱毒）のあるマス、穴（PIT）のあるマス
   WebGL2 が無い・失敗したときは null を返し、呼ぶ側は今の CPU の塗りに戻る。
   式は cave-look.js の terrain() の該当行と1対1で対応させてある。片方を直したら、もう片方も直すこと。
   ===================================================================== */
(()=>{
'use strict';
const TW=4096;
const STAT={pack:0, upload:0, drawRead:0};   // 1次元の表を2次元のテクスチャに折り返す幅

const VS=`#version 300 es
in vec2 p; void main(){ gl_Position=vec4(p,0.,1.); }`;

const FS=`#version 300 es
precision highp float; precision highp int; precision highp usampler2D; precision highp sampler2D;
uniform usampler2D uA, uB, uCls, uQP;
uniform sampler2D uCool, uRay, uLV, uLut, uNoise, uTab, uCol;
uniform int uBw, uBh, uBx0, uBy0, uPW, uPH, uLampX, uLampY, uLR, uUseLut, uBlinded, uLSn, uWH, uNFl;
uniform int uTx0, uTy0, uQx0, uQy0, uBlackPx, uSkipBot;
uniform float uR2, uInvR, uIFac, uVisIn2, uBlindR2, uVisInR, uVisInv, uBlindClear, uBlindDark, uSabCyc, uLampH;
uniform vec4 uLS[16];
/* uTab（float の表）の中の位置 */
uniform int oFlIdx, oFlR, oFlG, oFlB, oFlMR, oFlMG, oFlMB, oAoF, oW0, oW1, oWnx0, oWny0, oWnz0, oWnx1, oWny1, oWnz1,
            oWBR, oWBG, oWBB, oWCK, oNwR, oNwG, oNwB, oSwR, oSwG, oSwB, oMS;
/* uCol（色の表）の中の位置 */
uniform int cFlLut, cVoid, cDeep, cCool;
out vec4 o;
const float BAY[16]=float[16](0.03125,0.53125,0.15625,0.65625,0.78125,0.28125,0.90625,0.40625,0.21875,0.71875,0.09375,0.59375,0.96875,0.46875,0.84375,0.34375);
const float PI=3.14159265358979;
float T(int i){ return texelFetch(uTab, ivec2(i&${TW-1}, i>>${Math.log2(TW)}), 0).r; }
vec3 COL(int i){ return floor(texelFetch(uCol, ivec2(i&${TW-1}, i>>${Math.log2(TW)}), 0).rgb*255.+.5); }
float NZ(int ch, int x, int y){ vec4 v=texelFetch(uNoise, ivec2(x&255, y&255), 0); return ch==0?v.r:ch==1?v.g:ch==2?v.b:v.a; }   // 0=NZ 1=NZS 2=NZB 3=NZR
float RAY(int a){ return texelFetch(uRay, ivec2(a,0), 0).r; }
float LV(int row, int i){ return texelFetch(uLV, ivec2(i,row), 0).r; }
/* ランタンからのずれ（整数ドット）→ 距離と角度の番号（cave-look.js の lightLut と同じ表） */
void lutDA(int dx, int dy, out float d, out int a){
  if(uUseLut==1 && dx>=-uLR && dx<=uLR && dy>=-uLR && dy<=uLR){ vec2 t=texelFetch(uLut, ivec2(dx+uLR, dy+uLR), 0).rg; d=t.r; a=int(t.g+.5); }
  else { d=sqrt(float(dx*dx+dy*dy)); a=int((atan(float(dy),float(dx))+PI)*uIFac)%720; }
}
vec4 outc(vec3 c){ return vec4(c/255., 1.); }
vec4 outRGB(float r, float g, float b){ return vec4(floor(clamp(vec3(r,g,b),0.,255.))/255., 1.); }
void main(){
  int bx=int(gl_FragCoord.x), by=int(gl_FragCoord.y);
  if(by<uBlackPx||by>=uSkipBot){ o=outc(COL(cVoid)); return; }
  int wx=uBx0+bx, wy=uBy0+by;
  if(wx<0||wy<0||wx>=uPW||wy>=uPH){ o=outc(COL(cVoid)); return; }
  uint cv2=texelFetch(uCls, ivec2((wx>>4)-uTx0, (wy>>4)-uTy0), 0).r;
  if((cv2&3u)==0u){ o=outc(COL(cVoid)); return; }
  float b=BAY[((wy&3)<<2)|(wx&3)];
  if((cv2&3u)==1u){
    uint qp=texelFetch(uQP, ivec2(((wx-8)>>4)-uQx0, ((wy-8)>>4)-uQy0), 0).r;
    float sv;
    if(qp==15u) sv=1.; else if(qp==0u) sv=0.;
    else { float X=(float((wx-8)&15)+.5)/16., Y=(float((wy-8)&15)+.5)/16.;
      float a_=float(qp&1u), b_=float((qp>>1)&1u), c_=float((qp>>2)&1u), d_=float((qp>>3)&1u);
      sv=(a_*(1.-X)+b_*X)*(1.-Y)+(c_*(1.-X)+d_*X)*Y+(NZ(2,wx,wy)-.5)*.35; }
    if(sv<.78){ if(sv<=.22||(sv-.22)/(.78-.22)<b){ o=outc(COL(cVoid)); return; } }
  }
  uvec4 A=texelFetch(uA, ivec2(wx,wy), 0), B=texelFetch(uB, ivec2(wx,wy), 0);
  int code=int(A.r), rock=int(A.g), sND=int(A.b), sTD=int(A.a), sSD=int(B.r), aoKey=int(B.g);
  float nxv=float(int(B.b)-128), nyv=float(int(B.a)-128);
  int c=rock!=0?0:code;
  int dx=wx-uLampX, dy=wy-uLampY; float fd2=float(dx*dx+dy*dy);
  /* 蛍石・商人の角灯 */
  float sl=0.;
  for(int li=0;li<16;li++){ if(li>=uLSn) break; vec4 L=uLS[li]; float ex=float(wx)-L.x, ey=float(wy)-L.y, e2=ex*ex+ey*ey;
    if(e2<L.z*L.z){ float q=1.-sqrt(e2)/L.z, v=q*q*(3.-2.*q)*L.w; if(v>sl) sl=v; } }
  /* 視界の輪の外は闇 */
  if(fd2>uVisIn2 && sl<.04+b*.1){ if(fd2>=uBlindR2||(sqrt(fd2)-uVisInR)*uVisInv>b){ o=outc(COL(cVoid)); return; } }
  float Lv=0., fc=1.;
  if(fd2<uR2&&c<5){ float d; int a; lutDA(dx,dy,d,a);
    float rl=RAY(a); int qi=int(d*uInvR*1023.);
    if(c==0){ if(d<=rl) Lv=LV(0,qi); }
    else if(d<=rl+float(c)+.5){ Lv=LV(1,qi); fc=max(0.,-(nxv*float(dx)+nyv*float(dy))/(127.*(d==0.?1.:d))); } }
  if(sl>Lv){ Lv=sl; fc=1.; }
  if(uBlinded==1&&Lv>0.){ float dt_=sqrt(fd2)/16.; if(dt_>uBlindClear){ float q_=max(0.,1.-(dt_-uBlindClear)/(uBlindDark-uBlindClear)); Lv*=q_*q_; } }
  float Cv=texelFetch(uCool, ivec2(bx,by), 0).r;
  if(c==0){
    /* ---- 床 ---- */
    if(Cv>Lv*.9&&Cv>.02){ int lv=int(floor(min(1.,Cv)*5.+b)); if(lv>0){ o=outc(COL(cCool+min(4,lv-1))); return; } }
    int pIdx=int(T(oFlIdx+(((wy&255)<<8)|(wx&255))));
    int qi=int(floor(Lv*11.+(b-.5)*.7)); qi=clamp(qi,0,11);
    float m=qi<8?NZ(1,(wx>>1)+90,(wy>>1)+50):0.;
    if(uSabCyc==1.&&Cv<=.02&&m<=.48){ o=outc(COL(cFlLut+(aoKey*12+qi)*uNFl+pIdx)); return; }
    float ao=T(oAoF+aoKey)*uSabCyc;
    float r=T(oFlR+pIdx)*T(oFlMR+qi)*ao, g=T(oFlG+pIdx)*T(oFlMG+qi)*ao, bl=T(oFlB+pIdx)*T(oFlMB+qi)*ao;
    if(m>.48){ float qL=float(qi)*0.0909090909, mf=(m-.48)*1.5; if(mf>.45) mf=.45; mf*=(1.-qL*1.35);
      if(mf>.02){ float om=1.-mf, ms=mf*uSabCyc; r=r*om+24.*ms; g=g*om+44.*ms; bl=bl*om+72.*ms; } }
    if(Cv>.02){ float cf=Cv<1.?Cv:1.; r+=48.*cf; g+=96.*cf; bl+=138.*cf; }
    o=outRGB(r,g,bl); return;
  }
  /* ---- 北の壁（岩の帯） ---- */
  int dyFloor=sND;
  if(dyFloor>0){
    int dyTop=sTD, gy=wy+dyFloor;
    int wallThick=dyTop>0?(dyFloor+dyTop-1):uWH;
    int use1=(wx>>8)&1, row;
    if(wallThick<uWH&&wallThick>=6){ float frac=1.-float(dyFloor-1)/float(wallThick-1); row=int(frac*float(uWH-1)+.5); row=clamp(row,0,uWH-1); }
    else row=uWH-dyFloor;
    int idx=0, si=0;
    if(row>=0&&row<uWH){ si=(row<<8)|(wx&255); idx=int(T((use1==1?oW1:oW0)+si)); }
    if(idx>0){
      float wnx=T((use1==1?oWnx1:oWnx0)+si), wny=T((use1==1?oWny1:oWny0)+si), wnz=T((use1==1?oWnz1:oWnz0)+si);
      int gdx=wx-uLampX, gdy=gy-uLampY; float gd2=float(gdx*gdx+gdy*gdy);
      float dirLamp=0.;
      if(gd2<uR2){ float gd; int ga; lutDA(gdx,gdy,gd,ga);
        if(gd<=RAY(ga)+10.){
          float baseLamp=LV(0,int(gd*uInvR*1023.));
          float lx=-float(gdx), ly=-float(gdy)*0.85, lz=uLampH-float(dyFloor)*0.55; if(lz<6.) lz=6.;
          float ll=sqrt(lx*lx+ly*ly+lz*lz); if(ll==0.) ll=1.;
          float lyPos=ly>4.?ly:4.;
          float dot0=(wnx*lx+wny*(-lz*0.55+ly*0.35)+wnz*(lyPos*0.65+lz*0.75))/ll;
          dirLamp=baseLamp*(0.28+1.16*(dot0>0.?dot0:0.)); } }
      float stoneDir=0.;
      for(int li=0;li<16;li++){ if(li>=uLSn) break; vec4 L=uLS[li]; float ex=float(wx)-L.x, ey=float(gy)-L.y, e2=ex*ex+ey*ey;
        if(e2<L.z*L.z){ float q=1.-sqrt(e2)/L.z, v=q*q*(3.-2.*q)*L.w; float ll=sqrt(e2+196.); if(ll==0.) ll=1.;
          float sdot0=(wnx*(-ex)+wnz*14.)/ll; float sv=v*(0.35+0.95*(sdot0>0.25?sdot0:0.25)); if(sv>stoneDir) stoneDir=sv; } }
      float totalL=dirLamp>stoneDir?dirLamp:stoneDir;
      if(uBlinded==1&&totalL>0.){ float dt_=sqrt(gd2)/16.; if(dt_>uBlindClear){ float q_=max(0.,1.-(dt_-uBlindClear)/(uBlindDark-uBlindClear)); totalL*=q_*q_; } }
      int qi=int(floor(totalL*8.+(b-.5)*.16)); qi=clamp(qi,0,10);
      float vGrad=row<2?1.10:(row>uWH-3?0.78:1.0);
      float thinRim=dyTop==1?1.24:(dyTop==2?1.08:1.0);
      float mul=vGrad*thinRim*uSabCyc;
      float r=T(oWBR+idx)*T(oNwR+qi)*mul, g=T(oWBG+idx)*T(oNwG+qi)*mul, bl=T(oWBB+idx)*T(oNwB+qi)*mul;
      if(Cv>.02){ float cf=(Cv<1.?Cv:1.)*(0.65+0.55*wnz)*T(oWCK+idx); r+=44.*cf; g+=98.*cf; bl+=145.*cf; }
      o=outRGB(r,g,bl); return;
    }
    o=outc(COL(cVoid)); return;
  }
  /* ---- 左右の壁・南の壁 ---- */
  int sideDepth=c<5?c:((sSD>0&&sSD<=8)?sSD:99);
  if(sideDepth<=8){
    bool isSouth=(c<5&&nyv<-55.)||(sTD>0&&sTD<=5);
    float macro=NZ(1,(wx>>1)+47,(wy>>1)+19), med=NZ(2,wx,wy);
    float maxW=isSouth?(2.6+macro*2.2):(3.0+macro*4.4+(med-0.5)*1.2);
    if(float(sideDepth)<=maxW){
      float fine=NZ(0,wx*2,wy*2);
      float bxBlock=T(oMS+(int((float(wy)*0.16+macro*5.0)*162.97466)&1023))*T(oMS+((int((float(wx)*0.16+med*4.4)*162.97466)+256)&1023));
      bool crevice=(bxBlock>-0.13&&bxBlock<0.13)||(sideDepth>1&&fine<0.24);
      float tDepth=float(sideDepth-1)/(maxW>1.?maxW:1.);
      float sLv=Lv;
      if(sLv<=0.&&fd2<uR2){ float gd; int ga; lutDA(dx,dy,gd,ga); if(gd<=RAY(ga)+float(sideDepth)+2.) sLv=LV(1,int(gd*uInvR*1023.)); }
      if(sl>sLv) sLv=sl;
      int qi=int(floor(sLv*8.+(b-.5)*.16)); qi=clamp(qi,0,8);
      int sIdx;
      if(crevice) sIdx=1;
      else if(isSouth) sIdx=sideDepth==1?(fine>0.45?5:4):(tDepth<0.55?2:1);
      else { if(sideDepth==1) sIdx=fine>0.52?6:5; else if(tDepth<0.38) sIdx=med>0.52?4:3; else if(tDepth<0.72) sIdx=med>0.48?3:2; else sIdx=2; }
      float f0=0.75-tDepth*0.4;
      float faceLit=0.34+0.66*(c<5?fc:(f0>0.25?f0:0.25));
      float lum=(0.40+float(qi)*0.1225*faceLit)*uSabCyc;
      float r=T(oWBR+sIdx)*lum*T(oSwR+qi), g=T(oWBG+sIdx)*lum*T(oSwG+qi), bl=T(oWBB+sIdx)*lum*T(oSwB+qi);
      if(Cv>.02){ float cf=(Cv<1.?Cv:1.)*(1.-tDepth*0.6)*T(oWCK+sIdx); r+=40.*cf; g+=88.*cf; bl+=130.*cf; }
      o=outRGB(r,g,bl); return;
    }
  }
  o=outc(COL(cDeep+(NZ(2,wx,wy)>0.70?1:0)));
}`;

function create(){
  let cv, gl;
  try{
    cv=document.createElement('canvas'); cv.width=cv.height=1;
    gl=cv.getContext('webgl2',{antialias:false,depth:false,stencil:false,alpha:false,preserveDrawingBuffer:false,powerPreference:'low-power'});
  }catch(_){ return null; }
  if(!gl) return null;
  const sh=(t,s)=>{ const o=gl.createShader(t); gl.shaderSource(o,s); gl.compileShader(o); if(!gl.getShaderParameter(o,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
  let prog;
  try{
    prog=gl.createProgram(); gl.attachShader(prog,sh(gl.VERTEX_SHADER,VS)); gl.attachShader(prog,sh(gl.FRAGMENT_SHADER,FS)); gl.linkProgram(prog);
    if(!gl.getProgramParameter(prog,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  }catch(err){ console.warn('stone-gl: シェーダーを作れなかった', err); return null; }
  gl.useProgram(prog);
  const vb=gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,vb); gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
  const pl=gl.getAttribLocation(prog,'p'); gl.enableVertexAttribArray(pl); gl.vertexAttribPointer(pl,2,gl.FLOAT,false,0,0);
  const U={}; const n=gl.getProgramParameter(prog,gl.ACTIVE_UNIFORMS);
  for(let i=0;i<n;i++){ const a=gl.getActiveUniform(prog,i); U[a.name.replace('[0]','')]=gl.getUniformLocation(prog,a.name); }
  gl.pixelStorei(gl.UNPACK_ALIGNMENT,1); gl.pixelStorei(gl.PACK_ALIGNMENT,4);
  const units=['uA','uB','uCls','uQP','uCool','uRay','uLV','uLut','uNoise','uTab','uCol'];
  const tex={};
  units.forEach((k,i)=>{ const t=gl.createTexture(); gl.activeTexture(gl.TEXTURE0+i); gl.bindTexture(gl.TEXTURE_2D,t);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    tex[k]={t,unit:i,w:0,h:0}; gl.uniform1i(U[k],i); });
  /* 同じ大きさなら texSubImage で中身だけ差し替える */
  function up(k, w, h, ifmt, fmt, type, data){
    const T=tex[k]; gl.activeTexture(gl.TEXTURE0+T.unit); gl.bindTexture(gl.TEXTURE_2D,T.t);
    if(T.w!==w||T.h!==h||T.f!==ifmt){ gl.texImage2D(gl.TEXTURE_2D,0,ifmt,w,h,0,fmt,type,data); T.w=w; T.h=h; T.f=ifmt; }
    else gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,w,h,fmt,type,data);
  }
  const fbo=gl.createFramebuffer(), rb=gl.createRenderbuffer(); let fw=0, fh=0;
  let staticKey=null, lutKey=null;
  let packA=null, packB=null, worldKey=null, worldW=0, worldH=0, worldVer=-1, worldRk=null, worldNd=null;
  const maxTex=gl.getParameter(gl.MAX_TEXTURE_SIZE), MARGIN=160;

  /* 1次元の表を TW 幅の2次元に詰める（float） */
  function packTab(list){
    const off={}; let n=0; for(const [k,a] of list){ off[k]=n; n+=a.length; }
    const h=Math.max(1,Math.ceil(n/TW)), o=new Float32Array(TW*h);
    for(const [k,a] of list) o.set(a,off[k]);
    return {off,h,data:o};
  }
  function packCol(list){   // 色（0xAABBGGRR の Uint32）
    const off={}; let n=0; for(const [k,a] of list){ off[k]=n; n+=a.length; }
    const h=Math.max(1,Math.ceil(n/TW)), o=new Uint32Array(TW*h);
    for(const [k,a] of list) o.set(a,off[k]);
    return {off,h,data:new Uint8Array(o.buffer)};
  }
  function setStatic(S, P){
    /* SAB の表・ノイズ・明るさの表・色。中身は層に入ってから変わらない。 */
    const tab=packTab([['FlIdx',S.flIdx],['FlR',S.flR],['FlG',S.flG],['FlB',S.flB],['FlMR',S.flMulR],['FlMG',S.flMulG],['FlMB',S.flMulB],['AoF',S.aoFloat],
      ['W0',S.w0],['W1',S.w1],['Wnx0',S.wnx0],['Wny0',S.wny0],['Wnz0',S.wnz0],['Wnx1',S.wnx1],['Wny1',S.wny1],['Wnz1',S.wnz1],
      ['WBR',S.wBaseR],['WBG',S.wBaseG],['WBB',S.wBaseB],['WCK',S.wCrevKeep],['NwR',S.nwMulR],['NwG',S.nwMulG],['NwB',S.nwMulB],
      ['SwR',S.swTr],['SwG',S.swTg],['SwB',S.swTb],['MS',P.MS]]);
    up('uTab',TW,tab.h,gl.R32F,gl.RED,gl.FLOAT,tab.data);
    for(const k in tab.off) gl.uniform1i(U['o'+k],tab.off[k]);
    const col=packCol([['FlLut',S.flLut],['Void',new Uint32Array([P.VOID])],['Deep',Uint32Array.from(P.deep)],['Cool',Uint32Array.from(P.coolPal)]]);
    up('uCol',TW,col.h,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,col.data);
    for(const k in col.off) gl.uniform1i(U['c'+k],col.off[k]);
    const nz=new Float32Array(65536*4); for(let i=0;i<65536;i++){ nz[i*4]=P.NZ[i]; nz[i*4+1]=P.NZS[i]; nz[i*4+2]=P.NZB[i]; nz[i*4+3]=P.NZR[i]; }
    up('uNoise',256,256,gl.RGBA32F,gl.RGBA,gl.FLOAT,nz);
    const lv=new Float32Array(1025*2); lv.set(P.LV0,0); lv.set(P.LV1,1025);
    up('uLV',1025,2,gl.R32F,gl.RED,gl.FLOAT,lv);
    gl.uniform1i(U.uNFl,S.nFl); gl.uniform1i(U.uWH,S.WH);
  }

  return {
    /* p: cave-look.js の terrain() が今のコマについて持っている値。成功したら true（buf は塗り終わっている） */
    render(p){
      const {G,S,bw,bh,bx0,by0}=p; const t0=performance.now();
      if(staticKey!==p.staticKey){ setStatic(S,p); staticKey=p.staticKey; }
      if(lutKey!==p.lutR){ const w=p.lutR*2+1, a=new Float32Array(w*w*2); for(let i=0;i<w*w;i++){ a[i*2]=p.lutD[i]; a[i*2+1]=p.lutA[i]; }
        up('uLut',w,w,gl.RG32F,gl.RG,gl.FLOAT,a); lutKey=p.lutR; }
      /* 画面ぶんの窓：世界の表（遅れて埋まる）から毎回切り出す */
      const N=bw*bh;
      /* 地形の表（世界の大きさ）は GPU に置いたままにして、変わった所だけ送り直す。
         表が変わるのは G.ver が上がったとき（塊を作った・岩を置いた）だけで、変わる所は今の画面のまわりに限られる
         （ensure・SAB.ensureCache は画面とランタンの届く範囲しか作らない）。そこで ver が変わったら、
         画面のまわり MARGIN ドットの四角だけ詰め直して texSubImage する。階が変わったら全部作り直す。 */
      const {code,nx,ny,PW,PH}=G, rk=G.sabRock, nd=G.sabND, td=G.sabTD, sd=G.sabSD, ao=G.sabAO;
      if(!rk||!nd||!td||!sd||!ao) return false;     // 石の層の表がまだ無い（CPU で塗る）
      if(PW>maxTex||PH>maxTex) return false;
      const fresh=worldKey!==G.f||worldW!==PW||worldH!==PH;
      if(fresh||worldVer!==G.ver||worldRk!==rk||worldNd!==nd){
        let x0=0, y0=0, x1=PW, y1=PH;
        if(!fresh){ x0=Math.max(0,bx0-MARGIN); y0=Math.max(0,by0-MARGIN); x1=Math.min(PW,bx0+bw+MARGIN); y1=Math.min(PH,by0+bh+MARGIN); }
        const w=x1-x0, h=y1-y0;
        if(w>0&&h>0){
          if(!packA||packA.length<w*h){ packA=new Uint32Array(w*h); packB=new Uint32Array(w*h); }
          for(let y=0;y<h;y++){ const r0=(y0+y)*PW+x0, o=y*w;
            for(let x=0;x<w;x++){ const i=r0+x;
              packA[o+x]=(code[i]|(rk[i]<<8)|(nd[i]<<16)|(td[i]<<24))>>>0;
              packB[o+x]=(sd[i]|(ao[i]<<8)|(((nx[i]+128)&255)<<16)|(((ny[i]+128)&255)<<24))>>>0; } }
          const vA=new Uint8Array(packA.buffer,0,w*h*4), vB=new Uint8Array(packB.buffer,0,w*h*4);
          for(const [k,v] of [['uA',vA],['uB',vB]]){ const T=tex[k]; gl.activeTexture(gl.TEXTURE0+T.unit); gl.bindTexture(gl.TEXTURE_2D,T.t);
            if(fresh){ gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8UI,PW,PH,0,gl.RGBA_INTEGER,gl.UNSIGNED_BYTE,v); T.w=PW; T.h=PH; T.f=gl.RGBA8UI; }
            else gl.texSubImage2D(gl.TEXTURE_2D,0,x0,y0,w,h,gl.RGBA_INTEGER,gl.UNSIGNED_BYTE,v); }
          STAT.packed=(STAT.packed||0)+w*h;
        }
        worldKey=G.f; worldW=PW; worldH=PH; worldVer=G.ver; worldRk=rk; worldNd=nd;
      }
      const t1=performance.now();
      up('uCool',bw,bh,gl.R32F,gl.RED,gl.FLOAT,p.cool.subarray(0,N));
      up('uCls',p.txn,p.tyn,gl.R8UI,gl.RED_INTEGER,gl.UNSIGNED_BYTE,p.cls.subarray(0,p.txn*p.tyn));
      up('uQP',p.qxn,p.qyn,gl.R8UI,gl.RED_INTEGER,gl.UNSIGNED_BYTE,p.qpat.subarray(0,p.qxn*p.qyn));
      up('uRay',720,1,gl.R32F,gl.RED,gl.FLOAT,p.ray);
      const i1=(k,v)=>gl.uniform1i(U[k],v), f1=(k,v)=>gl.uniform1f(U[k],v);
      i1('uBw',bw); i1('uBh',bh); i1('uBx0',bx0); i1('uBy0',by0); i1('uPW',PW); i1('uPH',PH); i1('uLampX',p.lampX); i1('uLampY',p.lampY);
      i1('uLR',p.lutR); i1('uUseLut',p.useLut?1:0); i1('uBlinded',p.blinded?1:0); i1('uTx0',p.tx0); i1('uTy0',p.ty0); i1('uQx0',p.qx0); i1('uQy0',p.qy0);
      i1('uBlackPx',p.blackPx); i1('uSkipBot',p.skipBot);
      f1('uR2',p.R2); f1('uInvR',p.invR); f1('uIFac',p.iFac); f1('uVisIn2',p.visIn2); f1('uBlindR2',p.blindR2); f1('uVisInR',p.visInR); f1('uVisInv',p.visInv);
      f1('uBlindClear',p.blindClear); f1('uBlindDark',p.blindDark); f1('uSabCyc',p.sabCyc); f1('uLampH',p.lampH);
      const ls=new Float32Array(64), nL=Math.min(16,p.LSx.length); for(let i=0;i<nL;i++){ ls[i*4]=p.LSx[i]; ls[i*4+1]=p.LSy[i]; ls[i*4+2]=p.LSr[i]; ls[i*4+3]=p.LSi[i]; }
      gl.uniform4fv(U.uLS,ls); i1('uLSn',nL);
      if(fw!==bw||fh!==bh){ gl.bindRenderbuffer(gl.RENDERBUFFER,rb); gl.renderbufferStorage(gl.RENDERBUFFER,gl.RGBA8,bw,bh);
        gl.bindFramebuffer(gl.FRAMEBUFFER,fbo); gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.RENDERBUFFER,rb); fw=bw; fh=bh; }
      gl.bindFramebuffer(gl.FRAMEBUFFER,fbo); gl.viewport(0,0,bw,bh);
      const t2=performance.now();
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      gl.readPixels(0,0,bw,bh,gl.RGBA,gl.UNSIGNED_BYTE,p.out);
      const t3=performance.now(); STAT.pack=t1-t0; STAT.upload=t2-t1; STAT.drawRead=t3-t2;   // 端末で測るとき用（STONE_GL.stat）
      return !gl.isContextLost();
    },
    lost(){ return gl.isContextLost(); }
  };
}
window.STONE_GL={create, stat:STAT};
})();
