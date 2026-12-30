// The film itself. year-at-sea.mjs opens this page in Chrome and asks for one frame at a time.
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ALL_LIT, DISSOLVE, DURATION, LANE, LIFT, boatAt, cameraAt, clamp, countAt, layout, mix, monthAt, noise, riseAt, smooth } from "./story.js";

const options = new URLSearchParams(location.search);
const tall = options.get("shape") === "tall";
const [WIDTH, HEIGHT] = tall ? [900, 820] : [1664, 700];
const calendar = await (await fetch("/calendar.json")).json();
const lanterns = layout(calendar);

const rgb = (hex, gain = 1) => new THREE.Color(hex).multiplyScalar(gain);
// `from` is the opening light, `to` the light once every lantern burns.
const THEMES = {
  night: {
    page: "#0d1117",
    from: { zenith: rgb("#04101a"), horizon: rgb("#2a5566"), haze: rgb("#8fb4c2"), cloud: rgb("#2c4a58"), land: rgb("#0a1c25"), deep: rgb("#03121a"), light: rgb("#dbeaf0") },
    to: { zenith: rgb("#030b14"), horizon: rgb("#214858"), haze: rgb("#8fb4c2"), cloud: rgb("#264250"), land: rgb("#08171f"), deep: rgb("#020d14"), light: rgb("#dbeaf0") },
    stars: [1, 1], height: [0.205, 0.205], paper: 2.3, disc: 1.7, discSize: 0.0245, glitter: [2.6, 2.2], ambient: [0.2, 0.17],
  },
  evening: {
    page: "#ffffff",
    from: { zenith: rgb("#4a5f7d"), horizon: rgb("#f0924e"), haze: rgb("#ffc27a"), cloud: rgb("#c9604a"), land: rgb("#5a2f35"), deep: rgb("#0e2a38"), light: rgb("#ffd9a0") },
    to: { zenith: rgb("#101a38"), horizon: rgb("#7d4a5c"), haze: rgb("#ff9a5e"), cloud: rgb("#5d3850"), land: rgb("#1b1628"), deep: rgb("#06131f"), light: rgb("#ffb877") },
    stars: [0, 0.8], height: [0.125, -0.05], paper: 0.85, disc: 4, discSize: 0.03, glitter: [2, 1.4], ambient: [0.42, 0.3],
  },
};
const theme = THEMES[options.get("theme")];
if (!theme) throw new Error(`unknown theme: ${options.get("theme")}`);

