// 自研环境光遮蔽通道：场景 → 深度重建 → 半分辨率 AO → 深度感知模糊 → 合成
import * as THREE from 'three'; import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
const VS = 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,1.,1.);}';
const COMMON = 'varying vec2 u;uniform sampler2D tD;uniform mat4 iP;uniform vec2 px;vec3 P(vec2 c){float d=texture2D(tD,c).x;vec4 v=iP*vec4(vec3(c,d)*2.-1.,1.);return v.xyz/v.w;}';
export class ScenePass extends Pass {
  rt: THREE.WebGLRenderTarget; a: THREE.WebGLRenderTarget; b: THREE.WebGLRenderTarget; mA: THREE.ShaderMaterial; mB: THREE.ShaderMaterial; mC: THREE.ShaderMaterial; fs = new FullScreenQuad();
  constructor(public scene: THREE.Scene, public cam: THREE.PerspectiveCamera, samples: number) {
    super(); this.rt = new THREE.WebGLRenderTarget(4, 4, { samples: 4, type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) }); const o = { type: THREE.UnsignedByteType, depthBuffer: false }; this.a = new THREE.WebGLRenderTarget(4, 4, o); this.b = new THREE.WebGLRenderTarget(4, 4, o);
    const U = () => ({ tD: { value: this.rt.depthTexture }, iP: { value: new THREE.Matrix4() }, P0: { value: new THREE.Matrix4() }, px: { value: new THREE.Vector2() }, tA: { value: null as any }, dir: { value: new THREE.Vector2() }, tC: { value: this.rt.texture } });
    this.mA = new THREE.ShaderMaterial({ uniforms: U(), vertexShader: VS, depthTest: false, depthWrite: false, fragmentShader: `${COMMON}uniform mat4 P0;
      float h(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
      void main(){float d0=texture2D(tD,u).x;if(d0>=.99999){gl_FragColor=vec4(1.);return;}vec3 p=P(u);vec3 r=P(u+vec2(px.x,0.)),l=P(u-vec2(px.x,0.)),t=P(u+vec2(0.,px.y)),b=P(u-vec2(0.,px.y));
      vec3 dx=abs(r.z-p.z)<abs(p.z-l.z)?r-p:p-l,dy=abs(t.z-p.z)<abs(p.z-b.z)?t-p:p-b;vec3 n=normalize(cross(dx,dy));float R=.5,o=0.,w=0.;float rp=R*P0[1][1]/-p.z*.5;rp=clamp(rp,.004,.22);float j=h(gl_FragCoord.xy),a0=j*6.2831;
      for(int i=0;i<${samples};i++){float k=(float(i)+.5+j*.5)/${samples}.;float a=a0+float(i)*2.39996;vec2 q=u+vec2(cos(a)*px.y/px.x*0.+cos(a)*(px.x/px.y),sin(a))*rp*k;vec3 v=P(q)-p;float L=length(v)+1e-4;float f=max(0.,dot(n,v)/L-.09);float rg=smoothstep(R*1.6,0.,L);o+=f*rg;w+=1.;}
      float ao=clamp(1.-o/w*2.1,0.,1.);gl_FragColor=vec4(ao);}` });
    this.mB = new THREE.ShaderMaterial({ uniforms: U(), vertexShader: VS, depthTest: false, depthWrite: false, fragmentShader: `${COMMON}uniform sampler2D tA;uniform vec2 dir;void main(){float z=P(u).z;float s=0.,w=0.;for(int i=-3;i<=3;i++){vec2 c=u+dir*px*float(i)*1.5;float q=exp(-abs(P(c).z-z)*9./max(1.,-z*.25))*(1.-abs(float(i))*.2);s+=texture2D(tA,c).x*q;w+=q;}gl_FragColor=vec4(s/w);}` });
    this.mC = new THREE.ShaderMaterial({ uniforms: U(), vertexShader: VS, depthTest: false, depthWrite: false, fragmentShader: `varying vec2 u;uniform sampler2D tC,tA;void main(){vec4 c=texture2D(tC,u);float a=texture2D(tA,u).x;float l=dot(c.rgb,vec3(.3,.6,.1));a=mix(a,1.,smoothstep(1.2,3.,l));vec2 q=u-.5;c.rgb*=a*(1.-dot(q,q)*.28);gl_FragColor=c;}` }); this.needsSwap = true;
  }
  setSize(w: number, h: number) { this.rt.setSize(w, h); const a = Math.max(2, w >> 1), b = Math.max(2, h >> 1); this.a.setSize(a, b); this.b.setSize(a, b); }
  render(r: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget) {
    r.setRenderTarget(this.rt); r.clear(); r.render(this.scene, this.cam); const px = new THREE.Vector2(1 / this.a.width, 1 / this.a.height); for (const m of [this.mA, this.mB]) { m.uniforms.iP.value.copy(this.cam.projectionMatrixInverse); m.uniforms.P0.value.copy(this.cam.projectionMatrix); m.uniforms.px.value.copy(px); }
    const go = (m: THREE.ShaderMaterial, t: THREE.WebGLRenderTarget | null) => { this.fs.material = m; r.setRenderTarget(t); this.fs.render(r); }; go(this.mA, this.a); this.mB.uniforms.tA.value = this.a.texture; this.mB.uniforms.dir.value.set(1, 0); go(this.mB, this.b); this.mB.uniforms.tA.value = this.b.texture; this.mB.uniforms.dir.value.set(0, 1); go(this.mB, this.a); this.mC.uniforms.tA.value = this.a.texture; go(this.mC, this.renderToScreen ? null : write);
  }
  dispose() { this.rt.dispose(); this.a.dispose(); this.b.dispose(); this.mA.dispose(); this.mB.dispose(); this.mC.dispose(); this.fs.dispose(); }
}
