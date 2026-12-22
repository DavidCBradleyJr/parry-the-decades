/** GTAO at half resolution, with view normals rebuilt from depth. */
export const AO_FRAG = /* glsl */ `
uniform sampler2D tDepth; uniform mat4 invProj; uniform vec2 texel; uniform float radius,power,focal;
vec3 vpos(vec2 uv){ float d=texture(tDepth,uv).r; vec4 p=invProj*vec4(uv*2.-1.,d*2.-1.,1.); return p.xyz/p.w; }
void main(){
  float d=texture(tDepth,vUv).r; if(d>=1.){ o=vec4(1.,1.,0.,1.); return; }
  vec3 P=vpos(vUv);
  vec3 r=vpos(vUv+vec2(texel.x,0.))-P,l=P-vpos(vUv-vec2(texel.x,0.)),t=vpos(vUv+vec2(0.,texel.y))-P,b=P-vpos(vUv-vec2(0.,texel.y));
  vec3 N=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(t.z)<abs(b.z)?t:b)),V=normalize(-P);
  float asp=texel.y/texel.x, R=clamp(radius*focal*.5/-P.z,texel.y*6.,.22), occ=0.;
  float j=ign(gl_FragCoord.xy),k=fract(j*7.31+.5);
  for(int s=0;s<3;s++){
    float phi=(float(s)+j)*1.0471976; vec2 w=vec2(cos(phi),sin(phi));
    vec3 D=vec3(w,0.),O=D-dot(D,V)*V,A=normalize(cross(D,V)),PN=N-A*dot(N,A);
    float pl=length(PN)+1e-5,cn=clamp(dot(PN,V)/pl,-1.,1.),n=sign(dot(O,PN))*acos(cn);
    vec2 h=vec2(-1.);
    for(int i=0;i<4;i++){ float q=(float(i)+k)/4.; q=q*q*R+texel.y*1.5; vec2 off=w*q*vec2(1./asp,1.);
      vec3 a=vpos(vUv+off)-P,c=vpos(vUv-off)-P; float la=length(a),lc=length(c);
      h.x=max(h.x,mix(-1.,dot(a/la,V),smoothstep(radius,radius*.4,la))); h.y=max(h.y,mix(-1.,dot(c/lc,V),smoothstep(radius,radius*.4,lc))); }
    float h0=-acos(clamp(h.y,-1.,1.)),h1=acos(clamp(h.x,-1.,1.));
    h0=n+max(h0-n,-1.5707963); h1=n+min(h1-n,1.5707963);
    occ+=pl*.25*((cn+2.*h0*sin(n)-cos(2.*h0-n))+(cn+2.*h1*sin(n)-cos(2.*h1-n)));
  }
  o=vec4(pow(clamp(occ/3.,0.,1.),power),-P.z,0.,1.);
}`;

export const AO_BLUR = /* glsl */ `
uniform sampler2D tAO; uniform vec2 axis;
void main(){ vec2 c=texture(tAO,vUv).rg; float s=c.r,w=1.;
  for(int i=-3;i<=3;i++){ if(i==0)continue; vec2 q=texture(tAO,vUv+axis*float(i)).rg; float k=exp(-float(i*i)*.12)*max(0.,1.-abs(q.g-c.g)*3.); s+=q.r*k; w+=k; }
  o=vec4(s/w,c.g,0.,1.); }`;

