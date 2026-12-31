import{_ as e,d as t,f as n,g as r,h as i,m as a,n as o,p as s,r as c,s as l,t as u}from"./vendor-babylon-DN9JbVa-.js";import{n as d,t as f}from"./index-XsIDfNGf.js";import{n as p,t as m}from"./projection-glsl-CwSEZiRZ.js";var h=`swProjection`,g=!1,_=new WeakMap;function v(e){let t=_.get(e);return t||(t=u.CreateRGBATexture(new Uint8Array([255,255,255,255]),1,1,e,!1,!1),_.set(e,t)),t}function y(t,a,s){g||=(i.ShadersStore[`${h}VertexShader`]=`
precision highp float;
attribute vec3 position;
attribute vec2 uv;
attribute vec3 a_color;
attribute float a_saddleMask;
uniform mat4 worldViewProjection;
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

${m}

void main(void) {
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
  gl_Position = worldViewProjection * vec4(scenePos, 1.0);
  if (u_pointSize > 0.0) {
    gl_PointSize = u_pointSize;
  }
}
`,i.ShadersStore[`${h}FragmentShader`]=`
precision highp float;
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

void main(void) {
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
`,!0);let c=new o(t,a,h,{attributes:[`position`,`uv`,`a_color`,`a_saddleMask`],uniforms:[`worldViewProjection`,`u_startMode`,`u_endMode`,`u_blendT`,`u_earthRadius`,`u_isLonLat`,`u_pointSize`,`u_zCoeff`,`u_color`,`u_useVertexColor`,`u_hasMap`,`u_enableLighting`,`u_ambientIntensity`,`u_lightIntensity`,`u_lightDir`,`u_opacity`,`u_maskUnderSaddle`],samplers:[`u_map`]});return c.backFaceCulling=!s.doubleSide,s.lineList&&(c.fillMode=n.LineListDrawMode),s.pointSize&&s.pointSize>0&&(c.pointsCloud=!0,c.pointSize=s.pointSize),c.setInt(`u_startMode`,0),c.setInt(`u_endMode`,0),c.setFloat(`u_blendT`,0),c.setFloat(`u_earthRadius`,d),c.setInt(`u_isLonLat`,+!!s.isLonLat),c.setFloat(`u_pointSize`,s.pointSize??0),c.setFloat(`u_zCoeff`,1),c.setColor3(`u_color`,r.FromHexString(s.colorHex)),c.setInt(`u_useVertexColor`,+!!s.useVertexColor),c.setInt(`u_enableLighting`,+!!s.enableLighting),c.setFloat(`u_ambientIntensity`,.45),c.setFloat(`u_lightIntensity`,.75),c.setVector3(`u_lightDir`,new e(.55,.7,.45).normalize()),c.setFloat(`u_opacity`,1),c.setInt(`u_maskUnderSaddle`,0),s.texture?(c.setTexture(`u_map`,s.texture),c.setInt(`u_hasMap`,1)):(c.setTexture(`u_map`,v(a)),c.setInt(`u_hasMap`,0)),c}function b(t,n,r,i){t.setFloat(`u_ambientIntensity`,n),t.setFloat(`u_lightIntensity`,r);let a=i*Math.PI/180;t.setVector3(`u_lightDir`,new e(Math.cos(a)*.7,.7,Math.sin(a)*.7).normalize())}function x(e,t){t?(e.setTexture(`u_map`,t),e.setInt(`u_hasMap`,1)):(e.setTexture(`u_map`,v(e.getScene())),e.setInt(`u_hasMap`,0))}function S(e,t,n=1){e.setInt(`u_startMode`,p[t.start]??0),e.setInt(`u_endMode`,p[t.end]??0),e.setFloat(`u_blendT`,Math.max(0,Math.min(1,t.percent/100))),e.setFloat(`u_zCoeff`,n)}var C={countries:`sw-countries`,cones:`sw-cones`,corridors:`sw-corridors`,curves:`sw-curves`,cities:`sw-cities`},w={countries:`#ebdede`,cones:`#ebdede`,corridors:`#16a34a`,curves:`#1000ff`,cities:`#ef4444`};function T(e){return typeof e.upsertMesh==`function`}function E(n){let i=new Map,o=new Map,u=new Map,d=null,p=!1,m=null,h=null,g=!0,_=`#ebdede`,v=!0,E=`#16a34a`,D=`#1000ff`,O=.45,k=.75,A=35,j={start:`globe`,end:`globe`,percent:0},M=1,N={};function P(e){if(!(T(n)||typeof document>`u`)){if(e.worldMapUrl){m?.dispose(),m=new l(e.worldMapUrl,n);let t=u.get(C.countries);t&&x(t,m)}if(e.coneTextureUrl){h?.dispose(),h=new l(e.coneTextureUrl,n);let t=u.get(C.cones);t&&x(t,g?h:null)}}}function F(e){if(T(n))n.removeMesh(e);else{let t=o.get(e);t&&(t.dispose(),o.delete(e));let n=u.get(e);n&&(n.dispose(),u.delete(e))}i.delete(e)}function I(){for(let e of Array.from(i.keys()))F(e)}function L(e,r){let c=C[e],l={kind:e===`countries`?`country`:e===`cones`?`cone`:e===`cities`?`city`:`curve`,resourceGroup:c,entityCount:r.entityCount};if(T(n)){F(c);let e=r.gpuProjected?r.vertices:f(r.vertices);n.upsertMesh(c,{positions:e,indices:r.indices,uvs:r.uvs,metadata:l})}else{let i=r.gpuProjected?r.vertices:f(r.vertices),d=r.drawIndexCount??r.indices.length,p=o.get(c),x=u.get(c),C=!!r.isLineList;if(p&&p.getTotalVertices()===i.length/3&&p.getTotalIndices()===r.indices.length&&!!x==!!r.gpuProjected&&(!x||x.fillMode===5===C))p.updateVerticesData(a.PositionKind,i,!1),r.colors&&r.colors.length>0&&(p.isVerticesDataPresent(`a_color`)?p.updateVerticesData(`a_color`,r.colors,!1):p.setVerticesData(`a_color`,r.colors,!1,3),x?.setInt(`u_useVertexColor`,1)),r.saddleMask&&r.saddleMask.length>0&&(p.isVerticesDataPresent(`a_saddleMask`)?p.updateVerticesData(`a_saddleMask`,r.saddleMask,!1):p.setVerticesData(`a_saddleMask`,r.saddleMask,!1,1)),p.subMeshes.length>0&&(p.subMeshes[0].indexCount=d),p.isVisible=!0,p.metadata=l;else{F(c);let a=new t(c,n),f=new s;if(f.positions=i,f.indices=r.indices,r.uvs&&r.uvs.length>0&&(f.uvs=r.uvs),f.applyToMesh(a,!0),r.colors&&r.colors.length>0&&a.setVerticesData(`a_color`,r.colors,!1,3),r.saddleMask&&r.saddleMask.length>0&&a.setVerticesData(`a_saddleMask`,r.saddleMask,!1,1),a.subMeshes.length>0&&(a.subMeshes[0].indexCount=d),r.gpuProjected){let t=y(`${c}-shader`,n,{colorHex:e===`cones`?_:e===`curves`?D:w[e],isLonLat:!!r.isLonLat,doubleSide:e===`countries`||e===`cones`,enableLighting:e===`countries`||e===`cones`,useVertexColor:!!(r.colors&&r.colors.length>0),lineList:C,pointSize:e===`cities`?7:0,texture:function(e){return e===`countries`?m:e===`cones`?g?h:null:e===`corridors`&&v?h:null}(e)});S(t,j,M),b(t,O,k,A),a.material=t,a.alwaysSelectAsActiveMesh=!0,u.set(c,t)}a.metadata=l,o.set(c,a)}}i.set(c,l)}return{renderer:`babylon`,resetScene(t){I(),N=t??{},P(N),p||=(T(n)?n.addLightName(`sw-hemispheric-light`):d=new c(`sw-hemispheric-light`,new e(0,1,0),n),!0)},applyPublishedOutputs(e){let t=[];for(let r of[`countries`,`cones`,`corridors`,`curves`,`cities`]){let i=e[r];if(i)L(r,i),t.push(r);else if(!T(n)){let e=o.get(C[r]);e&&(e.isVisible=!1)}}return{renderer:`babylon`,appliedGroups:t}},setProjection(e,t=M){j=e,M=t;for(let n of u.values())S(n,e,t)},setConeAppearance(e){g=e.useTexture,_=e.colorHex;let t=e.opacity??1,n=+!!e.maskUnderSaddle,i=u.get(C.cones);i&&(x(i,g?h:null),i.setColor3(`u_color`,r.FromHexString(_)),i.setFloat(`u_opacity`,t),i.setInt(`u_maskUnderSaddle`,n),i.alpha=t);let a=o.get(C.cones);a&&(a.renderingGroupId=+(t<.999))},setSaddleAppearance(e){v=e.useTexture,E=e.colorHex;let t=u.get(C.corridors);t&&(x(t,v?h:null),t.setColor3(`u_color`,r.FromHexString(E)))},setCurveAppearance(e){D=e.colorHex;let t=u.get(C.curves);t&&t.setColor3(`u_color`,r.FromHexString(D))},setLighting(e){O=e.ambient,k=e.intensity,A=e.azimuthDeg;for(let e of u.values())b(e,O,k,A)},getPickingMetadata(e){return i.get(e)},clearPrimitives:I,dispose(){I(),m?.dispose(),m=null,h?.dispose(),h=null,d&&=(d.dispose(),null),p=!1}}}export{E as createBabylonSceneAdapter};