/* lowmem.js: low-memory mode for Unity WebGL pages.
   Load it before the engine loader and before createUnityInstance runs: it wraps AudioContext and the WebGL
   texture calls, so it has to be in place first. Then read the result:
     LowMem.on      true when the mode is on
     LowMem.scale   0.75 when on, 1 when off: pass it as devicePixelRatio to createUnityInstance
     LowMem.set(v)  keep the choice for this page and reload
   The address can force it: ?lowmem=1 (on) or ?lowmem=0 (off). Otherwise iPhones and iPads, and devices
   reporting 4 GB of memory or less, get it on. The choice is kept in localStorage per page path.
   The list of crash markers in set() holds the names each game page uses (sessionStorage keys); add your own. */
/* LowMem: on a low-memory device the browser closes a page that holds too much. gl-lowmem
   Two settings: maximum small mode and normal. The switch on the loading screen picks one and keeps it
   for this game. The address can pick one for a visit: ?lowmem=1 is maximum small mode, ?lowmem=0 is
   normal. Otherwise low-memory devices (Apple mobile devices, or 4 GB of memory or less) get maximum small mode.
   Maximum small mode:
   - Pictures: these games ship textures as DXT, which many devices cannot read, so the engine would
     unpack each one to 4 times its size. Where the device reads ASTC, DXT is converted to ASTC as it
     loads and stays compressed. Textures from 1024 px up are also made smaller (half size, or less for
     the largest), so none is bigger than 1024 px.
   - Screen: the game draws at 75% of the page's size and the browser scales it up, so each frame is
     less work and the full-screen buffers are smaller.
   - Sound: every clip is unpacked to raw samples; here at 24 kHz and in mono. */
