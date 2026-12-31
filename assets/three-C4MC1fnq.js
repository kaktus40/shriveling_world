import{at as e,n as t,ot as n,t as r}from"./index-CXs3pzHf.js";import{B as i,Er as a,Ls as o,Q as s,Ut as c,V as l,Zr as u,d,et as f,na as p,oi as m,ss as h,ta as g,wo as _,xo as v,xr as y}from"./three.core-Cj_N4fgv.js";var b=`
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

${r}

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
`;function S(e){let t=new f(e.color);return new _({vertexShader:b,fragmentShader:x,side:e.doubleSide?2:0,uniforms:{u_startMode:{value:0},u_endMode:{value:0},u_blendT:{value:0},u_earthRadius:{value:n},u_isLonLat:{value:+!!e.isLonLat},u_pointSize:{value:e.pointSize??0},u_zCoeff:{value:1},u_color:{value:new o(t.r,t.g,t.b)},u_useVertexColor:{value:+!!e.useVertexColor},u_map:{value:e.texture??null},u_hasMap:{value:+!!e.texture},u_enableLighting:{value:+!!e.enableLighting},u_ambientIntensity:{value:.45},u_lightIntensity:{value:.75},u_lightDir:{value:new o(.55,.7,.45).normalize()},u_opacity:{value:1},u_maskUnderSaddle:{value:0}}})}function C(e,t,n,r){e.uniforms.u_ambientIntensity.value=t,e.uniforms.u_lightIntensity.value=n;let i=r*Math.PI/180;e.uniforms.u_lightDir.value.set(Math.cos(i)*.7,.7,Math.sin(i)*.7).normalize()}function w(e,t){e.uniforms.u_map.value=t,e.uniforms.u_hasMap.value=+!!t}function T(e,n,r=1){e.uniforms.u_startMode.value=t[n.start]??0,e.uniforms.u_endMode.value=t[n.end]??0,e.uniforms.u_blendT.value=Math.max(0,Math.min(1,n.percent/100)),e.uniforms.u_zCoeff.value=r}var E={countries:`sw-countries`,cones:`sw-cones`,corridors:`sw-corridors`,curves:`sw-curves`,cities:`sw-cities`};function D(t){let n=new Map,r=new Map,o=!1,b={},x=null,D=null,O=!0,k=`#ebdede`,A=!0,j=`#16a34a`,M=`#1000ff`,N=.45,P=.75,F=35,I={start:`globe`,end:`globe`,percent:0},L=1;function R(e){return e===`countries`?x:e===`cones`?O?D:null:e===`corridors`&&A?D:null}function z(e){if(typeof document>`u`)return;let t=new h;e.worldMapUrl&&t.load(e.worldMapUrl,e=>{e.colorSpace=v,e.wrapS=s,e.wrapT=s,x?.dispose(),x=e;let t=r.get(E.countries);t instanceof u&&t.material instanceof _&&w(t.material,e)},void 0,()=>{}),e.coneTextureUrl&&t.load(e.coneTextureUrl,e=>{e.colorSpace=v,e.wrapS=s,e.wrapT=s,D?.dispose(),D=e;let t=r.get(E.cones);t instanceof u&&t.material instanceof _&&w(t.material,O?e:null)},void 0,()=>{})}function B(e){let i=r.get(e);if(i){if(t.remove(i),i instanceof u||i instanceof a||i instanceof g){i.geometry.dispose();let e=i.material;if(Array.isArray(e))for(let t of e)t.dispose();else e.dispose()}r.delete(e),n.delete(e)}}function V(){for(let e of Array.from(r.keys()))B(e)}function H(o,s){let c=E[o],d=o===`curves`&&(s.isLineList??!s.uvs),h=o===`cities`,v=r.get(c),x={kind:o===`countries`?`country`:o===`cones`?`cone`:o===`cities`?`city`:`curve`,resourceGroup:c,entityCount:s.entityCount};if(v&&(h&&v instanceof g||d&&v instanceof a||!d&&!h&&v instanceof u)){let t=v.geometry.getAttribute(`position`),r=v.geometry.getIndex();if(t instanceof i&&t.array.length===s.vertices.length&&(h||r&&r.array.length===s.indices.length)){if(s.gpuProjected?t.array.set(s.vertices):e(s.vertices,t.array),t.needsUpdate=!0,s.colors&&s.colors.length>0){let e=v.geometry.getAttribute(`a_color`);e instanceof i&&e.array.length===s.colors.length?(e.array.set(s.colors),e.needsUpdate=!0):v.geometry.setAttribute(`a_color`,new i(new Float32Array(s.colors),3)),v.material instanceof _&&(v.material.uniforms.u_useVertexColor.value=1)}if(s.saddleMask&&s.saddleMask.length>0){let e=v.geometry.getAttribute(`a_saddleMask`);e instanceof i&&e.array.length===s.saddleMask.length?(e.array.set(s.saddleMask),e.needsUpdate=!0):v.geometry.setAttribute(`a_saddleMask`,new i(new Float32Array(s.saddleMask),1))}h||v.geometry.setDrawRange(0,s.drawIndexCount??s.indices.length),v.visible=!0,v.userData={...x,textures:b},n.set(c,x);return}}B(c);let w=new l,D=s.gpuProjected?new Float32Array(s.vertices):e(s.vertices);w.setAttribute(`position`,new i(D,3)),s.uvs&&s.uvs.length>0&&w.setAttribute(`uv`,new i(s.uvs,2)),s.colors&&s.colors.length>0&&w.setAttribute(`a_color`,new i(new Float32Array(s.colors),3)),s.saddleMask&&s.saddleMask.length>0&&w.setAttribute(`a_saddleMask`,new i(new Float32Array(s.saddleMask),1)),w.setIndex(new i(s.indices,1)),w.setDrawRange(0,s.drawIndexCount??s.indices.length);let O,A=o===`countries`?0xebdede:o===`cones`?new f(k).getHex():o===`cities`?0xef4444:new f(M).getHex();if(h){let e=s.gpuProjected?S({color:A,isLonLat:!!s.isLonLat,pointSize:7}):new p({color:A,size:7,sizeAttenuation:!1});e instanceof _&&T(e,I,L),O=new g(w,e)}else if(d){let e=s.gpuProjected?S({color:A,isLonLat:!!s.isLonLat,useVertexColor:!!(s.colors&&s.colors.length>0),texture:R(o)}):new y({color:A});e instanceof _&&(T(e,I,L),C(e,N,P,F)),O=new a(w,e)}else{s.gpuProjected||w.computeVertexNormals();let e=s.gpuProjected?S({color:A,isLonLat:!!s.isLonLat,doubleSide:!0,enableLighting:!0,useVertexColor:!!(s.colors&&s.colors.length>0),texture:R(o)}):new m({color:A,side:2});e instanceof _&&(T(e,I,L),C(e,N,P,F)),O=new u(w,e)}O.name=c,O.frustumCulled=!s.gpuProjected,O.userData={...x,textures:b},t.add(O),r.set(c,O),n.set(c,x)}return{renderer:`three`,resetScene(e){if(V(),b=e??{},z(b),!o){let e=new d(0xffffff,.65);e.name=`sw-ambient-light`;let n=new c(0xffffff,.85);n.name=`sw-directional-light`,n.position.set(1,2,1),t.add(e),t.add(n),o=!0}},applyPublishedOutputs(e){let t=[];for(let n of[`countries`,`cones`,`corridors`,`curves`,`cities`]){let i=e[n];if(i)H(n,i),t.push(n);else{let e=r.get(E[n]);e&&(e.visible=!1)}}return{renderer:`three`,appliedGroups:t}},setProjection(e,t=L){I=e,L=t;for(let n of r.values())(n instanceof u||n instanceof a||n instanceof g)&&n.material instanceof _&&T(n.material,e,t)},setConeAppearance(e){O=e.useTexture,k=e.colorHex;let t=e.opacity??1,n=+!!e.maskUnderSaddle,i=r.get(E.cones);if(i instanceof u&&i.material instanceof _){w(i.material,O?D:null);let e=new f(k);i.material.uniforms.u_color&&i.material.uniforms.u_color.value.set(e.r,e.g,e.b),i.material.uniforms.u_opacity&&(i.material.uniforms.u_opacity.value=t),i.material.uniforms.u_maskUnderSaddle&&(i.material.uniforms.u_maskUnderSaddle.value=n);let r=t<.999;i.material.transparent=r,i.material.depthWrite=!r,i.renderOrder=r?2:0,i.material.needsUpdate=!0}},setSaddleAppearance(e){A=e.useTexture,j=e.colorHex;let t=r.get(E.corridors);if(t instanceof u&&t.material instanceof _){w(t.material,A?D:null);let e=new f(j);t.material.uniforms.u_color&&t.material.uniforms.u_color.value.set(e.r,e.g,e.b)}},setCurveAppearance(e){M=e.colorHex;let t=r.get(E.curves);if(t instanceof a&&t.material instanceof _){let e=new f(M);t.material.uniforms.u_color&&t.material.uniforms.u_color.value.set(e.r,e.g,e.b)}},setLighting(e){N=e.ambient,P=e.intensity,F=e.azimuthDeg;for(let e of r.values())(e instanceof u||e instanceof a)&&e.material instanceof _&&C(e.material,N,P,F)},getPickingMetadata(e){return n.get(e)},clearPrimitives:V,dispose(){V(),x?.dispose(),x=null,D?.dispose(),D=null;let e=t.getObjectByName(`sw-ambient-light`);e&&t.remove(e);let n=t.getObjectByName(`sw-directional-light`);n&&t.remove(n),o=!1}}}export{D as createThreeSceneAdapter};