import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Points, ShaderMaterial, Vector2, Vector3 } from 'three';
import type { Frame } from './frame';

function seeds(n: number): Float32Array {
  const a = new Float32Array(n * 4);
  let s = 12345;
  for (let i = 0; i < a.length; i++) a[i] = ((s = (s * 48271) % 2147483647) - 1) / 2147483646;
  return a;
}

const quad = (): InstancedBufferGeometry => {
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};

export interface SparkLook { count: number; size: number; stretch: number; speed: number; life: number; gain: number; hot: [number, number, number]; cool: [number, number, number]; square?: boolean; minPixels?: number }

/** The flash of steel on steel: a small core and a few long uneven rays, so both fighters stay visible behind it. */
class Star {
  readonly mesh: Mesh;
  private readonly m: ShaderMaterial;
  constructor(look: SparkLook) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.m = new ShaderMaterial({
      uniforms: { at: { value: new Vector3() }, age: { value: 9 }, salt: { value: 0 }, power: { value: 1 }, aspect: { value: 1 }, hot: { value: new Vector3(...look.hot) }, cool: { value: new Vector3(...look.cool) } },
      vertexShader: /* glsl */ `uniform vec3 at; uniform float aspect,power; varying vec2 q; void main(){ q=position.xy; vec4 c=projectionMatrix*viewMatrix*vec4(at,1.); c.xy+=q*vec2(1./aspect,1.)*projectionMatrix[1][1]*2.9*sqrt(power); gl_Position=c; }`,
      fragmentShader: /* glsl */ `uniform float age,salt; uniform vec3 hot,cool; varying vec2 q;
        float h1(float n){ return fract(sin(n*91.7+salt*37.)*4375.5); }
        void main(){ float r=length(q),a=atan(q.y,q.x),s=0.,fade=1.-smoothstep(.02,.17,age),grow=.55+.45*smoothstep(0.,.06,age);
          for(int i=0;i<11;i++){ float id=float(i),dir=(id+h1(id)*.9)/11.*6.2831853,len=(.3+.7*h1(id+20.)*h1(id+40.))*grow,d=abs(atan(sin(a-dir),cos(a-dir)))*r;
            float t=1.-r/len; s+=t>0.?${look.square ? 'step(d,.035*t)' : 'smoothstep(.022*t+.002,.0,d)*t'}:0.; }
          float core=${look.square ? 'step(r,.13)' : 'exp(-r*r*170.)*1.6+exp(-r*9.)*.12'}; s=min(s,1.4);
          gl_FragColor=vec4((mix(cool,hot,min(1.,s*.8+core))*s+hot*core)*fade*smoothstep(1.,.85,r)*${(look.square ? 1 : Math.min(7, 2 + look.gain * 0.25)).toFixed(2)},1.); }`,
      blending: AdditiveBlending, transparent: true, depthWrite: false, depthTest: false,
    });
    this.mesh = new Mesh(g, this.m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
  }
  update(f: Frame, aspect: number): void {
    this.mesh.visible = f.sparkAge < 0.17;
    const u = this.m.uniforms;
    u.at.value.copy(f.sparkAt);
    u.age.value = f.sparkAge;
    u.salt.value = f.sparkSeed;
    u.power.value = f.sparkPower;
    u.aspect.value = aspect;
  }
}

/** Ballistic sparks computed entirely in the vertex shader from (seed, age): nothing is spawned or allocated. */
export class Sparks {
  readonly mesh: Mesh;
  private readonly m: ShaderMaterial;
  private readonly star: Star;

