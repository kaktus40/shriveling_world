import{n as e,t}from"./index-XsIDfNGf.js";import{_ as n,a as r,b as i,c as a,d as o,f as s,g as c,h as l,i as u,m as d,o as f,p,r as m,s as h,v as g,y as _}from"./vendor-three-DHi_X_Gw.js";import{n as v,t as y}from"./projection-glsl-CwSEZiRZ.js";var b=`
attribute vec3 a_color;
attribute float a_saddleMask;
uniform int u_startMode;
uniform int u_endMode;
uniform float u_blendT;
uniform float u_earthRadius;
uniform int u_isLonLat;
uniform float u_pointSize;
uniform float u_zCoeff;

varying vec2 vUv;
varying vec3 vColor;
varying vec3 vWorldPos;
varying float vSaddleMask;

${y}

void main() {
  vUv = uv;
  vColor = a_color;
  vSaddleMask = a_saddleMask;
  vec3 scenePos = computeProjectedScenePos(
    position,
    u_startMode,
    u_endMode,
    u_blendT,
    u_earthRadius,
    u_isLonLat,
    u_zCoeff
  );
  vWorldPos = scenePos;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(scenePos, 1.0);
  if (u_pointSize > 0.0) {
    gl_PointSize = u_pointSize;
  }
}
`,x=`
uniform vec3 u_color;
uniform int u_useVertexColor;
uniform sampler2D u_map;
uniform int u_hasMap;
uniform int u_enableLighting;
uniform float u_ambientIntensity;
uniform float u_lightIntensity;
uniform vec3 u_lightDir;
uniform float u_opacity;
uniform int u_maskUnderSaddle;
varying vec2 vUv;
varying vec3 vColor;
varying vec3 vWorldPos;
varying float vSaddleMask;

void main() {
  if (u_maskUnderSaddle == 1 && vSaddleMask > 0.5) {
    discard;
  }
  vec3 baseColor = u_hasMap == 1
    ? texture2D(u_map, vUv).rgb
    : (u_useVertexColor == 1 ? vColor : u_color);
  if (u_enableLighting == 1) {
    vec3 dx = dFdx(vWorldPos);
    vec3 dy = dFdy(vWorldPos);
    vec3 n = cross(dx, dy);
    float nLen = length(n);
    float diff = nLen > 1e-4 ? abs(dot(n / nLen, normalize(u_lightDir))) : 1.0;
    float shade = clamp(u_ambientIntensity + u_lightIntensity * diff, 0.0, 1.6);
    gl_FragColor = vec4(baseColor * shade, u_opacity);
  } else {
    gl_FragColor = vec4(baseColor, u_opacity);
  }
}
`;function S(t){let n=new h(t.color);return new g({vertexShader:b,fragmentShader:x,side:t.doubleSide?2:0,uniforms:{u_startMode:{value:0},u_endMode:{value:0},u_blendT:{value:0},u_earthRadius:{value:e},u_isLonLat:{value:+!!t.isLonLat},u_pointSize:{value:t.pointSize??0},u_zCoeff:{value:1},u_color:{value:new i(n.r,n.g,n.b)},u_useVertexColor:{value:+!!t.useVertexColor},u_map:{value:t.texture??null},u_hasMap:{value:+!!t.texture},u_enableLighting:{value:+!!t.enableLighting},u_ambientIntensity:{value:.45},u_lightIntensity:{value:.75},u_lightDir:{value:new i(.55,.7,.45).normalize()},u_opacity:{value:1},u_maskUnderSaddle:{value:0}}})}function C(e,t,n,r){e.uniforms.u_ambientIntensity.value=t,e.uniforms.u_lightIntensity.value=n;let i=r*Math.PI/180;e.uniforms.u_lightDir.value.set(Math.cos(i)*.7,.7,Math.sin(i)*.7).normalize()}function w(e,t){e.uniforms.u_map.value=t,e.uniforms.u_hasMap.value=+!!t}function T(e,t,n=1){e.uniforms.u_startMode.value=v[t.start]??0,e.uniforms.u_endMode.value=v[t.end]??0,e.uniforms.u_blendT.value=Math.max(0,Math.min(1,t.percent/100)),e.uniforms.u_zCoeff.value=n}var E={countries:`sw-countries`,cones:`sw-cones`,corridors:`sw-corridors`,curves:`sw-curves`,cities:`sw-cities`};function D(e){let i=new Map,v=new Map,y=!1,b={},x=null,D=null,O=!0,k=`#ebdede`,A=!0,j=`#16a34a`,M=`#1000ff`,N=.45,P=.75,F=35,I={start:`globe`,end:`globe`,percent:0},L=1;function R(e){return e===`countries`?x:e===`cones`?O?D:null:e===`corridors`&&A?D:null}function z(e){if(typeof document>`u`)return;let t=new _;e.worldMapUrl&&t.load(e.worldMapUrl,e=>{e.colorSpace=n,e.wrapS=f,e.wrapT=f,x?.dispose(),x=e;let t=v.get(E.countries);t instanceof p&&t.material instanceof g&&w(t.material,e)},void 0,()=>{}),e.coneTextureUrl&&t.load(e.coneTextureUrl,e=>{e.colorSpace=n,e.wrapS=f,e.wrapT=f,D?.dispose(),D=e;let t=v.get(E.cones);t instanceof p&&t.material instanceof g&&w(t.material,O?e:null)},void 0,()=>{})}function B(t){let n=v.get(t);if(n){if(e.remove(n),n instanceof p||n instanceof s||n instanceof l){n.geometry.dispose();let e=n.material;if(Array.isArray(e))for(let t of e)t.dispose();else e.dispose()}v.delete(t),i.delete(t)}}function V(){for(let e of Array.from(v.keys()))B(e)}function H(n,a){let f=E[n],m=n===`curves`&&(a.isLineList??!a.uvs),_=n===`cities`,y=v.get(f),x={kind:n===`countries`?`country`:n===`cones`?`cone`:n===`cities`?`city`:`curve`,resourceGroup:f,entityCount:a.entityCount};if(y&&(_&&y instanceof l||m&&y instanceof s||!m&&!_&&y instanceof p)){let e=y.geometry.getAttribute(`position`),n=y.geometry.getIndex();if(e instanceof u&&e.array.length===a.vertices.length&&(_||n&&n.array.length===a.indices.length)){if(a.gpuProjected?e.array.set(a.vertices):t(a.vertices,e.array),e.needsUpdate=!0,a.colors&&a.colors.length>0){let e=y.geometry.getAttribute(`a_color`);e instanceof u&&e.array.length===a.colors.length?(e.array.set(a.colors),e.needsUpdate=!0):y.geometry.setAttribute(`a_color`,new u(new Float32Array(a.colors),3)),y.material instanceof g&&(y.material.uniforms.u_useVertexColor.value=1)}if(a.saddleMask&&a.saddleMask.length>0){let e=y.geometry.getAttribute(`a_saddleMask`);e instanceof u&&e.array.length===a.saddleMask.length?(e.array.set(a.saddleMask),e.needsUpdate=!0):y.geometry.setAttribute(`a_saddleMask`,new u(new Float32Array(a.saddleMask),1))}_||y.geometry.setDrawRange(0,a.drawIndexCount??a.indices.length),y.visible=!0,y.userData={...x,textures:b},i.set(f,x);return}}B(f);let w=new r,D=a.gpuProjected?new Float32Array(a.vertices):t(a.vertices);w.setAttribute(`position`,new u(D,3)),a.uvs&&a.uvs.length>0&&w.setAttribute(`uv`,new u(a.uvs,2)),a.colors&&a.colors.length>0&&w.setAttribute(`a_color`,new u(new Float32Array(a.colors),3)),a.saddleMask&&a.saddleMask.length>0&&w.setAttribute(`a_saddleMask`,new u(new Float32Array(a.saddleMask),1)),w.setIndex(new u(a.indices,1)),w.setDrawRange(0,a.drawIndexCount??a.indices.length);let O,A=n===`countries`?0xebdede:n===`cones`?new h(k).getHex():n===`cities`?0xef4444:new h(M).getHex();if(_){let e=a.gpuProjected?S({color:A,isLonLat:!!a.isLonLat,pointSize:7}):new c({color:A,size:7,sizeAttenuation:!1});e instanceof g&&T(e,I,L),O=new l(w,e)}else if(m){let e=a.gpuProjected?S({color:A,isLonLat:!!a.isLonLat,useVertexColor:!!(a.colors&&a.colors.length>0),texture:R(n)}):new o({color:A});e instanceof g&&(T(e,I,L),C(e,N,P,F)),O=new s(w,e)}else{a.gpuProjected||w.computeVertexNormals();let e=a.gpuProjected?S({color:A,isLonLat:!!a.isLonLat,doubleSide:!0,enableLighting:!0,useVertexColor:!!(a.colors&&a.colors.length>0),texture:R(n)}):new d({color:A,side:2});e instanceof g&&(T(e,I,L),C(e,N,P,F)),O=new p(w,e)}O.name=f,O.frustumCulled=!a.gpuProjected,O.userData={...x,textures:b},e.add(O),v.set(f,O),i.set(f,x)}return{renderer:`three`,resetScene(t){if(V(),b=t??{},z(b),!y){let t=new m(0xffffff,.65);t.name=`sw-ambient-light`;let n=new a(0xffffff,.85);n.name=`sw-directional-light`,n.position.set(1,2,1),e.add(t),e.add(n),y=!0}},applyPublishedOutputs(e){let t=[];for(let n of[`countries`,`cones`,`corridors`,`curves`,`cities`]){let r=e[n];if(r)H(n,r),t.push(n);else{let e=v.get(E[n]);e&&(e.visible=!1)}}return{renderer:`three`,appliedGroups:t}},setProjection(e,t=L){I=e,L=t;for(let n of v.values())(n instanceof p||n instanceof s||n instanceof l)&&n.material instanceof g&&T(n.material,e,t)},setConeAppearance(e){O=e.useTexture,k=e.colorHex;let t=e.opacity??1,n=+!!e.maskUnderSaddle,r=v.get(E.cones);if(r instanceof p&&r.material instanceof g){w(r.material,O?D:null);let e=new h(k);r.material.uniforms.u_color&&r.material.uniforms.u_color.value.set(e.r,e.g,e.b),r.material.uniforms.u_opacity&&(r.material.uniforms.u_opacity.value=t),r.material.uniforms.u_maskUnderSaddle&&(r.material.uniforms.u_maskUnderSaddle.value=n);let i=t<.999;r.material.transparent=i,r.material.depthWrite=!i,r.renderOrder=i?2:0,r.material.needsUpdate=!0}},setSaddleAppearance(e){A=e.useTexture,j=e.colorHex;let t=v.get(E.corridors);if(t instanceof p&&t.material instanceof g){w(t.material,A?D:null);let e=new h(j);t.material.uniforms.u_color&&t.material.uniforms.u_color.value.set(e.r,e.g,e.b)}},setCurveAppearance(e){M=e.colorHex;let t=v.get(E.curves);if(t instanceof s&&t.material instanceof g){let e=new h(M);t.material.uniforms.u_color&&t.material.uniforms.u_color.value.set(e.r,e.g,e.b)}},setLighting(e){N=e.ambient,P=e.intensity,F=e.azimuthDeg;for(let e of v.values())(e instanceof p||e instanceof s)&&e.material instanceof g&&C(e.material,N,P,F)},getPickingMetadata(e){return i.get(e)},clearPrimitives:V,dispose(){V(),x?.dispose(),x=null,D?.dispose(),D=null;let t=e.getObjectByName(`sw-ambient-light`);t&&e.remove(t);let n=e.getObjectByName(`sw-directional-light`);n&&e.remove(n),y=!1}}}export{D as createThreeSceneAdapter};