const renderer = new THREE.WebGLRenderer({ preserveDrawingBuffer: true });
renderer.setSize(WIDTH, HEIGHT, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const actors = new THREE.Group(); // everything the water mirrors
scene.add(actors);
const camera = new THREE.PerspectiveCamera(40, WIDTH / HEIGHT, 0.1, 5000);
camera.rotation.order = "YXZ";

/* ---------- Sky ---------- */
const LIGHT_AT = -0.745; // azimuth of the moon or the sun
const lightDir = new THREE.Vector3();
const sky = {
  uTime: { value: 0 }, uLight: { value: lightDir }, uStars: { value: 1 }, uDisc: { value: theme.disc }, uDiscSize: { value: theme.discSize },
  ...Object.fromEntries(Object.keys(theme.from).map((name) => [`u_${name}`, { value: new THREE.Color() }])),
};
const SKY = /* glsl */ `
uniform float uTime, uStars, uDisc, uDiscSize;
uniform vec3 uLight, u_zenith, u_horizon, u_haze, u_cloud, u_land, u_deep, u_light;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float value(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * value(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 5.3; a *= .5; } return s; }
// Air: the gradient and the glow round the light, without clouds, stars or disc.
vec3 air(vec3 d) {
  float y = max(d.y, 0.);
  vec3 c = mix(u_horizon, u_zenith, 1. - exp(-y * 5.2));
  float m = max(dot(d, uLight), 0.);
  return c + u_haze * (pow(m, 9.) * .10 + pow(m, 60.) * .16 + pow(m, 700.) * .45) * smoothstep(-.05, .02, d.y);
}
// Two volcanoes and low hills far behind the sea, as over the Java coast.
float cone(float az, float at, float width, float height) { float x = abs(az - at) / width; return height * max(0., pow(max(0., 1. - x), 1.7) * 1.08 - .08 * smoothstep(.05, 0., x)); }
float ridge(float az, float grain) {
  float big = max(cone(az, ${(LIGHT_AT + 0.4).toFixed(3)}, .36, .092), cone(az, ${(LIGHT_AT - 0.43).toFixed(3)}, .30, .060));
  float low = .004 + .012 * value(vec2(az * 9., 3.)) * smoothstep(.12, .5, abs(az - (${LIGHT_AT.toFixed(3)})));
  return max(big, low) + grain * .0035 * value(vec2(az * 90., 1.));
}
vec3 withLand(vec3 c, vec3 d, float soft) {
  float az = atan(d.x, -d.z), h = ridge(az, 1.);
  float inside = smoothstep(-soft, soft, h - d.y);
  return mix(c, mix(u_horizon * .62 + u_haze * .02, u_land, smoothstep(-.01, .09, d.y) * .75 + .2), inside);
}
vec3 fullSky(vec3 d) {
  vec3 c = air(d);
  float m = dot(d, uLight), angle = acos(clamp(m, -1., 1.));
  vec2 q = vec2(atan(d.x, -d.z) * 2.1, d.y * 9.);
  float cloud = smoothstep(.46, .78, fbm(q + vec2(uTime * .006, 0.)) + .10 * fbm(q * 4.)) * smoothstep(.02, .10, d.y) * smoothstep(.62, .2, d.y);
  vec2 g = vec2(atan(d.x, -d.z), d.y) * 170.; vec2 id = floor(g); float s = hash(id);
  vec2 at = fract(g) - .5 - (vec2(hash(id + 7.), hash(id + 13.)) - .5) * .6;
  float star = smoothstep(.17 + .13 * hash(id + 3.), 0., length(at)) * step(.962, s) * (.25 + 1.6 * pow(hash(id + 21.), 5.));
  star *= .75 + .25 * sin(uTime * (1. + 2. * hash(id + 5.)) + s * 900.);
  c += vec3(.8, .9, 1.) * star * uStars * (1. - cloud) * smoothstep(.03, .2, d.y) * (1. - smoothstep(.97, 1., m));
  c = mix(c, u_cloud * .55 + u_haze * (pow(max(m, 0.), 24.) * .42 + pow(max(m, 0.), 260.) * .7), cloud * .62);
  float disc = smoothstep(uDiscSize, uDiscSize - .0016, angle);
  vec3 side = normalize(cross(uLight, vec3(0., 1., 0.)));
  vec2 face = vec2(dot(d, side), d.y - uLight.y) / uDiscSize;
  float mare = .55 + .45 * smoothstep(.3, .62, fbm(face * 1.5 + 4.));
  c = mix(c, u_light * uDisc * mare, disc * (1. - cloud * .45));
  return withLand(c, d, .0012);
}`;
const dome = new THREE.Mesh(
  new THREE.SphereGeometry(3000, 48, 24),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: sky,
    vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.); }`,
    fragmentShader: `varying vec3 vDir; ${SKY} void main() { gl_FragColor = vec4(fullSky(normalize(vDir)), 1.); }`,
  }),
);
dome.frustumCulled = false;
scene.add(dome);

/* ---------- Sea ---------- */
// Wave trains with deep-water dispersion: long ones move the floaters, short ones only tilt the light.
const TRAINS = Array.from({ length: 34 }, (_, i) => {
  const length = 19 * Math.pow(0.815, i);
  const k = (Math.PI * 2) / length;
  const heading = 2.5 + (noise(i, 1) - 0.5) * (1.3 + i * 0.055);
  return { x: Math.cos(heading) * k, z: Math.sin(heading) * k, k, height: 0.0068 * length * (0.6 + 0.8 * noise(i, 2)), speed: Math.sqrt(9.81 * k), phase: noise(i, 3) * Math.PI * 2 };
});
const SWELL = TRAINS.slice(0, 9);
const swell = (x, z, t) => SWELL.reduce((y, w) => y + w.height * Math.cos(w.x * x + w.z * z - w.speed * t + w.phase), 0);
const glsl = (n) => n.toFixed(6);
const mirror = new THREE.WebGLRenderTarget(WIDTH / 2, HEIGHT / 2, { type: THREE.HalfFloatType });
const sea = new THREE.Mesh(
  new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2),
  new THREE.ShaderMaterial({
    uniforms: { ...sky, uMirror: { value: mirror.texture }, uSize: { value: new THREE.Vector2(WIDTH, HEIGHT) }, uPixel: { value: 0.001 }, uBoat: { value: new THREE.Vector4() }, uGlitter: { value: 1 } },
    vertexShader: `varying vec3 vPos; void main() { vPos = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`,
    fragmentShader: /* glsl */ `
varying vec3 vPos; uniform sampler2D uMirror; uniform vec2 uSize; uniform float uPixel, uGlitter; uniform vec4 uBoat; ${SKY}
void main() {
  vec3 v = vPos - cameraPosition; float far = length(v); v /= far;
  float cover = far * uPixel / max(-v.y, .02); // metres of water behind one pixel, along the view
  vec2 slope = vec2(0.); float lost = .0005, on;
  vec2 p = vPos.xz + (vec2(value(vPos.xz * .11 + uTime * .05), value(vPos.zx * .11 + 9.)) - .5) * 1.3 * smoothstep(90., 25., far);
  // Short crests bend, so they do not run as ruled lines.
  vec2 bent = p + (vec2(value(vPos.xz * .8 + 5.), value(vPos.zx * .8 + 31.)) + .5 * vec2(value(vPos.zx * 1.9 + 7.), value(vPos.xz * 1.9 + 53.)) - .75) * .95 * smoothstep(70., 15., far);
  // Each set of waves comes and goes in patches, so crossing trains never weave a visible grid.
  vec4 set = .25 + 1.5 * vec4(value(vPos.xz * .31 + 3.), value(vPos.zx * .27 + 17. - uTime * .1), value(vPos.xz * .43 + 41. + uTime * .1), value(vPos.zx * .36 + 29.));
  ${TRAINS.map((w, i) => `on = 1. - smoothstep(.7, 2.3, ${glsl(w.k)} * cover); slope -= vec2(${glsl(w.x)}, ${glsl(w.z)}) * (${glsl(w.height)} * on * ${i < 9 ? "1." : `set.${"xyzw"[i % 4]}`} * sin(dot(vec2(${glsl(w.x)}, ${glsl(w.z)}), ${i < 10 ? "p" : "bent"}) - ${glsl(w.speed)} * uTime + ${glsl(w.phase)})); lost += ${glsl((w.k * w.height) ** 2 / 2)} * (1. - on * on);`).join("\n  ")}
  // Gusts: patches of calmer and rougher water.
  float gust = .55 + .8 * value(vPos.xz * .035 + vec2(uTime * .08, 0.)); slope *= gust; lost *= gust * gust;
  // The boat's wake, a narrow V behind the stern.
  vec2 behind = vec2(uBoat.x - vPos.x, vPos.z - uBoat.y); float arm = .55 + behind.x * .30, w = .22 + max(behind.x, 0.) * .035;
  float edge = (abs(behind.y) - arm) / w;
  float wake = step(-1.6, behind.x) * exp(-max(behind.x, 0.) * .085) * uBoat.z * (1. - smoothstep(.5, 2.5, cover * 5.));
  slope += vec2(-.35, sign(behind.y)) * wake * .34 * exp(-edge * edge) * sin(edge * 3.2 + behind.x * 1.7);
  slope += wake * .10 * exp(-behind.y * behind.y * 2.2) * vec2(sin(vPos.x * 7. + uTime * 5.), cos(vPos.z * 9. - uTime * 4.));

  vec3 n = normalize(vec3(-slope.x, 1., -slope.y)), r = reflect(v, n); r.y = abs(r.y) + sqrt(lost) * .35; r = normalize(r);
  float fresnel = min(.02 + .98 * pow(1. - max(dot(-v, n), 0.), 5.), .82);
  vec3 c = mix(u_deep, withLand(air(r), r, .03), fresnel);
  // Moon or sun on every wave too small to draw: a Gaussian of slopes round the mirror direction.
  vec3 h = normalize(uLight - v); vec2 miss = h.xz / h.y + slope; float spread = lost * 1.5 + .0016;
  c += u_light * uGlitter * fresnel * .028 * exp(-dot(miss, miss) / (2. * spread)) / (6.2832 * spread * pow(h.y, 4.));
  // Lanterns and boat: the mirrored picture, shaken by the waves and smeared toward the viewer.
  vec2 uv = gl_FragCoord.xy / uSize; float near = min(1., 11. / far + .16), rough = sqrt(lost) * gust; vec3 glow = vec3(0.); float sum = 0.;
  float grain = hash(gl_FragCoord.xy) - .5;
  for (int i = 0; i < 13; i++) { float o = (float(i) - 6. + grain * .4) / 6.; float a = exp(-o * o * 2.); 
    vec2 at = uv + vec2(slope.x * .10 + o * rough * .03, slope.y * .42 + o * (rough * .9 + .026)) * near; glow += texture2D(uMirror, at).rgb * a; sum += a; }
  c += glow / sum * (.24 + fresnel * 1.15);
  c = mix(c, air(normalize(vec3(v.x, .002, v.z))) * .82, smoothstep(160., 1500., far) * .8);
  gl_FragColor = vec4(c, 1.);
}`,
  }),
);
sea.frustumCulled = false;
scene.add(sea);

/* ---------- Lanterns ---------- */
// One camera-facing card each, plus the last one for the lamp on the bow.
const card = new THREE.PlaneGeometry(1, 1);
const cards = new THREE.InstancedBufferGeometry();
cards.index = card.index;
cards.setAttribute("position", card.attributes.position);
cards.setAttribute("uv", card.attributes.uv);
const COUNT = lanterns.length + 1;
const place = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 4), 4); // x, y, z, size
const state = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 3), 3); // light, tilt, seed
cards.setAttribute("aPlace", place);
cards.setAttribute("aState", state);
cards.instanceCount = COUNT;
const REACH = 4.2; // half the card in lantern heights: room for the halo
const fleet = new THREE.Mesh(cards, new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  uniforms: { uFlip: { value: 1 }, uFocus: { value: 20 }, uAmbient: { value: new THREE.Color() } },
  vertexShader: /* glsl */ `
attribute vec4 aPlace; attribute vec3 aState; uniform float uFlip, uFocus; varying vec2 vUv; varying vec3 vState; varying float vBlur;
void main() { vUv = (uv - .5) * 2. * ${REACH.toFixed(1)}; vState = aState;
  vec4 eye = viewMatrix * vec4(aPlace.x, aPlace.y * uFlip, aPlace.z, 1.);
  vBlur = clamp(abs(1. / -eye.z - 1. / uFocus) * .5, .012, .3) / aPlace.w; // depth of field, only felt close to the lens
  eye.xy += position.xy * vec2(1., uFlip) * aPlace.w * ${(REACH * 2).toFixed(1)}; gl_Position = projectionMatrix * eye; }`,
  fragmentShader: /* glsl */ `
varying vec2 vUv; varying vec3 vState; varying float vBlur; uniform vec3 uAmbient;
void main() { float s = sin(vState.y), k = cos(vState.y); vec2 p = mat2(k, s, -s, k) * vUv;
  float width = mix(.47, .34, clamp(p.y + .5, 0., 1.)), soft = vBlur;
  float x = abs(p.x) - width, y = abs(p.y) - .56;
  float body = smoothstep(soft, -soft, x) * smoothstep(soft, -soft, y);
  float across = clamp(p.x / width, -1., 1.), fine = smoothstep(.12, .03, soft);
  float rib = (smoothstep(.035, .0, abs(abs(across) - .36)) * .3 + smoothstep(.10, .0, 1. - abs(across)) * .35 + smoothstep(.07, .0, abs(p.y + .5)) * .55 + smoothstep(.05, .0, abs(p.y - .51)) * .45) * fine;
  vec2 f = p - vec2(0., -.22); float flame = exp(-dot(f * vec2(2.3, 1.5), f * vec2(2.3, 1.5)));
  vec3 paper = mix(vec3(.90, .20, .025), vec3(1., .50, .13), flame) * (.40 + flame * 1.75) * (1. - rib * .8) * (1. - .25 * across * across);
  float d = length(max(vec2(x, y), 0.)), fall = smoothstep(${REACH.toFixed(1)}, 1.2, length(p));
  vec3 halo = vec3(1., .36, .08) * (exp(-d * 4.2) * .26 + exp(-d * 1.25) * .036) * fall * (1. - body);
  vec3 c = (paper * body + halo) * vState.x + uAmbient * body * (1. - rib * .6);
  gl_FragColor = vec4(c, body * .92); }`,
}));
fleet.frustumCulled = false;
fleet.renderOrder = 2;
actors.add(fleet);

/* ---------- Paper boat ---------- */
const P = { bow: [2.5, 1.12, 0], stern: [-2.5, 1.12, 0], left: [0, 0.62, 0.86], right: [0, 0.62, -0.86], keelBow: [1.25, -0.22, 0], keelStern: [-1.25, -0.22, 0], top: [0, 2.95, 0], front: [1.12, 0.66, 0], back: [-1.12, 0.66, 0] };
const faces = [
  ["stern", "keelStern", "left"], ["keelStern", "keelBow", "left"], ["keelBow", "bow", "left"], ["stern", "right", "keelStern"], ["keelStern", "right", "keelBow"], ["keelBow", "right", "bow"],
  ["back", "left", "top"], ["left", "front", "top"], ["front", "right", "top"], ["right", "back", "top"],
];
const paper = new THREE.BufferGeometry();
paper.setAttribute("position", new THREE.Float32BufferAttribute(faces.flatMap((face) => face.flatMap((name) => P[name])), 3));
paper.setAttribute("corner", new THREE.Float32BufferAttribute(faces.flatMap(() => [1, 0, 0, 0, 1, 0, 0, 0, 1]), 3));
paper.computeVertexNormals();
const paperUniforms = { uLight: sky.uLight, u_light: sky.u_light, uAmbient: { value: new THREE.Color() }, uLamp: { value: new THREE.Vector3() }, uWarm: { value: 0 }, uFlip: { value: 1 } };
const boat = new THREE.Group();
boat.add(new THREE.Mesh(paper, new THREE.ShaderMaterial({
  side: THREE.DoubleSide, uniforms: paperUniforms,
  vertexShader: `attribute vec3 corner; varying vec3 vWorld, vNormal2, vCorner; uniform float uFlip; void main() { vCorner = corner; vec4 w = modelMatrix * vec4(position, 1.); vWorld = vec3(w.x, w.y * uFlip, w.z); vNormal2 = normalize(mat3(modelMatrix) * normal) * vec3(1., uFlip, 1.); gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: /* glsl */ `
varying vec3 vWorld, vNormal2, vCorner; uniform vec3 uLight, u_light, uAmbient, uLamp; uniform float uWarm, uFlip;
void main() { vec3 n = normalize(vNormal2), v = normalize(vec3(cameraPosition.x, cameraPosition.y * uFlip, cameraPosition.z) - vWorld); if (dot(n, v) < 0.) n = -n;
  vec3 paper = vec3(.93, .92, .90); float crease = min(vCorner.x, min(vCorner.y, vCorner.z)); 
  float lit = max(dot(n, uLight), 0.) * .8 + max(dot(-n, uLight), 0.) * .42; // paper lets some light through from behind
  vec3 to = uLamp - vWorld; float d2 = dot(to, to); float lamp = (max(dot(n, normalize(to)), 0.) * .75 + .25) / (1. + d2 * 1.1);
  vec3 c = paper * (uAmbient * (.75 + .55 * n.y) + u_light * (lit * .55 + .05) + vec3(1., .47, .15) * (lamp * 1.7 + uWarm * (.10 + .16 * max(dot(n, normalize(vec3(.2, -.25, -1.))), 0.) + .10 * smoothstep(1.4, -.2, vWorld.y))));
  c *= mix(.80, 1., smoothstep(0., .035, crease)); gl_FragColor = vec4(c, 1.); }`,
})));
const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 1.0, 5), new THREE.MeshBasicMaterial({ color: "#120e0b" }));
pole.position.set(2.1, 1.5, 0);
boat.add(pole);
const hook = new THREE.Object3D();
hook.position.set(2.35, 1.72, 0);
boat.add(hook);
actors.add(boat);