  constructor(private readonly look: SparkLook) {
    const g = quad();
    g.setAttribute('seed', new InstancedBufferAttribute(seeds(look.count), 4));
    g.instanceCount = look.count;
    this.m = new ShaderMaterial({
      uniforms: {
        at: { value: new Vector3() }, dir: { value: new Vector3() }, age: { value: 9 }, salt: { value: 0 }, power: { value: 1 }, open: { value: 1 },
        px: { value: new Vector2(1 / 1280, 1 / 720) }, hot: { value: new Vector3(...look.hot) }, cool: { value: new Vector3(...look.cool) },
      },
      defines: { ...(look.square && { SQUARE: 1 }) },
      vertexShader: /* glsl */ `
        attribute vec4 seed; uniform vec3 at,dir; uniform float age,salt,power; uniform vec2 px; varying vec2 vQ; varying float vL;
        vec3 path(vec4 s,float t){
          float a=s.x*6.2831853,z=s.y*2.-1.,q=sqrt(1.-z*z); vec3 r=vec3(q*cos(a),z,q*sin(a));
          vec3 v=(dir*(.35+1.5*s.z)+r*(.25+.75*s.w)*.8)*${look.speed.toFixed(2)}*(.35+.9*s.w*s.w)*power;
          vec3 p=at+v*(1.-exp(-2.2*t))/2.2; p.y-=4.9*t*t*.9; if(p.y<.02)p.y=.02+min(.35,(.02-p.y)*.22)*abs(sin(t*9.+s.x*6.)); return p; }
        void main(){
          // The first frames are held by hit-stop, so the burst starts already open and its centre ramps up instead of stacking to white.
          float age=age+.05; vec4 s=fract(seed+salt*vec4(.618,.367,.755,.249)); float life=${look.life.toFixed(2)}*(.25+.75*s.x*s.w+.25*s.y); vL=1.-age/life;
          if(vL<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
          vec4 a=projectionMatrix*viewMatrix*vec4(path(s,age),1.),b=projectionMatrix*viewMatrix*vec4(path(s,max(0.,age-${look.stretch.toFixed(3)})),1.);
          vec2 asp=vec2(px.y/px.x,1.); vec2 A=a.xy/a.w,B=b.xy/b.w,d=(A-B)*asp; float l=length(d); vec2 t=l>1e-5?d/l:vec2(0.,1.),n=vec2(-t.y,t.x);
          float w=max(${look.size.toFixed(4)}*(.4+s.z)*projectionMatrix[1][1]/a.w,px.y*${(look.minPixels ?? 0.8).toFixed(2)})*(.35+.65*vL);
          vec2 c=mix(B,A,position.y*.5+.5)*asp+n*position.x*w+t*position.y*w; vQ=position.xy; gl_Position=vec4(c/asp*a.w,a.zw); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 hot,cool; uniform float open; varying vec2 vQ; varying float vL;
        void main(){ 
        #ifdef SQUARE
          float k=1.;
        #else
          float k=exp(-vQ.x*vQ.x*3.5)*smoothstep(-1.1,.7,vQ.y);
        #endif
          gl_FragColor=vec4(mix(cool,hot,vL*vL)*${look.gain.toFixed(2)}*k*min(1.,vL*3.)*open,1.); }`,
      // The quads are built along screen-space motion, which winds them backwards.
      side: DoubleSide, blending: AdditiveBlending, transparent: true, depthWrite: false,
    });
    this.mesh = new Mesh(g, this.m);
    this.mesh.frustumCulled = false;
    this.star = new Star(look);
    this.mesh.add(this.star.mesh);
  }

  update(f: Frame, w: number, h: number): void {
    this.mesh.visible = f.sparkAge < this.look.life * 1.6;
    const u = this.m.uniforms;
    u.at.value.copy(f.sparkAt);
    u.dir.value.copy(f.sparkDir);
    u.age.value = f.sparkAge;
    u.salt.value = f.sparkSeed;
    u.power.value = f.sparkPower;
    u.px.value.set(1 / w, 1 / h);
    u.open.value = 0.16 + 0.84 * Math.min(1, f.sparkAge / 0.16);
    this.star.update(f, w / h);
  }
}

