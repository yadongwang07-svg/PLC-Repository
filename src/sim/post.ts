// 后期通道：场景(4×MSAA, HDR) → 两档半径环境光遮蔽 → 薄雾 → 辉光 → 色调映射与调色
import * as THREE from 'three'; import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
const VS = 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,1.,1.);}';
/* 位置必须按深度纹素的中心来还原：半分辨率像素正好落在两个纹素中间，直接用 uv 还原，斜看墙面会出现一条条竖纹 */ const COMMON = 'varying vec2 u;uniform sampler2D tD;uniform mat4 iP;uniform vec2 px;vec3 P(vec2 c){ivec2 s=textureSize(tD,0),i=clamp(ivec2(floor(c*vec2(s))),ivec2(0),s-1);float d=texelFetch(tD,i,0).x;vec4 v=iP*vec4(vec3((vec2(i)+.5)/vec2(s),d)*2.-1.,1.);return v.xyz/v.w;}float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}';
export class ScenePass extends Pass {
  rt: THREE.WebGLRenderTarget; a: THREE.WebGLRenderTarget; b: THREE.WebGLRenderTarget; mA: THREE.ShaderMaterial; mB: THREE.ShaderMaterial; mC: THREE.ShaderMaterial; fs = new FullScreenQuad(); haze = new THREE.Color(.5, .53, .55); dens = .0007;
  constructor(public scene: THREE.Scene, public cam: THREE.PerspectiveCamera, samples: number) {
    super(); this.rt = new THREE.WebGLRenderTarget(4, 4, { samples: 4, type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) }); const o = { type: THREE.UnsignedByteType, depthBuffer: false }; this.a = new THREE.WebGLRenderTarget(4, 4, o); this.b = new THREE.WebGLRenderTarget(4, 4, o);
    const U = () => ({ tD: { value: this.rt.depthTexture }, iP: { value: new THREE.Matrix4() }, P0: { value: new THREE.Matrix4() }, iV: { value: new THREE.Matrix4() }, px: { value: new THREE.Vector2() }, tA: { value: null as any }, dir: { value: new THREE.Vector2() }, tC: { value: this.rt.texture }, hz: { value: this.haze }, hd: { value: 0 } });
    this.mA = new THREE.ShaderMaterial({ uniforms: U(), vertexShader: VS, depthTest: false, depthWrite: false, fragmentShader: `${COMMON}uniform mat4 P0;
      void main(){float d0=texture2D(tD,u).x;if(d0>=.99999){gl_FragColor=vec4(1.);return;}vec3 p=P(u);vec3 r=P(u+vec2(px.x,0.)),l=P(u-vec2(px.x,0.)),t=P(u+vec2(0.,px.y)),b=P(u-vec2(0.,px.y));
      vec3 dx=abs(r.z-p.z)<abs(p.z-l.z)?r-p:p-l,dy=abs(t.z-p.z)<abs(p.z-b.z)?t-p:p-b;vec3 n=normalize(cross(dx,dy));float j=ign(gl_FragCoord.xy),a0=j*6.2831,as=px.x/px.y;vec2 o=vec2(0.),w=vec2(1e-4);p+=n*(-p.z)*.0015;
      for(int i=0;i<${samples};i++){float e=mod(float(i),2.);float R=e<.5?.28:1.5;float rp=clamp(R*P0[1][1]/-p.z*.5,.003,.3);float k=(float(i)+.5+(j-.5)*.8)/${samples}.;k*=k<.5&&e>.5?1.:1.;float a=a0+float(i)*2.39996;vec2 q=u+vec2(cos(a)*as,sin(a))*rp*max(k,.06);if(q.x<0.||q.x>1.||q.y<0.||q.y>1.)continue;vec3 v=P(q)-p;float L=length(v)+1e-4;float f=max(0.,dot(n,v)/L-(e<.5?.1:.06))*smoothstep(R*1.5,R*.1,L);if(e<.5){o.x+=f;w.x+=1.;}else{o.y+=f;w.y+=1.;}}
      vec2 q=1.-clamp(o/w*vec2(1.75,1.9),0.,1.);gl_FragColor=vec4(q.x*q.y);}` });
    this.mB = new THREE.ShaderMaterial({ uniforms: U(), vertexShader: VS, depthTest: false, depthWrite: false, fragmentShader: `${COMMON}uniform sampler2D tA;uniform vec2 dir;void main(){float z=P(u).z;float s=0.,w=0.;for(int i=-3;i<=3;i++){vec2 c=u+dir*px*float(i)*1.4;float q=exp(-abs(P(c).z-z)*10./max(1.,-z*.25))*(1.-abs(float(i))*.18);s+=texture2D(tA,c).x*q;w+=q;}gl_FragColor=vec4(s/w);}` });
    this.mC = new THREE.ShaderMaterial({ uniforms: U(), vertexShader: VS, depthTest: false, depthWrite: false, fragmentShader: `${COMMON}uniform sampler2D tC,tA;uniform vec3 hz;uniform float hd;void main(){vec4 c=texture2D(tC,u);float d0=texture2D(tD,u).x;if(d0>=.99999){gl_FragColor=c;return;}vec2 h=px*.5;float z0=max(P(u).z,max(max(P(u+vec2(h.x,0.)).z,P(u-vec2(h.x,0.)).z),max(P(u+vec2(0.,h.y)).z,P(u-vec2(0.,h.y)).z)));vec2 sa=u/px-.5,fa=fract(sa),ba=(floor(sa)+.5)*px;float a=0.,wa=1e-4;for(int i=0;i<4;i++){vec2 e=vec2(float(i%2),float(i/2)),q=ba+e*px;vec2 m=mix(1.-fa,fa,e);float w=(m.x*m.y+.02)*exp(-abs(P(q).z-z0)*18./max(1.,-z0*.3));a+=texture2D(tA,q).x*w;wa+=w;}a=wa<.003?1.:a/wa;float l=dot(c.rgb,vec3(.3,.6,.1));a=mix(a,1.,smoothstep(1.4,4.,l));c.rgb*=pow(vec3(a),vec3(1.,1.03,1.07));vec3 p=P(u);
      float L=length(p);c.rgb=mix(c.rgb,hz*1.12,1.-exp(-max(0.,L-6.)*hd));gl_FragColor=c;}` }); this.needsSwap = true;
  }
  setSize(w: number, h: number) { this.rt.setSize(w, h); const a = Math.max(2, w >> 1), b = Math.max(2, h >> 1); this.a.setSize(a, b); this.b.setSize(a, b); }
  render(r: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget) {
    r.setRenderTarget(this.rt); r.clear(); r.render(this.scene, this.cam); const px = new THREE.Vector2(1 / this.a.width, 1 / this.a.height); for (const m of [this.mA, this.mB, this.mC]) { m.uniforms.iP.value.copy(this.cam.projectionMatrixInverse); m.uniforms.P0.value.copy(this.cam.projectionMatrix); m.uniforms.iV.value.copy(this.cam.matrixWorld); m.uniforms.px.value.copy(px); } this.mC.uniforms.hd.value = this.dens;
    const go = (m: THREE.ShaderMaterial, t: THREE.WebGLRenderTarget | null) => { this.fs.material = m; r.setRenderTarget(t); this.fs.render(r); }; go(this.mA, this.a); this.mB.uniforms.tA.value = this.a.texture; this.mB.uniforms.dir.value.set(1, 0); go(this.mB, this.b); this.mB.uniforms.tA.value = this.b.texture; this.mB.uniforms.dir.value.set(0, 1); go(this.mB, this.a); this.mC.uniforms.tA.value = this.a.texture; go(this.mC, this.renderToScreen ? null : write);
  }
  dispose() { this.rt.dispose(); this.a.dispose(); this.b.dispose(); this.mA.dispose(); this.mB.dispose(); this.mC.dispose(); this.fs.dispose(); }
}
/** 输出：曝光 → 中性色调映射 → S 曲线与饱和度 → 轻锐化、暗角、抖动防色带 */
export class GradePass extends Pass {
  m: THREE.ShaderMaterial; fs = new FullScreenQuad(); constructor() {
    super(); this.m = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, px: { value: new THREE.Vector2(1, 1) }, ex: { value: 1 } }, vertexShader: VS, depthTest: false, depthWrite: false, toneMapped: false, fragmentShader: `varying vec2 u;uniform sampler2D t;uniform vec2 px;uniform float ex;
      vec3 tm(vec3 c){c=max(c,0.)*ex;float x=min(c.r,min(c.g,c.b));float o=x<.08?x-6.25*x*x:.04;c-=o;float p=max(c.r,max(c.g,c.b));if(p<.72)return c;float d=.28;float n=1.-d*d/(p+d-.72);c*=n/p;float g=1.-1./(.12*(p-n)+1.);return mix(c,vec3(n),g);}
      vec3 S(vec2 o){vec3 c=tm(texture2D(t,u+o*px).rgb);return mix(12.92*c,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));}
      void main(){vec3 c=S(vec2(0.)),a=S(vec2(1.,0.)),b=S(vec2(-1.,0.)),d=S(vec2(0.,1.)),e=S(vec2(0.,-1.));vec3 mn=min(c,min(min(a,b),min(d,e))),mx=max(c,max(max(a,b),max(d,e)));c=clamp(c+(c*4.-a-b-d-e)*.11,mn,mx);
      vec3 s=c*c*(3.-2.*c);c=mix(c,s,.46);float l=dot(c,vec3(.299,.587,.114));c=mix(vec3(l),c,1.1);c*=mix(vec3(.985,1.,1.02),vec3(1.015,1.,.985),smoothstep(.1,.8,l));vec2 q=u-.5;c*=1.-dot(q,q)*.3;float n=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));gl_FragColor=vec4(c+(n-.5)/255.,1.);}` });
  }
  setSize(w: number, h: number) { this.m.uniforms.px.value.set(1 / w, 1 / h); }
  render(r: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) { this.m.uniforms.t.value = read.texture; this.m.uniforms.ex.value = r.toneMappingExposure; this.fs.material = this.m; r.setRenderTarget(this.renderToScreen ? null : write); this.fs.render(r); }
  dispose() { this.m.dispose(); this.fs.dispose(); }
}
/** 阴影：同一方向两张阴影图（近处细、远处粗），离地近的遮挡边缘清楚，挂得越高的东西影子越虚 */
export function patchShadows() {
  const C = THREE.ShaderChunk as any; if (C.pfDone) return; C.pfDone = 1;
  C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace(/#endif\s*$/, `
  #if NUM_DIR_LIGHT_SHADOWS == 2 && defined( SHADOWMAP_TYPE_PCF )
  vec2 pfRpb( vec3 c, float um ){ vec3 dx = dFdx( c ), dy = dFdy( c ); float d = dx.x * dy.y - dx.y * dy.x; if ( abs( d ) < 1e-14 ) return vec2( 0. ); vec2 g = vec2( dy.y * dx.z - dx.y * dy.z, dx.x * dy.z - dy.x * dx.z ) / d; float m = um * 5. / 80., l = length( g ); return l > m ? g * m / l : g; }
  float pfNar( sampler2DShadow m, vec3 c, float um, float phi, vec2 rp ){ const float dz = .42 / 80.; float n0 = 0., n1 = 0.; for ( int i = 0; i < 6; i ++ ) { vec2 o = vogelDiskSample( i, 6, phi ) * .017 * um; float z = c.z + dot( rp, o ); n0 += 1. - texture( m, vec3( c.xy + o, z ) ); n1 += 1. - texture( m, vec3( c.xy + o, z - dz ) ); } return max( 0., n0 - n1 ) / 6.; }
  float pfShadow(){ vec3 a = vDirectionalShadowCoord[ 0 ].xyz, b = vDirectionalShadowCoord[ 1 ].xyz; float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2, ua = directionalLightShadows[ 0 ].shadowRadius, ub = directionalLightShadows[ 1 ].shadowRadius; vec2 ra = pfRpb( a, ua ), rb = pfRpb( b, ub ); a.z += directionalLightShadows[ 0 ].shadowBias; b.z += directionalLightShadows[ 1 ].shadowBias; vec2 e = abs( a.xy - .5 ) * 2., f = abs( b.xy - .5 ) * 2.; float k = max( e.x, e.y ), g = max( f.x, f.y ), o = 0., w = 0.;
    if ( directionalLightShadows[ 1 ].shadowIntensity < .5 ) { if ( k < 1. ) { for ( int i = 0; i < 5; i ++ ) { vec2 q = vogelDiskSample( i, 5, phi ) * .035 * ua; o += 1. - texture( directionalShadowMap[ 0 ], vec3( a.xy + q, a.z + dot( ra, q ) ) ); } return 1. - o * .2; } if ( g < 1. ) for ( int i = 0; i < 4; i ++ ) { vec2 q = vogelDiskSample( i, 4, phi ) * .05 * ub; o += 1. - texture( directionalShadowMap[ 1 ], vec3( b.xy + q, b.z + dot( rb, q ) ) ); } return 1. - o * .25; }
    if ( g >= 1. ) return 1.; if ( k < 1. ) o = pfNar( directionalShadowMap[ 0 ], a, ua, phi, ra ); if ( k > .88 ) o = mix( o, pfNar( directionalShadowMap[ 1 ], b, ub, phi, rb ), smoothstep( .88, .99, k ) );
    for ( int i = 0; i < 16; i ++ ) { vec2 q = vogelDiskSample( i, 16, phi ) * .18 * ub; w += 1. - texture( directionalShadowMap[ 1 ], vec3( b.xy + q, b.z + dot( rb, q ) - .42 / 80. ) ); } return mix( 1. - clamp( o + w / 16., 0., 1. ), 1., smoothstep( .85, 1., g ) ); }
  #endif
#endif
`);
  const L = C.lights_fragment_begin as string, i = L.indexOf('#pragma unroll_loop_start', L.indexOf('( NUM_DIR_LIGHTS > 0 )')), j = L.indexOf('#pragma unroll_loop_end', i) + '#pragma unroll_loop_end'.length; const old = L.slice(i, j);
  C.lights_fragment_begin = L.slice(0, i) + `#if NUM_DIR_LIGHTS == 2
	directionalLight = directionalLights[ 0 ]; getDirectionalLightInfo( directionalLight, directLight );
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 2 && defined( SHADOWMAP_TYPE_PCF )
	if ( directLight.visible && receiveShadow ) directLight.color *= pfShadow();
	#endif
	RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	#else
	` + old + '\n\t#endif\n' + L.slice(j);
}