/** Single scattering through drifting ground mist, shadowed by the key light's own map. */
export const FOG_FRAG = /* glsl */ `
uniform sampler2D tDepth,tNoise; uniform sampler2DShadow tShadow; uniform mat4 shadowMatrix,invViewProj;
uniform vec3 eye,sun,core,tint; uniform float coreGlow,density,time;
float lit(vec3 p){ vec4 s=shadowMatrix*vec4(p,1.); if(any(lessThan(s.xyz,vec3(0.)))||any(greaterThan(s.xyz,vec3(1.))))return 1.; return texture(tShadow,vec3(s.xy,s.z-.0008)); }
void main(){
  float d=texture(tDepth,vUv).r; vec4 h=invViewProj*vec4(vUv*2.-1.,d*2.-1.,1.); vec3 e=h.xyz/h.w-eye; float len=min(length(e),46.); vec3 dir=normalize(e);
  const int N=STEPS; float j=ign(gl_FragCoord.xy); float mu=dot(dir,sun);
  float g=.72,ph=(1.-g*g)/(12.566*pow(1.+g*g-2.*g*mu,1.5))+.035;
  vec3 L=vec3(0.); float T=1.,prev=0.;
  for(int i=0;i<N;i++){
    float f=(float(i)+j)/float(N),t=f*f*.35*len+f*.65*len; float dt=t-prev; prev=t; vec3 p=eye+dir*t;
    vec2 q=p.xz*.045+vec2(time*.011,-time*.017)+p.y*.021; float n=textureLod(tNoise,q,0.).r*1.1+textureLod(tNoise,q*2.7-time*.02,1.).g*.6;
    float den=density*(.05+1.9*exp(-max(p.y,0.)*1.05)*smoothstep(.5,1.1,n)+.3*exp(-max(p.y,0.)*.13)*n);
    float sh=lit(p); vec3 c=p-core; float cg=coreGlow/(1.+dot(c,c)*2.2);
    vec3 S=tint*(sh*ph*3.1+.003)+vec3(1.,.3,.08)*cg; float a=exp(-den*dt);
    L+=T*(1.-a)*S; T*=a;
  }
  o=vec4(L,T); }`;

/** Depth-aware blur, so shafts stay soft without fogging thin shapes in front of them. */
export const FOG_BLUR = /* glsl */ `
uniform sampler2D tFog,tDepth; uniform vec2 axis;
float lin(vec2 p){ return 1./(1.0001-texture(tDepth,p).r); }
void main(){ float z=lin(vUv); vec4 s=texture(tFog,vUv)*.3; float w=.3; for(int i=1;i<=3;i++){ float k=exp(-float(i*i)*.18)*.3; for(int g=-1;g<=1;g+=2){ vec2 p=vUv+axis*float(i*g); float q=k*exp(-abs(lin(p)-z)/z*30.); s+=texture(tFog,p)*q; w+=q; } } o=s/w; }`;

/** Screen-space shafts streaming off the sky disc. */
export const RAYS_FRAG = /* glsl */ `
uniform sampler2D tScene,tDepth; uniform vec3 sun,tint;
void main(){ vec2 d=(sun.xy-vUv)/22.*.85; vec2 p=vUv+d*ign(gl_FragCoord.xy); float s=0.,w=1.,t=0.;
  for(int i=0;i<22;i++){ float sky=step(.99999,texture(tDepth,clamp(p,0.,1.)).r); float l=dot(texture(tScene,p).rgb,vec3(.3)); s+=sky*min(l,3.)*w; t+=w; w*=.95; p+=d; }
  float f=1.-smoothstep(.1,.95,length((sun.xy-vUv)*vec2(sun.z,1.))); o=vec4(tint*s/t*f,1.); }`;

export const BLOOM_DOWN = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 texel; uniform float threshold,knee;
vec3 tap(vec2 p){ vec3 c=min(texture(tSrc,p).rgb,vec3(40.)); if(threshold<0.)return c; float l=max(c.r,max(c.g,c.b)); float s=clamp(l-threshold+knee,0.,2.*knee); s=s*s/(4.*knee+1e-4); return c*max(s,l-threshold)/max(l,1e-4); }
vec4 wt(vec3 c){ float w=threshold<0.?1.:1./(1.+max(c.r,max(c.g,c.b))); return vec4(c*w,w); }
void main(){ vec4 s=wt(tap(vUv))*2.; for(int y=-1;y<=1;y+=2)for(int x=-1;x<=1;x+=2){ s+=wt(tap(vUv+vec2(x,y)*texel)); s+=wt(tap(vUv+vec2(x,y)*texel*1.9))*.5; } o=vec4(s.rgb/s.w,1.); }`;

export const BLOOM_UP = /* glsl */ `
uniform sampler2D tLow,tHigh; uniform vec2 texel; uniform float radius;
void main(){ vec3 s=vec3(0.); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++) s+=texture(tLow,vUv+vec2(x,y)*texel).rgb*float((2-abs(x))*(2-abs(y))); o=vec4(mix(texture(tHigh,vUv).rgb,s/16.,radius),1.); }`;