/** The coloured star that marks which attack is coming. */
export class Glint {
  readonly mesh: Mesh;
  private readonly m: ShaderMaterial;
  constructor(gain: number, size: number, style: 'cross' | 'soft') {
    this.m = new ShaderMaterial({
      uniforms: { at: { value: new Vector3() }, k: { value: 0 }, tint: { value: new Color() }, aspect: { value: 1 } },
      vertexShader: /* glsl */ `uniform vec3 at; uniform float k,aspect; varying vec2 q; void main(){ q=position.xy; vec4 c=projectionMatrix*viewMatrix*vec4(at,1.); if(c.w>0.) c.xy=clamp(c.xy,vec2(-.86,-.8)*c.w,vec2(.86,.64)*c.w); c.xy+=position.xy*vec2(1./aspect,1.)*${size.toFixed(3)}*(.35+k)*c.w; c.z-=.01*c.w; gl_Position=c; }`,
      fragmentShader: /* glsl */ `uniform float k; uniform vec3 tint; varying vec2 q; void main(){ float r=length(q); vec2 a=abs(q);
        ${style === 'cross'
          ? 'float s=step(a.x,.055)*step(a.y,.9)+step(a.y,.055)*step(a.x,.9)+step(a.x+a.y,.26); s=min(s,1.);'
          : 'float s=exp(-a.x*28.)*exp(-a.y*3.2)+exp(-a.y*28.)*exp(-a.x*2.2)+exp(-r*9.)*1.6; s*=smoothstep(1.,.6,r);'}
        gl_FragColor=vec4(mix(tint,vec3(1.),smoothstep(.55,1.2,s)*.7)*s*k*${gain.toFixed(2)},1.); }`,
      blending: AdditiveBlending, transparent: true, depthWrite: false, depthTest: false,
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.mesh = new Mesh(g, this.m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }
  update(f: Frame): void {
    this.mesh.visible = f.glint > 0.01;
    this.m.uniforms.at.value.copy(f.tip);
    this.m.uniforms.k.value = f.glint;
    this.m.uniforms.tint.value.copy(f.glintColor);
    this.m.uniforms.aspect.value = f.camera.aspect;
  }
}

/** The crescent a cut leaves in the air. It is wide enough to read past the player's back at phone size. */
export class Slash {
  readonly mesh: Mesh;
  private readonly m: ShaderMaterial;
  constructor(color: [number, number, number], hard = false) {
    const g = new BufferGeometry(), n = 28, pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= n; i++) pos.push(i / n, 0, 0, i / n, 1, 0);
    for (let i = 0; i < n; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(idx);
    this.m = new ShaderMaterial({
      uniforms: { at: { value: new Vector3() }, age: { value: 9 }, step: { value: 0 }, color: { value: new Vector3(...color) } },
      vertexShader: /* glsl */ `uniform vec3 at; uniform float age,step; varying vec2 q;
        // A thin moon that faces the lens: down to the left, back up to the right, then straight down.
        void main(){ q=position.xy; float a=mix(2.75,.4,q.x),r=mix(1.25+.5*pow(abs(q.x*2.-1.),2.),1.95,q.y),roll=step>1.5?-1.5:step>.5?2.55:-.62;
          vec2 c=vec2(cos(a),sin(a)*.62)*r-vec2(0.,.75); c=mat2(cos(roll),sin(roll),-sin(roll),cos(roll))*c; vec3 p=vec3(c.x,c.y+.75,-.55);
          gl_Position=projectionMatrix*viewMatrix*vec4(at+vec3(0.,1.2,0.)+p,1.); }`,
      fragmentShader: /* glsl */ `uniform float age; uniform vec3 color; varying vec2 q;
        void main(){ float head=clamp((age-.07)/.11,0.,1.),tail=clamp((age-.13)/.17,0.,1.); float x=q.x; if(x>head||x<tail) discard;
          float along=smoothstep(tail-.05,head,x),edge=${hard ? 'step(.8,q.y)+step(.93,x/max(head,.01))' : 'pow(q.y,3.)*1.2+exp(-abs(q.y-.94)*30.)'};
          gl_FragColor=vec4(color*edge*along*along*smoothstep(1.,.96,q.y+.001*x),1.); }`,
      blending: AdditiveBlending, transparent: true, depthWrite: false, depthTest: false, side: DoubleSide,
    });
    this.mesh = new Mesh(g, this.m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
  }
  update(f: Frame): void {
    this.mesh.visible = f.slashAge > 0.06 && f.slashAge < 0.31;
    const u = this.m.uniforms;
    u.at.value.copy(f.slashAt);
    u.age.value = f.slashAge;
    u.step.value = f.slashStep;
  }
}

/** Dust, ash or embers drifting through the arena; position is a pure function of time. */
export class Motes {
  readonly mesh: Points;
  private readonly m: ShaderMaterial;
  constructor(count: number, color: [number, number, number], size: number, rise: number, flicker: number) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute('seed', new BufferAttribute(seeds(count), 4));
    this.m = new ShaderMaterial({
      uniforms: { time: { value: 0 }, scale: { value: 720 }, color: { value: new Vector3(...color) } },
      vertexShader: /* glsl */ `attribute vec4 seed; uniform float time,scale; varying float a;
        void main(){ vec3 p=vec3(seed.x*24.-12.,mod(seed.y*9.+time*${rise.toFixed(2)}*(.4+seed.w),9.),seed.z*22.-13.);
          p.x+=sin(time*.6*(.5+seed.w)+seed.y*20.)*.7; p.z+=cos(time*.5+seed.x*20.)*.6; vec4 v=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*v;
          a=smoothstep(0.,.8,p.y)*smoothstep(9.,6.,p.y)*mix(1.,.5+.5*sin(time*(5.+seed.w*9.)+seed.x*40.),${flicker.toFixed(2)})*smoothstep(1.,3.,-v.z); gl_PointSize=max(1.2,${size.toFixed(3)}*(.4+seed.w)*scale/-v.z); }`,
      fragmentShader: /* glsl */ `uniform vec3 color; varying float a; void main(){ vec2 q=gl_PointCoord*2.-1.; gl_FragColor=vec4(color*a*exp(-dot(q,q)*3.),1.); }`,
      blending: AdditiveBlending, transparent: true, depthWrite: false,
    });
    this.mesh = new Points(g, this.m);
    this.mesh.frustumCulled = false;
  }
  update(time: number, height: number): void {
    this.m.uniforms.time.value = time;
    this.m.uniforms.scale.value = height;
  }
}