var LowMem=(function(){
  'use strict';
  var q=location.search,ua=navigator.userAgent;
  try{localStorage.removeItem('gl-lowmem:'+location.pathname);localStorage.removeItem('gl-lowmem:'+location.pathname+':open');}catch(e){}
  var ios=/iP(hone|ad|od)/.test(ua)||(/Macintosh/.test(ua)&&(navigator.maxTouchPoints||0)>1);
  /* screens of the models with 2 to 3 GB: 768x1024 (mini 4 and 5, Air 2, 5th and 6th generation), 810x1080 (7th to 9th), 834x1112 (Air 3) */
  var sw=Math.min(screen.width,screen.height),sl=Math.max(screen.width,screen.height);
  var tight=ios&&((sw===768&&sl===1024)||(sw===810&&sl===1080)||(sw===834&&sl===1112));
  var small=ios||!!(navigator.deviceMemory&&navigator.deviceMemory<=4);
  var KEY='gl-lowmem-mode:'+location.pathname,saved=null;
  try{saved=localStorage.getItem(KEY);}catch(e){}
  var m=/[?&]lowmem(?:=([01]))?(?:&|$)/.exec(q);
  var on=m?m[1]!=='0':saved==='1'?true:saved==='0'?false:small;
  var source=m?'address':(saved==='1'||saved==='0')?'saved':'device';
  /* the switch on the loading screen: keep the choice for this game and start again (saved parts of the download are kept) */
  function set(v){
    try{localStorage.setItem(KEY,v?'1':'0');}catch(e){}
    try{['pl_eng','hk_eng','silk_eng'].forEach(function(k){sessionStorage.removeItem(k);});}catch(e){}
    var u=location.href;try{var x=new URL(u);x.searchParams.delete('lowmem');u=x.href;}catch(e){}
    if(u===location.href)location.reload();else location.replace(u);
  }
  if(!on)return {on:false,tight:tight,auto:small,source:source,set:set,scale:1};
  var RATE=24000,MIN=1024,SCALE=0.75;
  var state={on:true,tight:tight,auto:small,source:source,set:set,rate:RATE,maxTexture:MIN,scale:SCALE,astc:false,converted:0,ms:0};

  try{
    var AC=window.AudioContext||window.webkitAudioContext;
    if(AC&&!AC.__gl){
      var W=function(o){
        var opt={},k;if(o&&typeof o==='object')for(k in o)opt[k]=o[k];
        if(!opt.sampleRate)opt.sampleRate=RATE;
        try{return new AC(opt);}catch(e){return o?new AC(o):new AC();}
      };
      W.prototype=AC.prototype;W.__gl=1;
      window.AudioContext=W;if(window.webkitAudioContext)window.webkitAudioContext=W;
    }
    var AP=(window.BaseAudioContext||AC||{}).prototype,od=AP&&AP.decodeAudioData;
    if(od&&!od.__gl){
      AP.decodeAudioData=function(buf,ok,bad){
        var ctx=this,out=null;
        function mono(b){
          if(out)return out;
          if(!b||b.numberOfChannels!==2)return out=b;
          try{
            var n=b.length,mb=ctx.createBuffer(1,n,b.sampleRate),o=mb.getChannelData(0),l=b.getChannelData(0),r=b.getChannelData(1);
            for(var i=0;i<n;i++)o[i]=(l[i]+r[i])*0.5;
            return out=mb;
          }catch(e){return out=b;}
        }
        var res=od.call(this,buf,typeof ok==='function'?function(b){return ok.call(this,mono(b));}:undefined,bad);
        return res&&typeof res.then==='function'?res.then(mono):res;
      };
      AP.decodeAudioData.__gl=1;
    }
  }catch(e){}

  /* DXT (BC1/BC2/BC3) -> ASTC 4x4 converter, and a small RGBA -> ASTC 4x4 encoder. gl-astc
     ASTC 4x4 blocks line up one to one with DXT blocks, so most blocks are repacked directly:
     - colour only (DXT1, or DXT3/5 with even alpha): RGB or RGBA endpoints at 8 bits, 2-bit weights (exact)
     - one colour with changing alpha: RGBA endpoints, 3-bit weights (exact up to endpoint rounding)
     - colour and alpha both changing: two weight planes (alpha kept at 4 levels per block)
     Other blocks (DXT1 with a see-through texel, DXT5 alpha with explicit 0/255) and scaled-down
     pictures go through the encoder. Only single-partition LDR modes are used. */
  var ASTC=(function(){
    'use strict';
    /* ---- integer sequence encoding (trits) ---- */
    function tritDec(T){
      var C,t0,t1,t2,t3,t4;
      if(((T>>2)&7)===7){C=(((T>>5)&7)<<2)|(T&3);t4=2;t3=2;}
      else{C=T&31;if(((T>>5)&3)===3){t4=2;t3=(T>>7)&1;}else{t4=(T>>7)&1;t3=(T>>5)&3;}}
      if((C&3)===3){t2=2;t1=(C>>4)&1;t0=(((C>>3)&1)<<1)|(((C>>2)&1)&(((C>>3)&1)^1));}
      else if(((C>>2)&3)===3){t2=2;t1=2;t0=C&3;}
      else{t2=(C>>4)&1;t1=(C>>2)&3;t0=(((C>>1)&1)<<1)|((C&1)&(((C>>1)&1)^1));}
      return t0+3*t1+9*t2+27*t3+81*t4;
    }
    var TENC=new Uint8Array(243),tseen=new Uint8Array(243),T,k;
    for(T=0;T<256;T++){k=tritDec(T);if(!tseen[k]){tseen[k]=1;TENC[k]=T;}}
    var TCH=[2,2,1,2,1];                       /* T bits that follow each of the 5 values */

    /* ---- endpoint unquantisation (trit ranges) and nearest-code tables ---- */
    function unqTrit(n,Cm,Bf){
      var out=new Uint8Array(3<<n),t,m,A,B,v;
      for(t=0;t<3;t++)for(m=0;m<(1<<n);m++){A=(m&1)?0x1FF:0;B=Bf(m);v=(t*Cm+B)^A;out[(t<<n)|m]=(A&0x80)|(v>>2);}
      return out;
    }
    function nearest(U){
      var N=new Uint8Array(256),v,q,b,d;
      for(v=0;v<256;v++){b=0;d=999;for(q=0;q<U.length;q++){var e=Math.abs(U[q]-v);if(e<d){d=e;b=q;}}N[v]=b;}
      return N;
    }
    var U48=unqTrit(4,22,function(m){var x=(m>>1)&7;return (x<<6)|x;});
    var U192=unqTrit(6,5,function(m){var x=(m>>1)&31;return (x<<4)|(x>>4);});
    var N48=nearest(U48),N192=nearest(U192);
    var U256=new Uint8Array(256),N256=new Uint8Array(256);for(k=0;k<256;k++){U256[k]=k;N256[k]=k;}
    var W4=[0,21,43,64],W8=[0,9,18,27,37,46,55,64];

    /* ---- block writer ---- */
    var B=new Uint8Array(16),REV8=new Uint8Array(256);
    for(k=0;k<256;k++){var r=0;for(T=0;T<8;T++)if(k&(1<<T))r|=128>>T;REV8[k]=r;}
    function bits(pos,n,v){
      while(n>0){var sh=pos&7,take=8-sh;if(take>n)take=n;B[pos>>3]|=(v&((1<<take)-1))<<sh;v>>>=take;pos+=take;n-=take;}
    }
    /* mode: block mode bits; cem; ev: endpoint codes (count ne); tn: low bits per code (0 = plain 8-bit);
       w: weights (count nw, wb bits each, already interleaved for two planes); ccs: -1 or channel */
    var EV=new Int32Array(8),WT=new Int32Array(32);
    function emit(out,o,mode,cem,ne,tn,nw,wb,ccs){
      B.fill(0);
      bits(0,11,mode);bits(13,4,cem);
      var p=17,i,j,c;
      if(!tn){for(i=0;i<ne;i++){bits(p,8,EV[i]);p+=8;}}
      else{
        for(i=0;i<ne;i+=5){
          c=Math.min(5,ne-i);var tt=0,mul=1;
          for(j=0;j<5;j++){if(j<c)tt+=(EV[i+j]>>tn)*mul;mul*=3;}
          var Tv=TENC[tt],tp=0;
          for(j=0;j<c;j++){bits(p,tn,EV[i+j]&((1<<tn)-1));p+=tn;bits(p,TCH[j],(Tv>>tp)&((1<<TCH[j])-1));p+=TCH[j];tp+=TCH[j];}
        }
      }
      var wtot=nw*wb;
      if(ccs>=0)bits(128-wtot-2,2,ccs);
      /* weights: a forward bit stream (at most 64 bits) written bit-reversed from the top of the block */
      var lo=0,hi=0,wp=0;
      for(i=0;i<nw;i++){var v=WT[i];if(wp<32){lo|=v<<wp;if(wp+wb>32)hi|=v>>>(32-wp);}else hi|=v<<(wp-32);wp+=wb;}
      B[15]|=REV8[lo&255];B[14]|=REV8[(lo>>>8)&255];B[13]|=REV8[(lo>>>16)&255];B[12]|=REV8[lo>>>24];
      B[11]|=REV8[hi&255];B[10]|=REV8[(hi>>>8)&255];B[9]|=REV8[(hi>>>16)&255];B[8]|=REV8[hi>>>24];
      for(i=0;i<16;i++)out[o+i]=B[i];
    }
    var M2=0x042,M3=0x053,DUAL=0x400;           /* 4x4 weights: 2-bit, 3-bit; dual plane flag */

    /* endpoints e0/e1 as 8-bit [r,g,b,a]; quantise with table N/U, avoid blue contraction by swapping */
    var Q0=new Int32Array(4),Q1=new Int32Array(4);
    function quant(e0,e1,N,U,na){
      var i,s0=0,s1=0;
      for(i=0;i<na;i++){Q0[i]=N[e0[i]];Q1[i]=N[e1[i]];}
      for(i=0;i<3;i++){s0+=U[Q0[i]];s1+=U[Q1[i]];}
      return s1>=s0;                              /* false: caller swaps ends and flips weights */
    }
    function putEnds(na,swap){
      for(var i=0;i<na;i++){EV[2*i]=swap?Q1[i]:Q0[i];EV[2*i+1]=swap?Q0[i]:Q1[i];}
    }

    /* ---- DXT block decode into px (16 x RGBA) ---- */
    var px=new Int32Array(64),pal=new Int32Array(16),apal=new Int32Array(8);
    var CI=new Int32Array(16),AI=new Int32Array(16);
    function col565(c,o){pal[o]=((c>>11)&31)*527+23>>6;pal[o+1]=((c>>5)&63)*259+33>>6;pal[o+2]=(c&31)*527+23>>6;pal[o+3]=255;}
    /* returns 4 = four-colour block, 3 = three-colour block; fills CI with colour indices */
    function decColor(s,o,force4,rgbOnly,fill){
      var c0=s[o]|(s[o+1]<<8),c1=s[o+2]|(s[o+3]<<8),i,four=force4||c0>c1;
      col565(c0,0);col565(c1,4);
      if(four){for(i=0;i<3;i++){pal[8+i]=(2*pal[i]+pal[4+i]+1)/3|0;pal[12+i]=(pal[i]+2*pal[4+i]+1)/3|0;}pal[11]=pal[15]=255;}
      else{for(i=0;i<3;i++){pal[8+i]=(pal[i]+pal[4+i]+1)>>1;pal[12+i]=0;}pal[11]=255;pal[15]=rgbOnly?255:0;}
      for(i=0;i<16;i++)CI[i]=(s[o+4+(i>>2)]>>((i&3)*2))&3;
      if(fill)fillC(true);
      return four?4:3;
    }
    /* colours (and DXT1 alpha) of the 16 texels from CI */
    function fillC(al){for(var i=0;i<16;i++){var x=4*CI[i];px[4*i]=pal[x];px[4*i+1]=pal[x+1];px[4*i+2]=pal[x+2];if(al)px[4*i+3]=pal[x+3];}}
    /* only the middle 2x2 texels (5, 6, 9, 10), for scaling down by 4 or more */
    function decMid(fmt,s,o){
      var co=fmt===1||fmt===2?o:o+8,c0=s[co]|(s[co+1]<<8),c1=s[co+2]|(s[co+3]<<8),four=fmt>=3||c0>c1,i,k,t,x;
      col565(c0,0);col565(c1,4);
      if(four){for(i=0;i<3;i++){pal[8+i]=(2*pal[i]+pal[4+i]+1)/3|0;pal[12+i]=(pal[i]+2*pal[4+i]+1)/3|0;}pal[11]=pal[15]=255;}
      else{for(i=0;i<3;i++){pal[8+i]=(pal[i]+pal[4+i]+1)>>1;pal[12+i]=0;}pal[11]=255;pal[15]=fmt===1?255:0;}
      for(k=0;k<4;k++){t=MID[k];x=4*((s[co+4+(t>>2)]>>((t&3)*2))&3);px[4*t]=pal[x];px[4*t+1]=pal[x+1];px[4*t+2]=pal[x+2];px[4*t+3]=pal[x+3];}
      if(fmt===3){for(k=0;k<4;k++){t=MID[k];px[4*t+3]=((s[o+(t>>1)]>>((t&1)*4))&15)*17;}}
      else if(fmt===5){
        var a0=s[o],a1=s[o+1];apal[0]=a0;apal[1]=a1;
        if(a0>a1){for(i=1;i<7;i++)apal[i+1]=((7-i)*a0+i*a1+3)/7|0;}
        else{for(i=1;i<5;i++)apal[i+1]=((5-i)*a0+i*a1+2)/5|0;apal[6]=0;apal[7]=255;}
        var lo=s[o+2]|(s[o+3]<<8)|(s[o+4]<<16),hi=s[o+5]|(s[o+6]<<8)|(s[o+7]<<16);
        px[23]=apal[(lo>>15)&7];px[27]=apal[(lo>>18)&7];px[39]=apal[(hi>>3)&7];px[43]=apal[(hi>>6)&7];
      }
    }
    var MID=[5,6,9,10];
    /* DXT5 alpha: returns 8 or 6 (levels mode); fills AI and px alpha */
    function decAlpha5(s,o){
      var a0=s[o],a1=s[o+1],i,eight=a0>a1;
      apal[0]=a0;apal[1]=a1;
      if(eight){for(i=1;i<7;i++)apal[i+1]=((7-i)*a0+i*a1+3)/7|0;}
      else{for(i=1;i<5;i++)apal[i+1]=((5-i)*a0+i*a1+2)/5|0;apal[6]=0;apal[7]=255;}
      var lo=s[o+2]|(s[o+3]<<8)|(s[o+4]<<16),hi=s[o+5]|(s[o+6]<<8)|(s[o+7]<<16);
      for(i=0;i<16;i++){var x=i<8?(lo>>(3*i))&7:(hi>>(3*(i-8)))&7;AI[i]=x;px[4*i+3]=apal[x];}
      return eight?8:6;
    }
    function decAlpha3(s,o){for(var i=0;i<16;i++){var v=(s[o+(i>>1)]>>((i&1)*4))&15;px[4*i+3]=v*17;}}

    /* ---- generic encoder for the 16 texels in px ---- */
    var E0=new Int32Array(4),E1=new Int32Array(4),AX=new Float64Array(4),MN=new Float64Array(4);
    /* principal axis of the texels (first nc channels) by a few power iterations; mean in MN */
    function axis(nc){
      var i,m0=0,m1=0,m2=0,m3=0;
      for(i=0;i<64;i+=4){m0+=px[i];m1+=px[i+1];m2+=px[i+2];m3+=px[i+3];}
      m0/=16;m1/=16;m2/=16;m3=nc>3?m3/16:0;MN[0]=m0;MN[1]=m1;MN[2]=m2;MN[3]=m3;
      var c00=0,c01=0,c02=0,c03=0,c11=0,c12=0,c13=0,c22=0,c23=0,c33=0;
      for(i=0;i<64;i+=4){var d0=px[i]-m0,d1=px[i+1]-m1,d2=px[i+2]-m2,d3=nc>3?px[i+3]-m3:0;
        c00+=d0*d0;c01+=d0*d1;c02+=d0*d2;c03+=d0*d3;c11+=d1*d1;c12+=d1*d2;c13+=d1*d3;c22+=d2*d2;c23+=d2*d3;c33+=d3*d3;}
      var v0=1,v1=1,v2=1,v3=nc>3?1:0;
      for(var it=0;it<4;it++){
        var n0=c00*v0+c01*v1+c02*v2+c03*v3,n1=c01*v0+c11*v1+c12*v2+c13*v3,n2=c02*v0+c12*v1+c22*v2+c23*v3,n3=c03*v0+c13*v1+c23*v2+c33*v3;
        var l=n0*n0+n1*n1+n2*n2+n3*n3;if(l<1e-9)break;l=1/Math.sqrt(l);v0=n0*l;v1=n1*l;v2=n2*l;v3=n3*l;
      }
      AX[0]=v0;AX[1]=v1;AX[2]=v2;AX[3]=v3;
    }
    /* endpoints along the axis through the mean, from the extreme projections */
    function ends(nc){
      var i,c,lo=1e9,hi=-1e9;
      for(i=0;i<16;i++){var t=0;for(c=0;c<nc;c++)t+=(px[4*i+c]-MN[c])*AX[c];if(t<lo)lo=t;if(t>hi)hi=t;}
      for(c=0;c<nc;c++){var a=MN[c]+AX[c]*lo,b=MN[c]+AX[c]*hi;E0[c]=a<0?0:a>255?255:Math.round(a);E1[c]=b<0?0:b>255?255:Math.round(b);}
    }
    var UE0=new Int32Array(4),UE1=new Int32Array(4);
    /* weights for channels [c0,c1) against unquantised ends; returns squared error */
    function fitW(U,swap,c0,c1,levels,Wv,plane,planes){
      var i,c,err=0,dd=0,n=levels-1;
      for(c=c0;c<c1;c++){UE0[c]=U[swap?Q1[c]:Q0[c]];UE1[c]=U[swap?Q0[c]:Q1[c]];var df=UE1[c]-UE0[c];dd+=df*df;}
      for(i=0;i<16;i++){
        var t=0;if(dd>0){for(c=c0;c<c1;c++)t+=(px[4*i+c]-UE0[c])*(UE1[c]-UE0[c]);t=t/dd;}
        var w=Math.round(t*n);if(w<0)w=0;else if(w>n)w=n;
        WT[i*planes+plane]=w;var wv=Wv[w];
        for(c=c0;c<c1;c++){var r=(UE0[c]*(64-wv)+UE1[c]*wv+32)>>6,e=r-px[4*i+c];err+=e*e;}
      }
      return err;
    }
    var EVD=new Int32Array(8),WD=new Int32Array(16);
    function encPx(out,o){
      var i,amin=255,amax=0;
      for(i=0;i<16;i++){var a=px[4*i+3];if(a<amin)amin=a;if(a>amax)amax=a;}
      if(amin===0&&amax>0){                       /* colour of invisible texels is free: use the mean of the visible ones */
        var sr=0,sg=0,sb=0,nv=0;
        for(i=0;i<16;i++)if(px[4*i+3]){sr+=px[4*i];sg+=px[4*i+1];sb+=px[4*i+2];nv++;}
        sr=Math.round(sr/nv);sg=Math.round(sg/nv);sb=Math.round(sb/nv);
        for(i=0;i<16;i++)if(!px[4*i+3]){px[4*i]=sr;px[4*i+1]=sg;px[4*i+2]=sb;}
      }
      if(amin===255){
        axis(3);ends(3);var ok=quant(E0,E1,N256,U256,3);
        fitW(U256,!ok,0,3,8,W8,0,1);putEnds(3,!ok);emit(out,o,M3,8,6,0,16,3,-1);return;
      }
      /* one plane RGBA, 3-bit weights */
      axis(4);ends(4);var ok1=quant(E0,E1,N192,U192,4);
      var e1=fitW(U192,!ok1,0,4,8,W8,0,1);putEnds(4,!ok1);
      if(amax===amin||e1<=576){emit(out,o,M3,12,8,6,16,3,-1);return;}
      for(i=0;i<8;i++)EVD[i]=EV[i];for(i=0;i<16;i++)WD[i]=WT[i];
      /* two planes: colour, alpha */
      axis(3);ends(3);alphaFit();var ok2=quant(E0,E1,N48,U48,4);
      var e2=fitW(U48,!ok2,0,3,4,W4,0,2)+fitW(U48,!ok2,3,4,4,W4,1,2);
      if(e2<e1){putEnds(4,!ok2);emit(out,o,M2|DUAL,12,8,4,32,2,3);return;}
      for(i=0;i<8;i++)EV[i]=EVD[i];for(i=0;i<16;i++)WT[i]=WD[i];
      emit(out,o,M3,12,8,6,16,3,-1);
    }

    /* alpha ends for a 4-level plane: start from min/max, then one least-squares pass on the chosen levels */
    function alphaFit(){
      var i,lo=255,hi=0;for(i=0;i<16;i++){var a=px[4*i+3];if(a<lo)lo=a;if(a>hi)hi=a;}
      E0[3]=lo;E1[3]=hi;if(hi-lo<6)return;
      var s00=0,s01=0,s11=0,b0=0,b1=0,r=hi-lo;
      for(i=0;i<16;i++){var a2=px[4*i+3],w=Math.round((a2-lo)*3/r)/3,u=1-w;s00+=u*u;s01+=u*w;s11+=w*w;b0+=u*a2;b1+=w*a2;}
      var det=s00*s11-s01*s01;if(Math.abs(det)<1e-6)return;
      var e0=(b0*s11-b1*s01)/det,e1=(b1*s00-b0*s01)/det;
      E0[3]=e0<0?0:e0>255?255:Math.round(e0);E1[3]=e1<0?0:e1>255?255:Math.round(e1);
    }
    /* ---- direct repacks ---- */
    var CMAP=[0,3,1,2];                         /* DXT colour index -> 2-bit weight */
    var AMAP=[0,7,1,2,3,4,5,6];                 /* DXT5 8-level alpha index -> 3-bit weight */
    var A4=[0,3,0,1,1,2,2,3];                   /* same, rounded to 4 levels: k/7 -> round(3k/7) */
    function ends565(){E0[0]=pal[0];E0[1]=pal[1];E0[2]=pal[2];E1[0]=pal[4];E1[1]=pal[5];E1[2]=pal[6];}
    function blockDXT(fmt,s,o,out,oo){
      var i,ok,co=fmt===1||fmt===2?o:o+8;
      var kind=decColor(s,co,fmt>=3,fmt===1,false);
      if(fmt===1||fmt===2){
        if(kind===4){ends565();ok=quant(E0,E1,N256,U256,3);for(i=0;i<16;i++){var w=CMAP[CI[i]];WT[i]=ok?w:3-w;}putEnds(3,!ok);emit(out,oo,M2,8,6,0,16,2,-1);return;}
        fillC(true);encPx(out,oo);return;
      }
      var amode=8,cst=true,ust=true;
      if(fmt===3)decAlpha3(s,o);else amode=decAlpha5(s,o);
      var a0=px[3];for(i=1;i<16;i++)if(px[4*i+3]!==a0){cst=false;break;}
      var c0i=CI[0];for(i=1;i<16;i++)if(CI[i]!==c0i){ust=false;break;}
      if(cst){                                   /* alpha even: colour repack, alpha as constant ends */
        ends565();
        if(a0===255){ok=quant(E0,E1,N256,U256,3);for(i=0;i<16;i++){var w1=CMAP[CI[i]];WT[i]=ok?w1:3-w1;}putEnds(3,!ok);emit(out,oo,M2,8,6,0,16,2,-1);return;}
        E0[3]=E1[3]=a0;ok=quant(E0,E1,N256,U256,4);for(i=0;i<16;i++){var w2=CMAP[CI[i]];WT[i]=ok?w2:3-w2;}putEnds(4,!ok);emit(out,oo,M2,12,8,0,16,2,-1);return;
      }
      if(fmt!==5||amode!==8){fillC(false);encPx(out,oo);return;}
      var a0v=s[o],a1v=s[o+1];
      if(ust){                                   /* one colour: alpha carries the weights */
        var x0=4*c0i;E0[0]=E1[0]=pal[x0];E0[1]=E1[1]=pal[x0+1];E0[2]=E1[2]=pal[x0+2];E0[3]=a0v;E1[3]=a1v;
        quant(E0,E1,N192,U192,4);for(i=0;i<16;i++)WT[i]=AMAP[AI[i]];putEnds(4,false);emit(out,oo,M3,12,8,6,16,3,-1);return;
      }
      /* colour plane: the DXT colour line as is; alpha plane: refit to the alpha values actually used */
      ends565();alphaFit();ok=quant(E0,E1,N48,U48,4);
      for(i=0;i<16;i++){var wc=CMAP[CI[i]];WT[2*i]=ok?wc:3-wc;}
      fitW(U48,!ok,3,4,4,W4,1,2);
      putEnds(4,!ok);emit(out,oo,M2|DUAL,12,8,4,32,2,3);
    }

    /* fmt: 1 DXT1 RGB, 2 DXT1 RGBA, 3 DXT3, 5 DXT5. src from byte offset so. Returns bytes written. */
    function fromDXT(fmt,src,so,w,h,out,oo){
      var bw=(w+3)>>2,bh=(h+3)>>2,n=bw*bh,bs=fmt<=2?8:16,i;oo=oo||0;
      for(i=0;i<n;i++)blockDXT(fmt,src,so+i*bs,out,oo+i*16);
      return n*16;
    }
    function decodeBlock(fmt,s,o){
      var co=fmt===1||fmt===2?o:o+8;decColor(s,co,fmt>=3,fmt===1,true);
      if(fmt===3)decAlpha3(s,o);else if(fmt===5)decAlpha5(s,o);
    }
    /* decode DXT and scale down by 2^sh into RGBA: 2x -> each block gives its four 2x2 quads;
       more -> the block at the middle of each cell gives its middle 2x2. Colour weighted by alpha. */
    function avg4(rgba,p,t0,t1,t2,t3){
      var a0=px[t0+3],a1=px[t1+3],a2=px[t2+3],a3=px[t3+3],ta=a0+a1+a2+a3,c;
      if(ta===0||ta===1020){for(c=0;c<3;c++)rgba[p+c]=(px[t0+c]+px[t1+c]+px[t2+c]+px[t3+c]+2)>>2;}
      else{for(c=0;c<3;c++)rgba[p+c]=(px[t0+c]*a0+px[t1+c]*a1+px[t2+c]*a2+px[t3+c]*a3+(ta>>1))/ta|0;}
      rgba[p+3]=(ta+2)>>2;
    }
    function downDXT(fmt,src,so,w,h,sh,rgba){
      var ow=Math.max(1,w>>sh),oh=Math.max(1,h>>sh),bw=(w+3)>>2,bh=(h+3)>>2,bs=fmt<=2?8:16,bx,by,X,Y,qx,qy;
      if(sh===1){
        for(by=0;by<bh;by++)for(bx=0;bx<bw;bx++){
          decodeBlock(fmt,src,so+(by*bw+bx)*bs);
          for(qy=0;qy<2;qy++){Y=by*2+qy;if(Y>=oh)break;
            for(qx=0;qx<2;qx++){X=bx*2+qx;if(X>=ow)break;var t=(qy*8+qx*2)*4;avg4(rgba,(Y*ow+X)*4,t,t+4,t+16,t+20);}}
        }
        return;
      }
      var fb=1<<(sh-2),last=-1;
      for(Y=0;Y<oh;Y++){by=Math.min(Y*fb+(fb>>1),bh-1);
        for(X=0;X<ow;X++){bx=Math.min(X*fb+(fb>>1),bw-1);var bi=by*bw+bx;if(bi!==last){decMid(fmt,src,so+bi*bs);last=bi;}
          avg4(rgba,(Y*ow+X)*4,20,24,36,40);}}
    }
    /* RGBA (w x h, tightly packed) -> ASTC 4x4 */
    function fromRGBA(rgba,w,h,out){
      var bw=(w+3)>>2,bh=(h+3)>>2,bx,by,i;
      for(by=0;by<bh;by++)for(bx=0;bx<bw;bx++){
        for(i=0;i<16;i++){var x=Math.min(bx*4+(i&3),w-1),y=Math.min(by*4+(i>>2),h-1),p=(y*w+x)*4;px[4*i]=rgba[p];px[4*i+1]=rgba[p+1];px[4*i+2]=rgba[p+2];px[4*i+3]=rgba[p+3];}
        encPx(out,(by*bw+bx)*16);
      }
      return bw*bh*16;
    }
    return {fromDXT:fromDXT,downDXT:downDXT,fromRGBA:fromRGBA,decodeBlock:decodeBlock,px:px};
  })();

  /* Textures (WebGL2).
     DXT: where the device has no DXT but has ASTC, the page says DXT is there, so the engine hands over
     its DXT data unchanged, and converts each upload to ASTC. Big DXT textures are made smaller: with
     mip levels the top levels are simply left out; with one level it is scaled down and encoded here.
     Colour textures from memory: storage is held back until the first upload; picture data -> scaled
     down here; anything else (render targets, copies, video) -> full size, exactly as asked. */
  try{
    var G=window.WebGL2RenderingContext,P=G&&G.prototype;
    if(P&&P.texStorage2D&&!P.__glTex){
      P.__glTex=1;
      var T2=0x0DE1,RGBA=0x1908,RGB=0x1907,UB=0x1401,PUB=0x88EC,AL=0x0CF5,RL=0x0CF2,SR=0x0CF3,SP=0x0CF4,CTF=0x86A3;
      var FMT={0x8058:1,0x8051:1,0x8C43:1};       /* RGBA8, RGB8, SRGB8_ALPHA8 */
      var DXT={0x83F0:1,0x83F1:2,0x83F2:3,0x83F3:5,0x8C4C:1,0x8C4D:2,0x8C4E:3,0x8C4F:5},SRGB={0x8C4C:1,0x8C4D:1,0x8C4E:1,0x8C4F:1};
      var A44=0x93B0,A44S=0x93D0;                 /* ASTC 4x4, linear and sRGB */
      var FAKE1={COMPRESSED_RGB_S3TC_DXT1_EXT:0x83F0,COMPRESSED_RGBA_S3TC_DXT1_EXT:0x83F1,COMPRESSED_RGBA_S3TC_DXT3_EXT:0x83F2,COMPRESSED_RGBA_S3TC_DXT5_EXT:0x83F3};
      var FAKE2={COMPRESSED_SRGB_S3TC_DXT1_EXT:0x8C4C,COMPRESSED_SRGB_ALPHA_S3TC_DXT1_EXT:0x8C4D,COMPRESSED_SRGB_ALPHA_S3TC_DXT3_EXT:0x8C4E,COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT:0x8C4F};
      var o={};
      ['texStorage2D','texStorage3D','texSubImage2D','bindTexture','activeTexture','pixelStorei','bindBuffer','framebufferTexture2D','copyTexSubImage2D','generateMipmap','deleteTexture',
       'compressedTexImage2D','compressedTexSubImage2D','compressedTexImage3D','compressedTexSubImage3D','getExtension','getSupportedExtensions','getParameter',
       'drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced','drawRangeElements','readPixels'].forEach(function(k){o[k]=P[k];});
      var bufs={};
      var buf=function(k,n){var b=bufs[k];if(!b||b.length<n)b=bufs[k]=new Uint8Array(Math.ceil(n*1.25));return b;};
      var S=function(gl){
        if(gl.__gls)return gl.__gls;
        var s=gl.__gls={unit:0,bound:[],pend:[],align:4,rl:0,sr:0,sp:0,pub:false,fake:false,dxt:false};
        try{
          var ex=o.getSupportedExtensions.call(gl)||[];
          s.dxt=ex.indexOf('WEBGL_compressed_texture_s3tc')>=0;
          if(!s.dxt&&ex.indexOf('WEBGL_compressed_texture_astc')>=0&&o.getExtension.call(gl,'WEBGL_compressed_texture_astc'))s.fake=state.astc=true;
        }catch(e){}
        return s;
      };
      var cur=function(gl){var s=S(gl);return s.bound[s.unit]||null;};
      /* how many halvings: at least one, then until it fits the limit (keeping the short side at 2 px or more for colour textures) */
      var shift=function(w,h,mn){var mx=Math.max(w,h),sh=1;while((mx>>sh)>MIN&&(Math.min(w,h)>>(sh+1))>=mn)sh++;return sh;};
      var S3TC=/^(?:WEBKIT_|MOZ_)?WEBGL_compressed_texture_s3tc(_srgb)?$/;
      P.getExtension=function(n){
        var s=S(this);
        var m=s.fake&&S3TC.exec(n);if(m)return m[1]?FAKE2:FAKE1;
        return o.getExtension.apply(this,arguments);
      };
      P.getSupportedExtensions=function(){
        var a=o.getSupportedExtensions.apply(this,arguments);
        if(a&&S(this).fake)a=a.concat(['WEBGL_compressed_texture_s3tc','WEBGL_compressed_texture_s3tc_srgb']);
        return a;
      };
      P.getParameter=function(p){
        var r=o.getParameter.apply(this,arguments);
        if(p===CTF&&S(this).fake){var a=Array.prototype.slice.call(r||[]),k;for(k in DXT)a.push(+k);return new Uint32Array(a);}
        return r;
      };

      /* ---- uncompressed colour textures ---- */
      var make=function(gl,x,small){
        var i=x&&x.__glt;if(!i||i.st!=='p')return;
        var s=S(gl),k=s.pend.indexOf(x);if(k>=0)s.pend.splice(k,1);
        var c=cur(gl),re=c!==x;if(re)o.bindTexture.call(gl,T2,x);
        if(small){i.st='h';o.texStorage2D.call(gl,T2,Math.max(1,i.lv-i.s),i.f,Math.max(1,i.w>>i.s),Math.max(1,i.h>>i.s));}
        else{i.st='f';o.texStorage2D.call(gl,T2,i.lv,i.f,i.w,i.h);}
        if(re)o.bindTexture.call(gl,T2,c);
      };
      var flush=function(gl){var s=gl.__gls;if(s&&s.pend.length){var a=s.pend.slice();for(var j=0;j<a.length;j++)make(gl,a[j],false);}};
      /* Scale down by 2^sh: average of the 2x2 pixels at the centre of each block, colour weighted by
         alpha so see-through pixels do not darken edges. Work grows with the output, not the input. */
      var down=function(u8,w,h,bpp,stride,sh){
        var f=1<<sh,ow=Math.max(1,w>>sh),oh=Math.max(1,h>>sh),n=ow*oh*bpp,c0=(f>>1)-1,out=buf('down',n),p=0,y,x,r0,r1,x0,x1,a,b,c,d,t;
        for(y=0;y<oh;y++){
          r0=Math.min(y*f+c0,h-1)*stride;r1=Math.min(y*f+c0+1,h-1)*stride;
          for(x=0;x<ow;x++){
            x0=Math.min(x*f+c0,w-1)*bpp;x1=Math.min(x*f+c0+1,w-1)*bpp;
            if(bpp===4){
              a=u8[r0+x0+3];b=u8[r0+x1+3];c=u8[r1+x0+3];d=u8[r1+x1+3];t=a+b+c+d;
              if(t===0||t===1020){
                out[p]=(u8[r0+x0]+u8[r0+x1]+u8[r1+x0]+u8[r1+x1]+2)>>2;
                out[p+1]=(u8[r0+x0+1]+u8[r0+x1+1]+u8[r1+x0+1]+u8[r1+x1+1]+2)>>2;
                out[p+2]=(u8[r0+x0+2]+u8[r0+x1+2]+u8[r1+x0+2]+u8[r1+x1+2]+2)>>2;
              }else{
                out[p]=(u8[r0+x0]*a+u8[r0+x1]*b+u8[r1+x0]*c+u8[r1+x1]*d+(t>>1))/t|0;
                out[p+1]=(u8[r0+x0+1]*a+u8[r0+x1+1]*b+u8[r1+x0+1]*c+u8[r1+x1+1]*d+(t>>1))/t|0;
                out[p+2]=(u8[r0+x0+2]*a+u8[r0+x1+2]*b+u8[r1+x0+2]*c+u8[r1+x1+2]*d+(t>>1))/t|0;
              }
              out[p+3]=(t+2)>>2;p+=4;
            }else{
              out[p]=(u8[r0+x0]+u8[r0+x1]+u8[r1+x0]+u8[r1+x1]+2)>>2;
              out[p+1]=(u8[r0+x0+1]+u8[r0+x1+1]+u8[r1+x0+1]+u8[r1+x1+1]+2)>>2;
              out[p+2]=(u8[r0+x0+2]+u8[r0+x1+2]+u8[r1+x0+2]+u8[r1+x1+2]+2)>>2;p+=3;
            }
          }
        }
        return out.subarray(0,n);
      };
      P.activeTexture=function(u){S(this).unit=u-0x84C0;return o.activeTexture.apply(this,arguments);};
      P.bindTexture=function(t,x){if(t===T2)S(this).bound[S(this).unit]=x||null;return o.bindTexture.apply(this,arguments);};
      P.pixelStorei=function(k,v){var s=S(this);if(k===AL)s.align=v;else if(k===RL)s.rl=v;else if(k===SR)s.sr=v;else if(k===SP)s.sp=v;return o.pixelStorei.apply(this,arguments);};
      P.bindBuffer=function(t,b){if(t===PUB)S(this).pub=!!b;return o.bindBuffer.apply(this,arguments);};
      P.texStorage2D=function(t,lv,f,w,h){
        var s=S(this),k=DXT[f],x=t===T2?cur(this):null,mx=Math.max(w,h),sh;
        if(k&&(s.fake||s.dxt)){
          sh=x&&mx>=MIN&&w>=4&&h>=4?shift(w,h,1):0;
          /* real DXT: only whole mip levels can be left out, and the new top must stay a multiple of 4 */
          if(!s.fake&&sh&&(lv<=sh||((w>>sh)&3)||((h>>sh)&3)))sh=0;
          if(x)x.__glc={k:k,s:sh,lv:lv,w:w,h:h};
          return o.texStorage2D.call(this,t,Math.max(1,lv-sh),s.fake?(SRGB[f]?A44S:A44):f,Math.max(1,w>>sh),Math.max(1,h>>sh));
        }
        if(x&&FMT[f]&&!x.__glt&&mx>=MIN&&w>=2&&h>=2){x.__glt={lv:lv,f:f,w:w,h:h,s:shift(w,h,2),st:'p'};s.pend.push(x);return;}
        return o.texStorage2D.apply(this,arguments);
      };
      P.texSubImage2D=function(t,lv,x0,y0,w,h,fmt,ty,src,soff){
        var x=t===T2?cur(this):null,i=x&&x.__glt;
        if(!i)return o.texSubImage2D.apply(this,arguments);
        var s=S(this),view=arguments.length>=9&&src&&ArrayBuffer.isView(src)&&!s.pub,fit=view&&ty===UB&&(fmt===RGBA||fmt===RGB)&&!s.rl&&!s.sr&&!s.sp;
        if(i.st==='p')make(this,x,fit&&x0===0&&y0===0&&w===Math.max(1,i.w>>lv)&&h===Math.max(1,i.h>>lv));
        if(i.st!=='h')return o.texSubImage2D.apply(this,arguments);
        var sh=i.s;
        if(lv>=sh){var a=Array.prototype.slice.call(arguments);a[1]=lv-sh;return o.texSubImage2D.apply(this,a);}
        if(lv>0||!fit)return;                    /* levels that were dropped, or data that cannot be scaled here */
        var bpp=fmt===RGBA?4:3,al=s.align||4,stride=Math.ceil(w*bpp/al)*al;
        var u8=new Uint8Array(src.buffer,src.byteOffset+(soff||0)*(src.BYTES_PER_ELEMENT||1));
        var px=down(u8,w,h,bpp,stride,sh);
        o.pixelStorei.call(this,AL,1);
        o.texSubImage2D.call(this,T2,0,x0>>sh,y0>>sh,Math.max(1,w>>sh),Math.max(1,h>>sh),fmt,ty,px);
        o.pixelStorei.call(this,AL,al);
      };

      /* ---- DXT uploads ---- */
      var need=function(gl,x){if(x&&x.__glt&&x.__glt.st==='p')make(gl,x,false);};
      var bytesOf=function(src,so){return {u8:new Uint8Array(src.buffer),off:src.byteOffset+(so||0)*(src.BYTES_PER_ELEMENT||1)};};
      var conv=function(k,src,so,w,h,layers){
        var t0=performance.now(),b=bytesOf(src,so),nb=((w+3)>>2)*((h+3)>>2),bs=k<=2?8:16,out=buf('astc',nb*16*layers);
        for(var z=0;z<layers;z++)ASTC.fromDXT(k,b.u8,b.off+z*nb*bs,w,h,out,z*nb*16);
        state.converted+=nb*layers;state.ms+=performance.now()-t0;
        return out.subarray(0,nb*16*layers);
      };
      P.compressedTexSubImage2D=function(t,lv,x0,y0,w,h,f,src,so,sl){
        var s=S(this),k=DXT[f],x=t===T2?cur(this):null;
        need(this,x);
        if(!k||!(s.fake||s.dxt)||!src||!ArrayBuffer.isView(src)||s.pub)return o.compressedTexSubImage2D.apply(this,arguments);
        var i=x&&x.__glc,sh=i?i.s:0,lv2=lv,af=SRGB[f]?A44S:A44;
        if(sh){
          if(lv>=sh)lv2=lv-sh;
          else if(lv===0&&i.lv<=sh&&s.fake&&!x0&&!y0&&w===i.w&&h===i.h){
            var t0=performance.now(),b=bytesOf(src,so),ow=Math.max(1,w>>sh),oh=Math.max(1,h>>sh),rg=buf('rgba',ow*oh*4);
            ASTC.downDXT(k,b.u8,b.off,w,h,sh,rg);
            var n=ASTC.fromRGBA(rg,ow,oh,buf('astc',((ow+3)>>2)*((oh+3)>>2)*16));
            state.converted+=n>>4;state.ms+=performance.now()-t0;
            return o.compressedTexSubImage2D.call(this,t,0,0,0,ow,oh,af,bufs.astc.subarray(0,n));
          }
          else return;                           /* a level that was left out */
        }
        if(!s.fake)return lv2===lv?o.compressedTexSubImage2D.apply(this,arguments):o.compressedTexSubImage2D.call(this,t,lv2,x0,y0,w,h,f,src,so||0,sl||0);
        return o.compressedTexSubImage2D.call(this,t,lv2,x0,y0,w,h,af,conv(k,src,so,w,h,1));
      };
      P.compressedTexImage2D=function(t,lv,f,w,h,bd,src,so,sl){
        var s=S(this),k=DXT[f];
        if(!k||!s.fake||!src||!ArrayBuffer.isView(src)||s.pub)return o.compressedTexImage2D.apply(this,arguments);
        return o.compressedTexImage2D.call(this,t,lv,SRGB[f]?A44S:A44,w,h,0,conv(k,src,so,w,h,1));
      };
      P.texStorage3D=function(t,lv,f,w,h,d){
        var s=S(this);
        if(DXT[f]&&s.fake)return o.texStorage3D.call(this,t,lv,SRGB[f]?A44S:A44,w,h,d);
        return o.texStorage3D.apply(this,arguments);
      };
      P.compressedTexSubImage3D=function(t,lv,x0,y0,z0,w,h,d,f,src,so,sl){
        var s=S(this),k=DXT[f];
        if(!k||!s.fake||!src||!ArrayBuffer.isView(src)||s.pub)return o.compressedTexSubImage3D.apply(this,arguments);
        return o.compressedTexSubImage3D.call(this,t,lv,x0,y0,z0,w,h,d,SRGB[f]?A44S:A44,conv(k,src,so,w,h,d));
      };
      P.compressedTexImage3D=function(t,lv,f,w,h,d,bd,src,so,sl){
        var s=S(this),k=DXT[f];
        if(!k||!s.fake||!src||!ArrayBuffer.isView(src)||s.pub)return o.compressedTexImage3D.apply(this,arguments);
        return o.compressedTexImage3D.call(this,t,lv,SRGB[f]?A44S:A44,w,h,d,0,conv(k,src,so,w,h,d));
      };

      P.framebufferTexture2D=function(t,att,tt,x){need(this,x);return o.framebufferTexture2D.apply(this,arguments);};
      P.copyTexSubImage2D=function(t){if(t===T2)need(this,cur(this));return o.copyTexSubImage2D.apply(this,arguments);};
      P.generateMipmap=function(t){if(t===T2)need(this,cur(this));return o.generateMipmap.apply(this,arguments);};
      P.deleteTexture=function(x){var s=this.__gls;if(s&&x){var k=s.pend.indexOf(x);if(k>=0)s.pend.splice(k,1);}return o.deleteTexture.apply(this,arguments);};
      ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced','drawRangeElements','readPixels'].forEach(function(k){
        if(o[k])P[k]=function(){var s=this.__gls;if(s&&s.pend.length)flush(this);return o[k].apply(this,arguments);};
      });
    }
  }catch(e){}
  return state;
})();
