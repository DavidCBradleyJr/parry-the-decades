/** Vertex preamble for the hand-written 1986 and 1996 materials: skinning, then world and clip position. */
const SKINNED = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
`;
const POSITION = /* glsl */ `
#include <skinbase_vertex>
#include <begin_vertex>
#include <skinning_vertex>
vec4 world=modelMatrix*vec4(transformed,1.); vec4 clip=projectionMatrix*viewMatrix*world;
`;

export const VECTOR_VERT = /* glsl */ `${SKINNED} varying float vW; void main(){ ${POSITION} vW=clip.w; gl_Position=clip; }`;
export const VECTOR_FRAG = /* glsl */ `uniform vec3 color; uniform float gain,fade; varying float vW; void main(){ gl_FragColor=vec4(color*gain*mix(1.,clamp(1.25-vW/fade,.12,1.),step(.1,fade)),1.); }`;

/** Clip-space vertex snap to a 320x240 grid, screen-linear UVs, and lighting that only exists at vertices. */
export const LOWPOLY_VERT = /* glsl */ `${SKINNED}
uniform vec3 keyDir,keyColor,fillColor,ambient,corePos,coreColor,hitPos,hitColor,fogColor; uniform vec2 fog; uniform vec2 grid; uniform float uvScale;
varying vec3 vAffine; varying vec3 vLight; varying float vFog;
void main(){ ${POSITION}
  vec3 n=normal;
  #ifdef USE_SKINNING
    mat4 sm=boneMatX*skinWeight.x+boneMatY*skinWeight.y; n=(sm*vec4(n,0.)).xyz;
  #endif
  n=normalize(mat3(modelMatrix)*n);
  vec3 c=corePos-world.xyz,h=hitPos-world.xyz;
  vLight=ambient+keyColor*max(dot(n,keyDir),0.)+fillColor*max(dot(n,normalize(vec3(.55,.5,.8))),0.)
    +coreColor*(max(dot(n,normalize(c)),0.)*.8+.2)/(1.+dot(c,c)*.35)+hitColor*(max(dot(n,normalize(h)),0.)*.7+.3)/(1.+dot(h,h)*.12);
  vFog=clamp((clip.w-fog.x)/(fog.y-fog.x),0.,1.);
  if(clip.w>.2) clip.xy=floor(clip.xy/clip.w*grid+.5)/grid*clip.w;
  float w=max(clip.w,1.6); vAffine=vec3(uv*uvScale*w,w); gl_Position=clip; }`;
export const LOWPOLY_FRAG = /* glsl */ `uniform sampler2D map; uniform vec3 tint,emissive,fogColor; varying vec3 vAffine; varying vec3 vLight; varying float vFog;
void main(){ vec3 t=texture2D(map,vAffine.xy/vAffine.z).rgb; vec3 c=t*tint*vLight*2.+emissive; gl_FragColor=vec4(mix(c,fogColor,vFog),1.); }`;