/* ---------- Lens ---------- */
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(WIDTH / 2, HEIGHT / 2), 0.3, 0.62, 0.85);
composer.addPass(bloom);
composer.addPass(new OutputPass());
composer.addPass(new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uText: { value: tall ? 0.5 : 0.42 } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
  // Darker corners, more so behind the words, and half a level of dither against banding.
  fragmentShader: /* glsl */ `varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uText;
void main() { vec3 c = texture2D(tDiffuse, vUv).rgb; vec2 q = vUv - .5; c *= 1. - .55 * smoothstep(.12, .62, dot(q, q) * 1.35);
  vec2 t = (vUv - vec2(.0, 1.)) * vec2(1.7, 1.25); c *= 1. - uText * smoothstep(.75, 0., length(t));
  vec3 g = fract(sin(vec3(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)), dot(gl_FragCoord.xy, vec2(39.346, 11.135)), dot(gl_FragCoord.xy, vec2(73.156, 52.235)))) * 43758.5453); gl_FragColor = vec4(c + (g - .5) / 255., 1.); }`,
}));

/* ---------- One moment ---------- */
function drawScene(t) {
  const clock = t + 40;
  const night = smooth(1.5, ALL_LIT + 1, t);
  for (const name of Object.keys(theme.from)) sky[`u_${name}`].value.lerpColors(theme.from[name], theme.to[name], night);
  sky.uTime.value = clock;
  const height = mix(...theme.height, smooth(0.5, 11.5, t)); // the moon stands still, the sun goes down
  lightDir.set(Math.sin(LIGHT_AT) * Math.cos(height), Math.sin(height), -Math.cos(LIGHT_AT) * Math.cos(height));
  sky.uStars.value = mix(...theme.stars, night);
  sea.material.uniforms.uGlitter.value = mix(...theme.glitter, night) * smooth(-0.03, 0.05, height);
  const ambient = mix(...theme.ambient, night);
  paperUniforms.uAmbient.value.copy(sky.u_horizon.value).multiplyScalar(ambient * 3.2);
  fleet.material.uniforms.uAmbient.value.copy(sky.u_horizon.value).multiplyScalar(ambient * theme.paper);

  const x = boatAt(t);
  const speed = (boatAt(t + 0.05) - boatAt(t - 0.05)) / 0.1;
  boat.position.set(x, swell(x, LANE, clock) + 0.06, LANE);
  boat.rotation.set(Math.sin(clock * 1.25) * 0.075, Math.sin(clock * 0.4) * 0.05, Math.sin(clock * 0.93) * 0.055 + clamp(speed / 200, 0, 0.06));
  boat.updateMatrixWorld(true);
  sea.material.uniforms.uBoat.value.set(x, LANE, clamp(speed / 9), 0);

  let warm = 0;
  lanterns.forEach((lantern, i) => {
    const age = t - lantern.lit;
    const catching = smooth(0, 0.35, age) * (1 + 1.5 * Math.exp(-Math.max(0, age) * 2.6));
    const flicker = 0.9 + 0.1 * Math.sin(clock * (2.4 + lantern.r * 3) + lantern.r * 50) * Math.sin(clock * 5.1 + lantern.r * 90);
    const rise = riseAt(lantern, t);
    const breath = 1 + 0.55 * smooth(LIFT - 0.7, LIFT + 0.2, t) * Math.exp(-Math.max(0, t - LIFT - 0.3) * 0.9); // they draw one breath, then let go
    const water = 1 - clamp(rise / 1.2);
    const size = 0.62 + lantern.warmth * 0.62;
    const sway = Math.min(rise * 0.09, 1.3);
    place.setXYZW(i, lantern.x + Math.sin(clock * 0.55 + lantern.r * 30) * sway + rise * 0.05, size * 0.5 + swell(lantern.x, lantern.z, clock) * water + rise, lantern.z + Math.cos(clock * 0.47 + lantern.r * 17) * sway, size);
    state.setXYZ(i, catching * flicker * breath * (0.8 + lantern.warmth * 0.75), Math.sin(clock * 0.9 + lantern.r * 40) * 0.085, lantern.r);
    const dx = lantern.x - x, dz = lantern.z - LANE;
    warm += (catching * (0.4 + lantern.warmth)) / (6 + dx * dx + dz * dz + rise * rise);
  });
  const lamp = hook.getWorldPosition(new THREE.Vector3());
  paperUniforms.uLamp.value.copy(lamp);
  paperUniforms.uWarm.value = Math.min(1, warm * 1.6);
  place.setXYZW(lanterns.length, lamp.x, lamp.y, lamp.z, 0.42);
  state.setXYZ(lanterns.length, 1.15 + 0.1 * Math.sin(clock * 7), Math.sin(clock * 1.4) * 0.12, 0);
  place.needsUpdate = state.needsUpdate = true;

  const view = cameraAt(t, tall);
  camera.position.set(view.x, view.y, view.z);
  camera.rotation.set(view.pitch, -view.yaw, 0);
  camera.fov = view.fov;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  sea.material.uniforms.uPixel.value = (view.fov * Math.PI) / 180 / HEIGHT;
  fleet.material.uniforms.uFocus.value = Math.hypot(view.x - x, view.z - LANE);

  // First the mirrored actors alone, then the whole picture.
  sea.visible = dome.visible = false;
  boat.scale.y = -1; boat.position.y *= -1; boat.rotation.x *= -1; boat.rotation.z *= -1; boat.updateMatrixWorld(true);
  paperUniforms.uFlip.value = fleet.material.uniforms.uFlip.value = -1;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setRenderTarget(mirror);
  renderer.setClearColor(0x000000, 1);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  boat.scale.y = 1; boat.position.y *= -1; boat.rotation.x *= -1; boat.rotation.z *= -1; boat.updateMatrixWorld(true);
  paperUniforms.uFlip.value = fleet.material.uniforms.uFlip.value = 1;
  sea.visible = dome.visible = true;
  composer.render();
}

