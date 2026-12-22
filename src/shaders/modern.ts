import { NOISE } from './noise';

/** Glowing fractures that spread from the core across the breastplate, in chest-joint space. */
export const FRACTURE_VERT = {
  head: `uniform float chestJoint; uniform mat4 chestFit; varying vec4 vChest;`,
  body: `
  #ifdef USE_SKINNING
    vChest=vec4((chestFit*vec4(position,1.)).xyz,dot(skinWeight,1.-min(vec4(1.),abs(skinIndex-chestJoint))));
  #else
    vChest=vec4(position,0.);
  #endif`,
};
export const FRACTURE_FRAG = {
  head: `uniform float crack; uniform vec3 crackColor; varying vec4 vChest; ${NOISE}`,
  body: `
  if(vChest.w>.5&&vChest.z>.0){
    vec2 q=vChest.xy-vec2(0.,.42); float r=length(q),a=atan(q.y,q.x);
    float jag=(vnoise(q*7.)-.5)*.75+(vnoise(q*19.+4.)-.5)*.3; float k=(a+jag*(.35+.5*r))/6.2831853*9.; float id=floor(k+.5);
    float reach=crack*(.55+.75*hash12(vec2(id,3.))); float ray=abs(k-id)*r*.7; float width=.017*(1.-smoothstep(reach*.35,reach,r));
    float line=smoothstep(width,width*.25,ray)*step(r,reach);
    float web=abs(vnoise(q*5.5+9.)-.5)*.33; line=max(line,smoothstep(width*.75,width*.2,web)*step(r,reach*.8)*step(.4,crack));
    float heat=exp(-ray*16.)*smoothstep(reach,0.,r)*.07;
    totalEmissiveRadiance+=crackColor*(line+heat)*smoothstep(.2,.3,r); diffuseColor.rgb*=1.-.8*line;
  }`,
};

/** Rain-slick flagstones: puddles, a blurred planar mirror, and the player's health as a ring of light. */
export const WET_FLOOR = {
  head: `uniform sampler2D tMirror,tNoise; uniform mat4 mirrorMatrix; uniform float wetTime,ringHits,ringMax,ringShow,hurt; uniform vec3 ringAt,wave; varying vec3 vWet; float gPuddle; vec2 gRipple;`,
  surface: `
  { vec2 p=vWet.xz; float n=texture2D(tNoise,p*.034+.13).g*.75+texture2D(tNoise,p*.11).r*.35; gPuddle=smoothstep(.45,.55,n+max(0.,-vWet.y-.004)*7.);
    diffuseColor.rgb*=mix(.62,.2,gPuddle); roughnessFactor=mix(roughnessFactor*.5,.035,gPuddle);
    vec2 a=texture2D(tNoise,p*.35+wetTime*vec2(.021,.013)).rg,b=texture2D(tNoise,p*.52-wetTime*vec2(.017,.024)).gr; gRipple=(a+b-.94)*.035;
    vec2 d=p-wave.xy; float r=length(d)+.001,w=r-wave.z*9.; gRipple+=d/r*sin(w*7.)*exp(-w*w*.7)*.05*exp(-wave.z*2.2); }`,
  normal: `
  { vec3 up=normalize((viewMatrix*vec4(gRipple.x,1.,gRipple.y,0.)).xyz); normal=normalize(mix(normal,up,mix(.25,1.,gPuddle))); }`,
  mirror: `
  { vec4 m=mirrorMatrix*vec4(vWet.x,0.,vWet.z,1.); vec3 wn=transformDirectionByInverseViewMatrix(normal,viewMatrix); vec2 uv=m.xy/m.w+wn.xz*mix(.16,.32,gPuddle);
    float lod=mix(4.2,.35,gPuddle)+roughnessFactor*2.; vec3 mir=textureLod(tMirror,uv,lod).rgb;
    mir=mix(mir,(textureLod(tMirror,uv+vec2(0.,.006*lod),lod).rgb+textureLod(tMirror,uv-vec2(0.,.006*lod),lod).rgb+mir)/3.,.7);
    float nv=saturate(dot(normal,normalize(vViewPosition))); float fr=mix(.045,1.,pow(1.-nv,mix(4.2,3.6,gPuddle)));
    outgoingLight+=min(mir,vec3(9.))*fr*mix(.5,1.6,gPuddle);
    vec2 q=vWet.xz-ringAt.xz; float r=length(q); float a=fract(atan(q.x,-q.y)/6.2831853+.5+.5/ringMax)*ringMax; float seg=floor(a),e=min(fract(a),1.-fract(a));
    float w=fwidth(r)+.012; float band=smoothstep(w,0.,abs(r-1.12)-.022)*smoothstep(.02,.05,e); float on=step(seg+.5,ringHits);
    float halo=exp(-abs(r-1.12)*9.)*.09*on+smoothstep(w,0.,abs(r-1.24)-.004)*.12;
    vec3 rc=mix(vec3(.12,.85,1.25),vec3(1.6,.12,.04),max(hurt,step(ringHits,1.5))); outgoingLight+=ringShow*rc*(band*mix(.06,3.4,on)+halo)*(1.+hurt*2.); }`,
};
