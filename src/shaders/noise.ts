/** Shared GLSL. The hashes avoid sin() so results match across GPUs. */
export const NOISE = /* glsl */ `
float hash12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float hash13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x),mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x),f.y); }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
`;

/** Periodic versions for textures that must tile. */
export const TILE_NOISE = /* glsl */ `
float th(vec2 i,float per){ return hash12(mod(i,per)+7.); }
float tn(vec2 p,float per){ p*=per; vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(th(i,per),th(i+vec2(1,0),per),f.x),mix(th(i+vec2(0,1),per),th(i+vec2(1,1),per),f.x),f.y); }
float tfbm(vec2 p,float per,int oct){ float a=.5,s=0.; for(int i=0;i<oct;i++){ s+=a*tn(p,per); per*=2.; a*=.5; } return s; }
vec3 tvor(vec2 p,float per){ p*=per; vec2 i=floor(p),f=fract(p); float a=9.,b=9.,id=0.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 c=mod(i+g,per); vec2 o=hash22(c+3.); float d=length(g+o-f);
    if(d<a){ b=a; a=d; id=hash12(c+11.); } else b=min(b,d); }
  return vec3(a,b-a,id); }
`;