/* ---------- Words ---------- */
await Promise.all([document.fonts.load('700 60px Archivo'), document.fonts.load('500 24px "Geist Mono"')]);
const page = document.createElement("canvas");
page.width = WIDTH;
page.height = HEIGHT;
const ink = page.getContext("2d");
function drawWords(t, alpha) {
  const [left, top, big, small] = tall ? [52, 128, 116, 29] : [60, 112, 84, 25];
  ink.globalAlpha = alpha;
  ink.fillStyle = "#f4f2ee";
  ink.font = `700 ${big}px Archivo`;
  ink.fillText(countAt(lanterns, calendar.totalContributions, t).toLocaleString("en-US"), left - big * 0.04, top);
  ink.font = `500 ${small}px "Geist Mono"`;
  ink.globalAlpha = alpha * 0.86;
  ink.fillText("contributions in 12 months", left, top + small * 1.75);
  ink.globalAlpha = alpha * 0.62 * (1 - smooth(ALL_LIT + 0.3, LIFT + 0.3, t));
  ink.fillText(monthAt(calendar, t), left, top + small * 3.3);
}

window.drawFrame = (t) => {
  ink.globalAlpha = 1;
  ink.fillStyle = theme.page;
  ink.fillRect(0, 0, WIDTH, HEIGHT);
  ink.save();
  ink.beginPath();
  ink.roundRect(0, 0, WIDTH, HEIGHT, 14);
  ink.clip();
  drawScene(t);
  ink.drawImage(renderer.domElement, 0, 0);
  const x = clamp((t - (DURATION - DISSOLVE)) / DISSOLVE);
  const again = x * x * (3 - 2 * x);
  if (again > 0) {
    drawScene(t - DURATION);
    ink.globalAlpha = again;
    ink.drawImage(renderer.domElement, 0, 0);
  }
  drawWords(t, 1 - smooth(0, 0.55, x));
  if (again > 0) drawWords(t - DURATION, smooth(0.45, 1, x));
  ink.restore();
  return page.toDataURL("image/jpeg", 1);
};
window.ready = true;
