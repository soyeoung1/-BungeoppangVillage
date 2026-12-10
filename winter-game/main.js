import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { loadChars } from './chars3d.js';
import { buildVillage } from './village.js';
import { buildDecor } from './decor.js';
import { makeWinterProp } from './winter-art.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeVertices, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { load as loadSave, save as writeSave, reset as resetSave } from './save.js';
import { sfx } from './audio.js';

await Promise.all([document.fonts.load('400 20px NPS'), document.fonts.load('700 20px NPS'), document.fonts.load('800 20px NPS')]);   // 캔버스 글씨(간판 등)를 그리기 전에 글꼴 준비

// ---------- 기본 세팅 (푸른 저녁 밤 분위기) ----------
const scene = new THREE.Scene();
const FOG_COLOR = 0x5a5890;                      // 원거리 숲(winter_forest.png) 아랫단 색과 맞춰서 눈밭 끝이 숲에 자연스럽게 이어짐
scene.fog = new THREE.Fog(FOG_COLOR, 45, 300);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.2, 700);
camera.position.set(0, 6, 36);
const renderer = new THREE.WebGLRenderer({ antialias: false });   // 가장자리 다듬기는 아래 후처리(MSAA)에서 하므로 여기선 꺼서 가볍게
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));   // 가볍게: 최대 1.25배 해상도
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
let USE_BLOOM = !location.search.includes('nobloom');   // 느린 PC용: 주소 뒤에 ?nobloom (느리면 아래 자동 저사양 모드가 끔)
// 후처리: 블룸(불빛 번짐). MSAA를 켜서 가장자리가 계단져 보이지 않게 함
const composer = new EffectComposer(renderer);
composer.renderTarget1.samples = 2; composer.renderTarget2.samples = 2;   // 가장자리 계단 방지 (가볍게 2배)
composer.addPass(new RenderPass(scene, camera));
// Cavitoon 방식의 툰 굴곡(cavity) 후처리를 three.js로 다시 구현: 깊이만 읽어서 튀어나온 모서리는 밝게, 움푹한 틈(돌바닥 틈·처마 밑)은 어둡게, 3단계로 끊어 툰 느낌
for (const rt of [composer.renderTarget1, composer.renderTarget2]) rt.depthTexture = new THREE.DepthTexture(innerWidth, innerHeight);
const cavityPass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, res: { value: new THREE.Vector2(innerWidth, innerHeight) }, near: { value: camera.near }, far: { value: camera.far }, proj: { value: 800 }, fogC: { value: new THREE.Color(FOG_COLOR) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse, tDepth; uniform vec2 res; uniform float near, far, proj; uniform vec3 fogC; varying vec2 vUv;
    float lin(float d){ return near*far/(far-(far-near)*d); }
    void main(){
      vec4 base = texture2D(tDiffuse, vUv); float d0 = texture2D(tDepth, vUv).x;
      base.rgb = vec3(base.r >= 0.0 ? min(base.r, 16.0) : 0.0, base.g >= 0.0 ? min(base.g, 16.0) : 0.0, base.b >= 0.0 ? min(base.b, 16.0) : 0.0);   // NaN/무한대 픽셀 제거: 블룸이 번지게 해 화면 전체가 검게 깜빡이는 것 방지
      if (d0 >= 0.9999) { gl_FragColor = base; return; }
      float z0 = lin(d0), Rw = 0.2, rpx = clamp(Rw*proj/z0, 1.0, 5.0), acc = 0.0, cnt = 0.0;
      for (int i = 0; i < 4; i++) {
        float a = float(i)*0.7853982 + 0.3; vec2 o = vec2(cos(a), sin(a))*rpx/res;
        float z1 = lin(texture2D(tDepth, vUv+o).x), z2 = lin(texture2D(tDepth, vUv-o).x);
        if (max(abs(z1-z0), abs(z2-z0)) < 0.6*Rw) { acc += (z1+z2-2.0*z0)/(2.0*Rw); cnt += 1.0; }
      }
      float cav = cnt > 0.0 ? acc/cnt : 0.0, q = clamp(cav*1.4, -1.0, 1.0), fade = 1.0 - smoothstep(18.0, 45.0, z0);
      vec3 col = base.rgb*(1.0 + q*(q > 0.0 ? 0.12 : 0.3)*fade);
      col = mix(col, fogC, smoothstep(22.0, 85.0, z0) * 0.32);                                   // 대기 안개: 먼 마을일수록 밤하늘 색으로 옅게 (원근감)
      float L = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col *= mix(vec3(0.93, 0.97, 1.08), vec3(1.05, 1.0, 0.93), smoothstep(0.04, 0.55, L));      // 색보정: 그늘·눈은 살짝 푸르게, 밝은 곳은 따뜻한 주황빛
      col = mix(vec3(L), col, 0.93);                                                              // 채도를 조금 눌러 캐릭터·배경 색감을 한 톤으로
      gl_FragColor = vec4(col, base.a);
    }`
});
composer.addPass(cavityPass);
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 3, innerHeight / 3), 0.22, 0.4, 1.0);   // 문턱 1.0: 가로등·포차·창문처럼 아주 밝은 곳만 은은하게
composer.addPass(bloom); bloom.setSize(innerWidth / 3, innerHeight / 3);   // 번짐은 낮은 해상도로 계산해 가볍게
composer.addPass(new OutputPass());
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); cavityPass.uniforms.res.value.set(innerWidth * renderer.getPixelRatio(), innerHeight * renderer.getPixelRatio()); bloom.setSize(innerWidth / 3, innerHeight / 3);
});

const hemi = new THREE.HemisphereLight(0xb9b4e0, 0xb08878, 0.62); scene.add(hemi);     // 푸른 밤하늘빛 (달빛 비중을 높여 캐릭터 그림자가 보이게)
const sun = new THREE.DirectionalLight(0xd8d0f0, 1.15);              // 달빛
sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03; sun.shadow.radius = 4;   // normalBias: 캐릭터가 자기 그림자(머리 밑 몸통)를 받을 때 줄무늬 방지
sun.position.set(-14, 24, 10); sun.castShadow = true;sun.shadow.camera.left = -42; sun.shadow.camera.right = 42;
sun.shadow.camera.top = 42; sun.shadow.camera.bottom = -42;
sun.shadow.mapSize.set(1024, 1024);   // 가볍게: 그림자 해상도 절반
sun.target.position.set(0, 0, -3);
scene.add(sun, sun.target);
const STALL = new THREE.Vector3(0, 0, -1);      // 붕어빵 노점: 중앙 광장 한가운데 (광장 중심 (0,1))
const stallPoint = (x, y, z) => new THREE.Vector3(x, y, z).add(STALL);
const warm = new THREE.PointLight(0xffaa55, 22, 22, 2); // 노점 불빛 (마을에서 가장 밝게)
warm.position.copy(stallPoint(0, 2.4, 1)); scene.add(warm);

const $ = id => document.getElementById(id);
// 카툰 느낌의 부드러운 음영
const toonGrad = new THREE.DataTexture(new Uint8Array([140, 160, 185, 210, 235, 255]), 6, 1, THREE.RedFormat);
toonGrad.minFilter = toonGrad.magFilter = THREE.LinearFilter; toonGrad.needsUpdate = true;
const mat = (c, o = {}) => new THREE.MeshToonMaterial({ color: c, gradientMap: toonGrad, ...o });

// 굵은 외곽선 (뒤집은 껍데기 방식)
const OUTLINE_COLOR = 0x6a4a48;
const outlineCache = {};
function outlineMat(kind, t) {
  const key = kind + t;
  if (outlineCache[key]) return outlineCache[key];
  outlineCache[key] = kind === 'box'
    ? new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, side: THREE.BackSide })
    : new THREE.ShaderMaterial({
        side: THREE.BackSide, uniforms: { t: { value: t }, c: { value: new THREE.Color(OUTLINE_COLOR) } },
        vertexShader: 'uniform float t; void main(){ gl_Position = projectionMatrix*modelViewMatrix*vec4(position+normalize(normal)*t,1.0); }',
        fragmentShader: 'uniform vec3 c; void main(){ gl_FragColor = vec4(c,1.0); }'
      });
  return outlineCache[key];
}
function addOutlines(root, t = 0.015) {
  const list = [];
  root.traverse(o => {
    if (o.isMesh && !o.userData.outlined && !o.userData.isOutline && !o.userData.noOutline &&
        o.material && !o.material.isMeshBasicMaterial && o.material.visible !== false) list.push(o);
  });
  for (const m of list) {
    m.userData.outlined = true;
    const g = m.geometry; let o;
    if (g.type === 'BoxGeometry') {
      const p = g.parameters;
      o = new THREE.Mesh(g, outlineMat('box', 0));
      o.scale.set(1 + 2 * t / p.width, 1 + 2 * t / p.height, 1 + 2 * t / p.depth);
    } else o = new THREE.Mesh(g, outlineMat('hull', t));
    o.userData.isOutline = true; m.add(o);
  }
}
function box(w, h, d, c, x, y, z, parent = scene) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c));
  m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
}


// ---------- 월드: 하늘 · 산 · 돌바닥 · 오두막 ----------
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const rng = mulberry32(20261127);
const R = (a, b) => a + rng() * (b - a);
const PLAZA = new THREE.Vector3(0, 0, 1), PLAZA_R = 9.6;     // 마을배치도: 광장 중심(0,1) 반지름 9

// 배경: 밤하늘(winter_sky.png) → 설산(winter_mountains.png) → 침엽수 숲(winter_forest.png) → 실제 3D 마을
// 모두 조명 계산 없는 셰이더/MeshBasicMaterial, fog·그림자·충돌 없음. 카메라를 따라다녀서 경계가 보이지 않음.
const skyGroup = new THREE.Group(); scene.add(skyGroup);          // 하늘: 카메라 위치를 그대로 따라감 (무한히 먼 층)
const farGroup = new THREE.Group(), nearBgGroup = new THREE.Group(); scene.add(farGroup, nearBgGroup);   // 산·숲: 카메라를 조금 덜 따라감 → 약한 parallax
const BG_TEX = {};
{
  const tl = new THREE.TextureLoader(), load = n => { const t = tl.load(`assets/backdrop/${n}.png`); t.colorSpace = THREE.SRGBColorSpace; return t; };
  BG_TEX.sky = load('winter_sky'); BG_TEX.sky.wrapS = THREE.MirroredRepeatWrapping;
  const starCube = new THREE.CubeTextureLoader().setPath('assets/sky/').load([0, 1, 2, 3, 4, 5].map(i => `star_${i}.png`));
  // 하늘 돔: 지평선~32° 띠는 winter_sky.png(달 없는 왼쪽 72%를 거울 반복해 이음매 없음), 그 위는 같은 남색 그라디언트 + 별
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { stars: { value: starCube }, img: { value: BG_TEX.sky } },
    vertexShader: 'varying vec3 vp; void main(){ vp=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `uniform samplerCube stars; uniform sampler2D img; varying vec3 vp; void main(){
      vec3 d = normalize(vp); float el = asin(clamp(d.y, -1.0, 1.0)), H = 0.56;
      vec3 top = pow(vec3(0.10,0.12,0.31), vec3(2.2)), hor = pow(vec3(0.62,0.50,0.78), vec3(2.2));
      float u = fract((atan(d.z, d.x) / 6.2831853 + 0.5) * 3.0);              // 360°에 거울 반복 6장
      u = (u < 0.5 ? u * 2.0 : 2.0 - u * 2.0) * 0.72;
      vec3 band = texture2D(img, vec2(u, clamp(el / H, 0.004, 0.996))).rgb * 0.9;
      vec3 c = el < 0.0 ? hor : mix(band, top, smoothstep(H * 0.82, H, el));
      float st = textureCube(stars, d).r * smoothstep(H * 0.7, H * 1.2, el) * 0.7;
      gl_FragColor = vec4(c + st * vec3(0.85,0.92,1.0), 1.0); }`
  }));
  sky.userData.noOutline = true; sky.renderOrder = -10; skyGroup.add(sky);
  // 달: 같은 winter_sky.png에서 달 부분만 잘라 쓰는 작은 원판 (가장자리는 부드럽게 투명)
  const moon = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, uniforms: { img: { value: BG_TEX.sky } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `uniform sampler2D img; varying vec2 vUv; void main(){
      vec2 uv = vec2(mix(855.0, 995.0, vUv.x) / 1024.0, 1.0 - mix(165.0, 25.0, vUv.y) / 396.0);
      float a = 1.0 - smoothstep(0.3, 0.5, length(vUv - 0.5));
      gl_FragColor = vec4(texture2D(img, uv).rgb, a); }`
  }));
  moon.position.set(-170, 190, -260); moon.scale.setScalar(80); moon.lookAt(0, 0, 0); moon.renderOrder = -9; moon.userData.noOutline = true; skyGroup.add(moon);
  // 설산·숲: 투명 PNG를 원통 안쪽에 거울 반복(짝수 장)으로 둘러 이음매 없이. 비율 유지: 한 장 폭 = 둘레/N, 높이 = 폭 × (h/w)
  const ring = (name, R, N, aspect, y0, tint, parent) => {
    const t = load(name); t.wrapS = THREE.MirroredRepeatWrapping; t.repeat.x = N; t.premultiplyAlpha = true;   // 미리 곱한 알파 → 투명 가장자리의 검은 테두리 제거
    const H = 2 * Math.PI * R / N * aspect;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H, 64, 1, true), new THREE.MeshBasicMaterial({ map: t, color: tint, transparent: true, premultipliedAlpha: true, depthWrite: false, fog: false, side: THREE.BackSide }));
    m.position.y = y0 + H / 2; m.renderOrder = -8; m.userData.noOutline = true; m.matrixAutoUpdate = false; m.updateMatrix(); parent.add(m); return m;
  };
  ring('winter_mountains', 120, 4, 133 / 928, -4, 0x9ea6d0, farGroup);     // 은은하게: 채도·밝기 낮춤
  ring('winter_forest', 50, 4, 139 / 928, -2, 0x8a96c4, nearBgGroup);
}
const BG_PARALLAX = [[farGroup, 0.85], [nearBgGroup, 0]];                 // 1 = 카메라와 함께 이동, 0 = 제자리(숲은 마을 바로 뒤 r=50에 고정 → 사이가 비어 보이지 않음)

// 바닥 텍스처: cobblestone_texture.png(광장·길) / snow_texture.png(눈 덮인 지면). 거울 반복으로 이음매 없이 타일링, 이미지 1장을 clone으로 공유
function floorTex(n) {
  const clones = [], t = new THREE.TextureLoader().load(`assets/backdrop/${n}.png`, () => clones.forEach(c => { c.needsUpdate = true; }));
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.anisotropy = 8;
  t.share = (rx, ry, ox = 0, oy = 0) => { const c = t.clone(); c.repeat.set(rx, ry); c.offset.set(ox, oy); if (t.image) c.needsUpdate = true; else clones.push(c); return c; };
  return t;
}
const cobbleBase = floorTex('cobblestone_texture'), snowBase = floorTex('snow_texture');
const COBBLE_TILE = 3.2, SNOW_TILE = 4;                                    // 텍스처 한 장이 덮는 크기(m)
function cobbleMat(wd, len) {
  return new THREE.MeshToonMaterial({ map: cobbleBase.share(wd / COBBLE_TILE, len / COBBLE_TILE), color: 0xe6d2bc, gradientMap: toonGrad, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
}
// 길: 에셋 시트(path_fence_sheet.webp) 위쪽 돌길 3칸(눈 적음·보통·많음)을 셰이더에서 잘라 씀.
// 폭 방향은 한 장이 길 폭을 꽉 채워(가장자리 눈 그대로), 길이 방향은 거울 반복 + 구간마다 다른 칸을 골라 경계에서 섞음 → 같은 무늬 반복이 덜 보임
const pathSheet = new THREE.TextureLoader().load('assets/backdrop/path_fence_sheet.webp'); pathSheet.colorSpace = THREE.SRGBColorSpace; pathSheet.anisotropy = 8;
function pathSnowMat(wd) {
  const m = new THREE.MeshToonMaterial({ map: pathSheet, color: 0xfaf4f2, gradientMap: toonGrad, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.onBeforeCompile = sh => {
    sh.uniforms.uW = { value: wd / 2.6 };   // ribbonGeo의 uv 한 칸 = 2.6m
    sh.fragmentShader = `uniform float uW;
float pHash(float k) { return fract(sin(k * 91.7 + 13.1) * 43758.5453); }
int pVar(float k) { float h = pHash(k); return h < 0.4 ? 0 : h < 0.8 ? 1 : 2; }
`
      + sh.fragmentShader.replace('#include <map_fragment>', `{
        float a = clamp(vMapUv.x / uW, 0.0, 1.0), b = vMapUv.y / uW * 0.95, k = floor(b), f = fract(b), fm = mod(k, 2.0) < 1.0 ? f : 1.0 - f;
        vec2 gx = dFdx(vec2(a * 342.0 / 1536.0, b * 465.0 / 1024.0)), gy = dFdy(vec2(a * 342.0 / 1536.0, b * 465.0 / 1024.0));
        int v0 = pVar(k), v1 = pVar(f > 0.5 ? k + 1.0 : k - 1.0);
        float ax = 0.12 + a * 0.76;   // 칸 가장자리 눈 띠를 덜 써서 돌바닥 면이 넓게 (눈은 길 바깥쪽으로)
        vec2 t0 = vec2((38.0 + float(v0) * 505.5 + ax * 450.0) / 1536.0, 1.0 - (30.0 + fm * 465.0) / 1024.0);
        vec2 t1 = vec2((38.0 + float(v1) * 505.5 + ax * 450.0) / 1536.0, t0.y);
        float w = 0.5 * smoothstep(0.7, 1.0, abs(f - 0.5) * 2.0);   // 구간 경계에서 이웃 칸과 반씩 섞임
        diffuseColor *= mix(textureGrad(map, t0, gx, gy), textureGrad(map, t1, gx, gy), w);
      }`);
  };
  m.customProgramCacheKey = () => 'pathSnow'; return m;
}
// 광장 바닥: 같은 시트를 가로·세로 모두 거울 반복. 칸 가장자리 눈 띠가 줄무늬로 반복되지 않게 각 칸의 가운데(가로 72%)만 쓰고, 칸마다 다른 칸을 골라 경계에서 섞음
function plazaSnowMat(size, cell = 3.0) {
  const m = new THREE.MeshToonMaterial({ map: pathSheet, color: 0xfaf4f2, gradientMap: toonGrad, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.onBeforeCompile = sh => {
    sh.uniforms.uS = { value: size / cell };
    sh.fragmentShader = `uniform float uS;
float pHash(float k) { return fract(sin(k * 91.7 + 13.1) * 43758.5453); }
int pVar(float k) { float h = pHash(k); return h < 0.4 ? 0 : h < 0.8 ? 1 : 2; }
float pId(vec2 k) { return k.x * 7.31 + k.y * 3.17; }
vec2 pUv(int v, vec2 fm) { return vec2((38.0 + float(v) * 505.5 + (0.14 + fm.x * 0.72) * 450.0) / 1536.0, 1.0 - (30.0 + fm.y * 465.0) / 1024.0); }
`
      + sh.fragmentShader.replace('#include <map_fragment>', `{
        vec2 q = vMapUv * uS, k = floor(q), f = fract(q), fm = vec2(mod(k.x, 2.0) < 1.0 ? f.x : 1.0 - f.x, mod(k.y, 2.0) < 1.0 ? f.y : 1.0 - f.y);
        vec2 gc = q * vec2(324.0 / 1536.0, 465.0 / 1024.0), gx = dFdx(gc), gy = dFdy(gc);
        vec2 nx = vec2(f.x > 0.5 ? 1.0 : -1.0, 0.0), ny = vec2(0.0, f.y > 0.5 ? 1.0 : -1.0);
        vec4 c0 = textureGrad(map, pUv(pVar(pId(k)), fm), gx, gy), cx = textureGrad(map, pUv(pVar(pId(k + nx)), fm), gx, gy), cy = textureGrad(map, pUv(pVar(pId(k + ny)), fm), gx, gy);
        float wx = 0.5 * smoothstep(0.7, 1.0, abs(f.x - 0.5) * 2.0), wy = 0.5 * smoothstep(0.7, 1.0, abs(f.y - 0.5) * 2.0);
        diffuseColor *= mix(mix(c0, cx, wx), cy, wy);
      }`);
  };
  m.customProgramCacheKey = () => 'plazaSnow'; return m;
}
// 눈 덮인 땅 (아주 넓게 → 안개와 섞여 원거리 숲 아랫단으로 이어짐)
const ground = new THREE.Mesh(new THREE.CircleGeometry(130, 48), mat(0xfff4e4, { map: snowBase.share(260 / SNOW_TILE, 260 / SNOW_TILE) }));
ground.userData.noOutline = true;
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const ROADPTS = [], PATHS = [];
function flat(geo, material, y, x = 0, z = 0) {
  const m = new THREE.Mesh(geo, material); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z);
  m.receiveShadow = true; m.userData.noOutline = true; scene.add(m); return m;
}
// 광장 (0,1) r=9
const PLAZA_VR = PLAZA_R * 1.2;                       // 눈으로 번지는 구간까지 포함한 돌바닥 반지름
{
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), img = x.createImageData(S, S);
  const sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const dx = (i + 0.5) / S * 2 - 1, dz = (j + 0.5) / S * 2 - 1, r = Math.hypot(dx, dz), th = Math.atan2(dz, dx);
    const edge = 0.80 + 0.04 * Math.sin(5 * th + 1) + 0.025 * Math.sin(9 * th + 2);   // 완만하게 물결치는 가장자리
    const a = 1 - sm(edge - 0.14, edge + 0.04, r), k = (j * S + i) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = Math.round(a * 255); img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const fade = new THREE.CanvasTexture(c), pm = plazaSnowMat(PLAZA_VR * 2);   // 광장도 길과 같은 눈 돌길
  pm.alphaMap = fade; pm.transparent = true; pm.depthWrite = false;
  flat(new THREE.CircleGeometry(PLAZA_VR, 64), pm, 0.045, PLAZA.x, PLAZA.z);
}
// 길: 마을배치도의 구불구불한 길 (Catmull-Rom 곡선 → 띠 메시)
function catmull(pts, n = 10) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[i + 1], d = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < n; k++) { const t = k / n, t2 = t * t, t3 = t2 * t; out.push([0, 1].map(j => 0.5 * ((2 * b[j]) + (-a[j] + c[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (-a[j] + 3 * b[j] - 3 * c[j] + d[j]) * t3))); }
  }
  out.push(pts[pts.length - 1]); return out;
}
function ribbonGeo(sm, wd, tile = 2.6) {
  const pos = [], uv = [], idx = []; let len = 0;
  for (let i = 0; i < sm.length; i++) {
    const p = sm[i], a = sm[Math.max(0, i - 1)], b = sm[Math.min(sm.length - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    if (i) len += Math.hypot(p[0] - sm[i - 1][0], p[1] - sm[i - 1][1]);
    pos.push(p[0] - tz * wd / 2, 0, p[1] + tx * wd / 2, p[0] + tz * wd / 2, 0, p[1] - tx * wd / 2);
    uv.push(0, len / tile, wd / tile, len / tile);
    if (i) { const k = i * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }   // 위쪽(+y)을 보도록 감는 방향
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}
// 길 가장자리: 눈이 물결 모양으로 덮이며 사라지는 알파 (가로 = 길 폭 방향, 세로 = 길 진행 방향으로 반복)
const pathEdgeOf = (fade = 0.2) => {
  const W = 64, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), img = x.createImageData(W, H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const v = j / H * Math.PI * 2, u = Math.abs((i + 0.5) / W * 2 - 1), e = 0.93 + 0.04 * Math.sin(v * 2 + (i < W / 2 ? 0 : 2));
    const a = Math.min(1, Math.max(0, (e - u) / fade)), k = (j * W + i) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = a * 255; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapT = THREE.RepeatWrapping; return t;
};
const pathEdge = pathEdgeOf(0.12);   // 텍스처 가장자리 눈이 바깥 눈밭으로 부드럽게 이어지게
const pathMats = {};                                       // 폭별로 재질 1개씩만 (같은 폭의 길은 재질 공유)
function pathRibbon(pts, wd = 1.8) {
  const sm = catmull(pts, 12); PATHS.push({ pts: sm, wd }); sm.forEach(p => ROADPTS.push(p));
  let pm = pathMats[wd];
  if (!pm) { pm = pathMats[wd] = pathSnowMat(wd); const a = pathEdge.clone(); a.needsUpdate = true; a.repeat.set(2.6 / wd, 2.6 / 7); pm.alphaMap = a; pm.transparent = true; pm.depthWrite = false; }
  if (!pm.vertexColors) pm.vertexColors = true;
  // 광장에 닿는 끝은 광장 안쪽까지 늘리고 서서히 투명하게 → 끝이 직선 자국으로 남지 않음 (PATHS는 원래 점 그대로)
  const vis = sm.slice(), dP = p => Math.hypot(p[0] - PLAZA.x, p[1] - PLAZA.z);
  for (const [e, n] of [[0, 1], [vis.length - 1, vis.length - 2]]) { const p = vis[e]; if (dP(p) < PLAZA_R + 0.5) { const q = vis[n], dx = p[0] - q[0], dz = p[1] - q[1], l = Math.hypot(dx, dz) || 1; const ext = [p[0] + dx / l * 3.5, p[1] + dz / l * 3.5]; e ? vis.push(ext) : vis.unshift(ext); } }
  const geo = ribbonGeo(vis, wd), col = [];
  const L = [0]; for (let i = 1; i < vis.length; i++) L.push(L[i - 1] + Math.hypot(vis[i][0] - vis[i - 1][0], vis[i][1] - vis[i - 1][1]));
  const tot = L[L.length - 1], fS = dP(vis[0]) > PLAZA_R + 0.5, fE = dP(vis[vis.length - 1]) > PLAZA_R + 0.5, ss = t => (t = Math.min(1, Math.max(0, t)), t * t * (3 - 2 * t));
  vis.forEach((p, i) => { const a = ss((dP(p) - PLAZA_R * 0.6) / (PLAZA_R * 0.3)) * (fS ? ss(L[i] / 1.6) : 1) * (fE ? ss((tot - L[i]) / 1.6) : 1); col.push(1, 1, 1, a, 1, 1, 1, a); });   // 집 문 앞 등 광장 밖 끝도 눈 속으로 서서히
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  const m = new THREE.Mesh(geo, pm); m.position.y = 0.03; m.receiveShadow = true; m.userData.noOutline = true; m.matrixAutoUpdate = false; m.updateMatrix(); scene.add(m);
}

// 빛 번짐(글로우)
const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 2, 64, 64, 64); g.addColorStop(0, 'rgba(255,226,170,0.85)'); g.addColorStop(0.35, 'rgba(255,205,140,0.38)'); g.addColorStop(1, 'rgba(255,190,120,0)');   // 크림·은은한 골드빛
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
})();
function glow(parent, x, y, z, size = 2.2, op = 0.85) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending }));
  s.position.set(x, y, z); s.scale.set(size, size, 1); parent.add(s); return s;
}

// ===== 따뜻한 겨울 마을 목조 집 (하프팀버 + 아치문 + 두꺼운 눈지붕) =====
const HOUSES = [], COLLIDERS = [], SMOKES = [];
// ---- Canvas 텍스처: 나뭇결 / 돌 / 회벽 / 간판 (외부 이미지 없이 코드로 그림) ----
function canvasTex(W, H, draw) {
  const c = document.createElement('canvas'); c.width = W; c.height = H; draw(c.getContext('2d'), W, H);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function woodTexture(rgb, { planks = 0, rot = false } = {}) {
  const t = canvasTex(128, 256, (x, W, H) => {
    x.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 48; i++) {                                           // 나뭇결
      const x0 = rng() * W, amp = 1 + rng() * 3, f = 0.02 + rng() * 0.03, ph = rng() * 6;
      x.strokeStyle = rng() < 0.65 ? `rgba(0,0,0,${0.08 + rng() * 0.2})` : `rgba(255,235,200,${0.05 + rng() * 0.1})`;
      x.lineWidth = 1 + rng() * 2.5; x.beginPath();
      for (let y = 0; y <= H; y += 8) { const xx = x0 + Math.sin(y * f + ph) * amp; y ? x.lineTo(xx, y) : x.moveTo(xx, y); }
      x.stroke();
    }
    for (let i = 0; i < 2; i++) {                                            // 옹이
      const kx = rng() * W, ky = rng() * H;
      for (let k = 4; k > 0; k--) { x.strokeStyle = `rgba(0,0,0,${0.12 + k * 0.04})`; x.lineWidth = 2; x.beginPath(); x.ellipse(kx, ky, 3 + k * 3, 6 + k * 6, 0, 0, 7); x.stroke(); }
    }
    for (let p = 1; p < planks; p++) { x.fillStyle = 'rgba(0,0,0,0.5)'; x.fillRect(p * W / planks - 1.5, 0, 3, H); }
  });
  if (rot) { t.center.set(0.5, 0.5); t.rotation = Math.PI / 2; }
  return t;
}
const stoneTex = canvasTex(256, 128, (x, W, H) => {
  x.fillStyle = '#5a5668'; x.fillRect(0, 0, W, H);
  for (let r = 0; r < 2; r++) {
    let px = -(r % 2) * 26 - rng() * 12;
    while (px < W) {
      const w = 42 + rng() * 30, sh = 118 + rng() * 48 | 0;
      for (const off of [0, -W]) {
        x.fillStyle = `rgb(${sh},${sh - 4},${sh + 14})`; x.beginPath(); x.roundRect(px + off + 2, r * 64 + 2, w - 4, 60, 10); x.fill();
        x.fillStyle = 'rgba(255,255,255,0.15)'; x.beginPath(); x.roundRect(px + off + 5, r * 64 + 4, w - 12, 18, 8); x.fill();
      }
      px += w;
    }
  }
  for (let i = 0; i < 10; i++) { x.fillStyle = `rgba(255,255,255,${0.2 + rng() * 0.3})`; x.beginPath(); x.ellipse(rng() * W, rng() * H, 5 + rng() * 9, 2 + rng() * 3, 0, 0, 7); x.fill(); }
});
function stoneMat(rx, ry) { const t = stoneTex.clone(); t.needsUpdate = true; t.repeat.set(rx, ry); return mat(0xffffff, { map: t }); }
const stuccoTex = canvasTex(128, 128, (x, W, H) => {
  x.fillStyle = '#f4f0e8'; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 700; i++) { x.fillStyle = rng() < 0.5 ? `rgba(120,90,50,${0.03 + rng() * 0.07})` : `rgba(255,255,255,${0.1 + rng() * 0.2})`; x.beginPath(); x.arc(rng() * W, rng() * H, 0.6 + rng() * 1.8, 0, 7); x.fill(); }
});
const ringTex = canvasTex(64, 64, (x, W) => {
  x.fillStyle = '#d9b27a'; x.fillRect(0, 0, W, W);
  for (let r = 30; r > 2; r -= 4) { x.strokeStyle = `rgba(110,70,30,${0.25 + (30 - r) / 70})`; x.lineWidth = 1.5; x.beginPath(); x.arc(32, 32, r, 0, 7); x.stroke(); }
});
function signTexture(text) {
  return canvasTex(256, 128, (x, W, H) => {
    x.fillStyle = '#9a6a38'; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 24; i++) { x.strokeStyle = `rgba(0,0,0,${0.06 + rng() * 0.12})`; x.lineWidth = 1 + rng() * 2; x.beginPath(); x.moveTo(0, rng() * H); x.lineTo(W, rng() * H); x.stroke(); }
    x.strokeStyle = '#4a2c18'; x.lineWidth = 8; x.strokeRect(4, 4, W - 8, H - 8);
    x.fillStyle = '#3a2112'; x.font = 'bold 58px "NPS", "Malgun Gothic", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, W / 2, H / 2 + 4, W - 28);
  });
}
const wt = (rgb, o) => mat(0xffffff, { map: woodTexture(rgb, o) });
const MATS = {
  timber: wt([92, 58, 34]), timberH: wt([92, 58, 34], { rot: true }),   // 따뜻한 브라운 목재
  timberLight: wt([146, 96, 56]), timberLightH: wt([146, 96, 56], { rot: true }),
  roof: wt([74, 52, 40], { planks: 5 }), roofH: wt([74, 52, 40], { planks: 5, rot: true }),   // 차분한 어두운 목재
  stone: stoneMat(4, 1), stoneStep: stoneMat(1.4, 1), stoneChim: stoneMat(1, 2.6),
  snow: mat(0xe6eeff), log: wt([140, 92, 50]), logEnd: mat(0xffffff, { map: ringTex }),
  glass: new THREE.MeshBasicMaterial({ color: 0xffdca0 }), glassWarm: new THREE.MeshBasicMaterial({ color: 0xffdca0 }),   // 모든 집 창문 같은 크림·골드빛
};
MATS.glass.color.multiplyScalar(1.4); MATS.glassWarm.color.multiplyScalar(1.4);   // 1보다 살짝 밝게 → 블룸은 은은하게만
const HOR = new Map([[MATS.timber, MATS.timberH], [MATS.timberLight, MATS.timberLightH], [MATS.roof, MATS.roofH]]);
const smokeTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.5, 'rgba(235,240,255,0.5)'); g.addColorStop(1, 'rgba(235,240,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
})();
function part(w, h, d, m, x, y, z, parent, o = {}) {
  if (HOR.has(m) && w > h * 1.4 && w >= d) m = HOR.get(m);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m.isMaterial ? m : mat(m));
  mesh.position.set(x, y, z); mesh.castShadow = !!o.shadow; mesh.receiveShadow = true;
  if (!o.out) mesh.userData.noOutline = true; parent.add(mesh); return mesh;
}
function blob(parent, sx, sy, sz, x, y, z, m = MATS.snow) {      // 둥근 눈덩이
  const b = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 9), m); b.scale.set(sx, sy, sz); b.position.set(x, y, z);
  b.receiveShadow = true; b.userData.noOutline = true; parent.add(b); return b;
}
// 지붕 눈 (나무 위 눈처럼 둥글고 폭신하게). 마을 rng를 쓰지 않아 다른 배치는 그대로
const hs = k => { const v = Math.sin(k * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
function snowSlab(L, T, D, eave, x, y, parent, seed = 0) {   // 경사면 눈: 가장자리로 갈수록 둥글게 얇아지는 방석 + 울퉁불퉁한 면 + 처마 쪽 물결 모양 끝
  let g = new THREE.BoxGeometry(L, T, D, 28, 3, 20); g.deleteAttribute('normal'); g.deleteAttribute('uv');
  const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    let px = P.getX(i), py = P.getY(i), pz = P.getZ(i); const u = px / (L / 2), v = pz / (D / 2), t = (py + T / 2) / T;
    const e = Math.max(0, 1 - u ** 4) * Math.max(0, 1 - v ** 6), lump = 0.05 * Math.sin(u * 9.1 + v * 2.3 + seed) + 0.04 * Math.sin(v * 11.7 - u * 4.1 + seed * 2);
    py = -T / 2 + t * (T * (0.3 + 0.7 * Math.sqrt(e)) + lump * e);
    px *= 1 - 0.035 * t; pz *= 1 - 0.02 * t;
    const k = u * eave; if (k > 0.7) px += eave * (k - 0.7) / 0.3 * 0.16 * (0.55 + 0.45 * Math.sin(pz * 2.4 + seed * 3));
    P.setXYZ(i, px, py, pz);
  }
  g = mergeVertices(g); g.computeVertexNormals();
  const m = new THREE.Mesh(g, MATS.snow); m.position.set(x, y, 0); m.castShadow = m.receiveShadow = true; m.userData.noOutline = true; parent.add(m); return m;
}
function snowRoll(parent, x, y, len, r, seed = 0) {   // 처마·용마루 눈: 크기가 조금씩 다른 눈덩이가 겹쳐 이어진 폭신한 줄
  const n = Math.max(3, Math.round(len / (r * 1.15))), parts = [];
  for (let i = 0; i < n; i++) { const h = hs(seed + i * 1.7), rr = r * (0.82 + 0.36 * h), b = new THREE.SphereGeometry(1, 14, 10); b.scale(rr, rr * 0.88, rr * 1.3); b.translate(0, (h - 0.5) * r * 0.18, -len / 2 + (i + 0.5) * len / n); parts.push(b); }
  const m = new THREE.Mesh(mergeGeometries(parts), MATS.snow); m.position.set(x, y, 0); m.castShadow = false; m.receiveShadow = true; m.userData.noOutline = true; parent.add(m); return m;
}
function archShape(rad, straightH) {
  const sh = new THREE.Shape(); sh.moveTo(-rad, 0); sh.lineTo(rad, 0); sh.lineTo(rad, straightH);
  sh.absarc(0, straightH, rad, 0, Math.PI, false); sh.lineTo(-rad, 0); return sh;
}
function archMesh(parent, rad, sh, depth, m, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(archShape(rad, sh), { depth, bevelEnabled: false, curveSegments: 18 }), m);
  mesh.position.set(x, y, z); mesh.userData.noOutline = true; parent.add(mesh); return mesh;
}
function addSmoke(g, lx, ly, lz) {
  g.updateMatrixWorld(true); const p = g.localToWorld(new THREE.Vector3(lx, ly, lz)), puffs = [];
  for (let i = 0; i < 6; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, color: 0xd5ddf0, transparent: true, depthWrite: false, opacity: 0 }));
    scene.add(s); puffs.push({ s, t: i / 6 * 4 });
  }
  SMOKES.push({ p, puffs });
}
function updateSmoke(dt, time) {
  for (const sm of SMOKES) for (const q of sm.puffs) {
    q.t += dt; if (q.t > 4) q.t -= 4; const u = q.t / 4;
    q.s.position.set(sm.p.x + Math.sin(time * 0.6 + u * 5) * 0.3 * u + u * 1.2, sm.p.y + 0.3 + u * 4.2, sm.p.z + Math.cos(time * 0.5 + u * 4) * 0.2 * u);
    const sc = 0.8 + u * 2.4; q.s.scale.set(sc, sc, 1); q.s.material.opacity = Math.sin(Math.PI * u) * 0.55;
  }
}

// 격자창 (면 좌표계: x 가로, y 높이, z 바깥쪽)
function latticeWindow(face, cx, cy, ww, hh, shutter) {
  part(ww + 0.26, hh + 0.26, 0.14, MATS.timber, cx, cy, 0.05, face);
  const gl = new THREE.Mesh(new THREE.BoxGeometry(ww, hh, 0.1), MATS.glass); gl.position.set(cx, cy, 0.1); face.add(gl);
  for (const k of [-1, 1]) part(0.05, hh, 0.06, MATS.timber, cx + k * ww / 6, cy, 0.17, face);
  for (const k of [-1, 1]) part(ww, 0.05, 0.06, MATS.timber, cx, cy + k * hh / 6, 0.17, face);
  part(0.07, hh, 0.07, MATS.timber, cx, cy, 0.18, face);
  part(ww + 0.5, 0.09, 0.34, MATS.timberLight, cx, cy - hh / 2 - 0.17, 0.16, face);                 // 창턱
  blob(face, (ww + 0.45) / 2, 0.1, 0.2, cx, cy - hh / 2 - 0.08, 0.16);                               // 창턱 위 눈
  blob(face, (ww + 0.3) / 2, 0.09, 0.14, cx, cy + hh / 2 + 0.16, 0.1);                               // 창틀 위 눈
  if (shutter !== undefined) for (const s of [-1, 1]) part(0.3, hh + 0.2, 0.08, shutter, cx + s * (ww / 2 + 0.3), cy, 0.05, face);
  glow(face, cx, cy, 0.7, ww * 2.8, 0.5);
}

function house(x, z, color = 0xdcb878, ry, o = {}) {
  const rg = o.rng || rng;   // 새로 바꾼 집은 자기 시드를 써서 다른 랜덤 배치를 밀지 않음
  const { w = 6.4, d = 5, h = 2.9, roofH = 2.6, light = true, shutter = 0x7a3a2a, sign = null, roof = null, chim = 1, floors = 1, wing = 0, porch = false } = o;
  // 집마다 모양을 다르게: roof=지붕 나무색 [r,g,b], chim=굴뚝 쪽(±1), floors=2면 2층(위층 창 한 줄 더), wing=±1이면 그쪽 옆에 낮은 별채, porch=문 위 작은 지붕
  const roofMat = roof ? wt(roof.map((c, i) => Math.round(c * 0.6 + [74, 52, 40][i] * 0.4)), { planks: 5 }) : MATS.roof;   // 집마다 지붕색은 살리되 어두운 목재 쪽으로 차분하게
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const phi = ry === undefined ? Math.atan2(PLAZA.x - x, PLAZA.z - z) : ry; g.rotation.y = phi; scene.add(g);
  const plaster = mat(color, { map: stuccoTex }), base = 0.55, topY = base + h, mid = base + h * 0.5;

  // 돌 기단 + 벽
  part(w + 0.4, base, d + 0.4, MATS.stone, 0, base / 2, 0, g, { out: true, shadow: true });
  part(w, h, d, plaster, 0, base + h / 2, 0, g, { out: true, shadow: true });

  // 하프팀버 면 4개 (앞/뒤/좌/우)
  const faces = [[0, d / 2, 0, w, true], [0, -d / 2, Math.PI, w, false], [w / 2, 0, Math.PI / 2, d, false], [-w / 2, 0, -Math.PI / 2, d, false]];
  let frontFace = null;
  for (const [fx, fz, fr, fw, front] of faces) {
    const face = new THREE.Group(); face.position.set(fx, 0, fz); face.rotation.y = fr; g.add(face);
    if (front) frontFace = face;
    const posts = front ? [-fw / 2, -0.95, 0.95, fw / 2] : Array.from({ length: Math.round(fw / 2.3) + 1 }, (_, i, n = Math.round(fw / 2.3)) => -fw / 2 + i * fw / n);
    for (const px of posts) part(0.22, h, 0.16, MATS.timber, px, base + h / 2, 0.06, face);              // 세로 기둥
    part(fw + 0.22, 0.24, 0.18, MATS.timber, 0, topY - 0.05, 0.07, face);                                  // 위 가로보
    part(fw + 0.22, 0.2, 0.18, MATS.timber, 0, base + 0.1, 0.07, face);                                    // 아래 가로보
    for (let i = 0; i < posts.length - 1; i++) {
      const a = posts[i], b = posts[i + 1], pw = b - a, cx = (a + b) / 2, isDoor = front && i === 1;
      if (isDoor) { part(pw + 0.2, 0.2, 0.18, MATS.timber, cx, base + 2.6, 0.07, face); }                 // 문 위 상인방
      else {
        part(pw, 0.18, 0.16, MATS.timber, cx, mid, 0.06, face);                                           // 중간 가로보
        const ph = topY - mid - 0.12, len = Math.hypot(pw, ph), ang = Math.atan2(ph, pw) * (i % 2 ? -1 : 1);
        if (floors > 1) latticeWindow(face, cx, mid + (topY - mid) * 0.5, Math.min(1.0, pw - 0.7), 0.9, shutter);   // 2층 창
        else { const br = part(0.14, len - 0.1, 0.12, MATS.timber, cx, mid + ph / 2 + 0.04, 0.05, face); br.rotation.z = (i % 2 ? 1 : -1) * Math.atan2(pw, ph); }  // 대각 보강재
        latticeWindow(face, cx, base + (mid - base) * 0.62, Math.min(1.15, pw - 0.6), 1.0, shutter);
      }
    }
  }

  // 아치형 큰 나무문 (안쪽에서 빛남)
  const df = frontFace;
  archMesh(df, 0.9, 1.6, 0.14, MATS.timber, 0, base, 0.04);
  archMesh(df, 0.74, 1.6, 0.06, MATS.glassWarm, 0, base, 0.13);
  for (const k of [-1, 1]) part(0.07, 1.9, 0.07, MATS.timber, k * 0.25, base + 1.0, 0.2, df);
  for (const yy of [0.5, 1.25]) part(1.48, 0.08, 0.07, MATS.timber, 0, base + yy, 0.2, df);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), MATS.timberLight); knob.position.set(0.5, base + 0.95, 0.24); knob.userData.noOutline = true; df.add(knob);
  glow(df, 0, base + 1.2, 0.8, 1.8, 0.38);

  // 돌계단 3칸 + 눈 덮인 나무 난간
  const sh = base / 3;
  for (let k = 0; k < 3; k++) {
    const hh = (k + 1) * sh, zc = d / 2 + 0.2 + (2 - k) * 0.5 + 0.25;
    part(2.3, hh, 0.5, MATS.stoneStep, 0, hh / 2, zc, g, { out: true, shadow: true });
    blob(g, 1.08, 0.05, 0.22, 0, hh + 0.01, zc);
  }
  for (const sx of [-1, 1]) {
    const zt = d / 2 + 0.42, zb = d / 2 + 1.55, yt = base + 0.95, yb = sh + 0.95;
    for (const [zz, yy] of [[zt, yt], [zb, yb]]) { part(0.12, 1.0, 0.12, MATS.timberLight, sx * 1.4, yy - 0.5, zz, g); blob(g, 0.13, 0.1, 0.13, sx * 1.4, yy + 0.04, zz); }
    const L = Math.hypot(zb - zt, yt - yb), rail = part(0.1, 0.1, L, MATS.timberLight, sx * 1.4, (yt + yb) / 2 - 0.1, (zt + zb) / 2, g);
    rail.rotation.x = Math.atan2(yt - yb, zb - zt);
    const rs = blob(g, 0.1, 0.07, L / 2, sx * 1.4, (yt + yb) / 2 - 0.03, (zt + zb) / 2); rs.rotation.x = rail.rotation.x;
  }

  // 박공 벽(삼각) + 팀버 + 다락 둥근창
  const gs = new THREE.Shape(); gs.moveTo(-w / 2, 0); gs.lineTo(w / 2, 0); gs.lineTo(0, roofH); gs.closePath();
  const gable = new THREE.Mesh(new THREE.ExtrudeGeometry(gs, { depth: d, bevelEnabled: false }), plaster);
  gable.position.set(0, topY, -d / 2); gable.castShadow = true; gable.userData.noOutline = true; g.add(gable);
  const a = Math.atan2(roofH, w / 2), ov = 0.8;
  for (const zs of [1, -1]) {
    const zf = zs * (d / 2 + 0.06);
    part(0.2, roofH * 0.86, 0.14, MATS.timber, 0, topY + roofH * 0.43, zf, g);
    for (const s of [-1, 1]) { const b = part(Math.hypot(w / 2, roofH) * 0.86, 0.16, 0.14, MATS.timber, s * (w / 4 - 0.12), topY + roofH / 2 - 0.2, zf, g); b.rotation.z = -s * a; }
  }
  const ac = new THREE.Vector3(0, topY + roofH * 0.42, d / 2 + 0.05);
  const att = new THREE.Mesh(new THREE.CircleGeometry(0.34, 22), MATS.glass); att.position.copy(ac); g.add(att);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.07, 8, 24), MATS.timber); ring.position.copy(ac); ring.userData.noOutline = true; g.add(ring);
  part(0.05, 0.7, 0.05, MATS.timber, ac.x, ac.y, ac.z + 0.04, g); part(0.7, 0.05, 0.05, MATS.timber, ac.x, ac.y, ac.z + 0.04, g);
  glow(g, ac.x, ac.y, ac.z + 0.5, 2.2, 0.55);

  // 지붕: 목재 + 두껍고 둥근 눈 + 처마 끝 늘어진 눈
  const ex = w / 2 + ov, ey = topY - ov * Math.tan(a), ay = topY + roofH + 0.05;
  const L = Math.hypot(ex, ay - ey), cx = ex / 2, cy = (ay + ey) / 2, RD = d + 1.5;
  for (const s of [-1, 1]) {
    const r = part(L, 0.2, d + 1.2, roofMat, s * cx, cy, 0, g, { out: true, shadow: true }); r.rotation.z = -s * a;
    const nx = s * Math.sin(a), ny = Math.cos(a);
    const sn = snowSlab(L * 0.97, 0.42, RD, s, s * cx + nx * 0.3, cy + ny * 0.3, g, x + s); sn.rotation.z = -s * a;
    snowRoll(g, s * (ex - 0.08), ey + 0.32, RD, 0.3, x * 3 + s);                                 // 처마 끝 폭신하게 늘어진 눈
    for (let i = 0; i < 9; i++) {                                                                  // 늘어진 눈
      const rr = 0.1 + rg() * 0.1;
      blob(g, rr, rr * (1.3 + rg() * 0.8), rr, s * (ex - 0.1), ey + 0.1 - rr * 0.6, -RD / 2 + 0.2 + i * (RD - 0.4) / 8 + (rg() - 0.5) * 0.15);
    }
  }
  snowRoll(g, 0, ay + 0.2, RD, 0.38, z * 5);                                                     // 용마루 눈
  for (const zs of [-1, 1]) blob(g, 0.38, 0.38, 0.38, 0, ay + 0.2, zs * RD / 2);

  // 굴뚝 + 눈 + 연기
  const chx = chim * w * 0.24, chy = topY + roofH * 0.52 + 0.75;
  part(0.85, 2.1, 0.85, MATS.stoneChim, chx, chy, -d * 0.15, g, { out: true, shadow: true });
  blob(g, 0.62, 0.22, 0.62, chx, chy + 1.1, -d * 0.15);
  addSmoke(g, chx, chy + 1.2, -d * 0.15);

  // 랜턴(문 옆) + 작은 나무 간판(앞마당)
  const lx = 0.9;
  part(0.5, 0.06, 0.06, MATS.timber, lx + 0.1, base + 1.95, 0.25, df);
  const lant = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 0.24), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd890).multiplyScalar(2.0) })); lant.position.set(lx + 0.3, base + 1.75, 0.3); df.add(lant);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.16, 4), MATS.timber); cap.rotation.y = Math.PI / 4; cap.position.set(lx + 0.3, base + 1.99, 0.3); cap.userData.noOutline = true; df.add(cap);
  glow(df, lx + 0.3, base + 1.75, 0.5, 1.0, 0.45);
  if (sign) {   // 표지판은 상점에만
    const post = part(0.12, 1.1, 0.12, MATS.timberLight, -2.4, 0.55, d / 2 + 1.7, g); post.userData.keep = true;
    const board = part(1.0, 0.5, 0.08, MATS.timberLight, -2.4, 1.05, d / 2 + 1.78, g, { out: true, shadow: true }); board.material = mat(0xffffff, { map: signTexture(sign) }); board.userData.keep = true;
    blob(g, 0.55, 0.08, 0.14, -2.4, 1.33, d / 2 + 1.78).userData.keep = true;
  }

  // 장작더미 (오른쪽 벽 옆)
  const wp = new THREE.Group(); wp.position.set((wing > 0 ? -1 : 1) * (w / 2 + 0.55), 0, -d * 0.12); g.add(wp);
  [[5, 0.13], [4, 0.37], [3, 0.61]].forEach(([n, yy], row) => {
    for (let i = 0; i < n; i++) {
      const lg = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 1.2, 9), [MATS.log, MATS.logEnd, MATS.logEnd]);
      lg.rotation.x = Math.PI / 2; lg.position.set((i - (n - 1) / 2) * 0.255, yy, 0); lg.castShadow = true; lg.userData.noOutline = true; wp.add(lg);
    }
  });
  blob(wp, 0.78, 0.1, 0.66, 0, 0.78, 0);

  // 별채: 옆에 붙은 낮은 한 칸 (같은 벽·지붕, 옆으로 경사진 지붕 + 창 하나)
  if (wing) {
    const aw = 2.6, ad = d * 0.7, ah = h * 0.72, ax = wing * (w / 2 + aw / 2 - 0.05), az = -d * 0.08;
    part(aw + 0.3, base, ad + 0.3, MATS.stone, ax, base / 2, az, g, { out: true, shadow: true });
    part(aw, ah, ad, plaster, ax, base + ah / 2, az, g, { out: true, shadow: true });
    for (const px of [-aw / 2, aw / 2]) part(0.2, ah, 0.14, MATS.timber, ax + px, base + ah / 2, az + ad / 2 + 0.06, g);
    part(aw + 0.2, 0.2, 0.16, MATS.timber, ax, base + ah - 0.05, az + ad / 2 + 0.07, g);
    const wf = new THREE.Group(); wf.position.set(ax, 0, az + ad / 2); g.add(wf); latticeWindow(wf, 0, base + ah * 0.48, 1.0, 0.9, shutter);
    const sl = 0.42, ry = base + ah + 0.35, rl = (aw + 0.6) / Math.cos(sl);   // 본채 벽에서 바깥쪽으로 내려가는 지붕
    const ar = part(rl, 0.18, ad + 0.9, roofMat, ax + wing * 0.15, ry, az, g, { out: true, shadow: true }); ar.rotation.z = -wing * sl;
    const as = snowSlab(rl * 0.96, 0.36, ad + 1.1, wing, ax + wing * 0.15 - wing * Math.sin(sl) * 0.25, ry + Math.cos(sl) * 0.25, g, x + 7); as.position.z = az; as.rotation.z = -wing * sl;
    snowRoll(g, ax + wing * (aw / 2 + 0.3), ry - Math.sin(sl) * (aw / 2 + 0.15) + 0.1, ad + 1.1, 0.24, x * 3 + 9).position.z = az;
    glow(g, ax, base + ah * 0.48, az + ad / 2 + 0.6, 2.4, 0.5);
  }
  // 현관 지붕: 문 위로 튀어나온 작은 박공 차양 + 기둥 2개
  if (porch) {
    const pz = d / 2 + 0.75, py = base + 2.55;
    for (const sx of [-1, 1]) { part(0.14, py - base, 0.14, MATS.timberLight, sx * 1.05, base + (py - base) / 2, pz + 0.55, g); }
    for (const sx of [-1, 1]) {
      const pr = part(1.45, 0.12, 1.6, roofMat, sx * 0.62, py + 0.32, pz, g, { out: true, shadow: true }); pr.rotation.z = -sx * 0.5;
      const ps = snowSlab(1.4, 0.22, 1.7, sx, sx * 0.58, py + 0.47, g, x + sx * 5); ps.position.z = pz; ps.rotation.z = -sx * 0.5;
    }
  }

  // 집 둘레 눈더미 (문 앞쪽은 비움)
  for (let i = 0; i < 9; i++) {
    const th = (0.8 + (i / 8) * (Math.PI * 2 - 1.6)) * (i % 2 ? 1 : 1), r = 0.55 + rg() * 0.75;
    blob(g, r, r * (0.45 + rg() * 0.15), r * (0.8 + rg() * 0.3), Math.sin(th) * (w / 2 + 0.9 + rg() * 0.6), 0, Math.cos(th) * (d / 2 + 0.9 + rg() * 0.6));
  }

  // 집 앞 주황빛

  const dist = d / 2 + 2.1, fxw = x + Math.sin(phi) * dist, fzw = z + Math.cos(phi) * dist;
  HOUSES.push({ x, z, phi, w, d, base, h }); COLLIDERS.push({ x, z, r: Math.max(w, d) * 0.64 });
  g.userData.front = [fxw, fzw];
  return g;
}
// 마을배치도 기준 건물 6채: 집A(-16,4) 집B(-12,-14) 집C(12,-14) 집D(16,2) 상점(14,-6) 찻집(-14,-6)
// 집은 광장(0,1)을 중심으로 반지름 17 원 위에 약 36° 간격으로 고르게 (입구(남)·언덕(북)은 비움), 모두 광장을 바라봄
const ringPos = deg => [Math.cos(deg * Math.PI / 180) * 17, PLAZA.z + Math.sin(deg * Math.PI / 180) * 17];
const hE = house(...ringPos(128), 0xead2b8, undefined, { w: 5.4, d: 4.8, roofH: 3.4, shutter: 0x3f6b4a, porch: true, chim: -1, rng: mulberry32(128) });   // 하프팀버 집 (뾰족 지붕 + 현관): 입구 왼쪽
const hA = house(...ringPos(165), 0xd6a96a, undefined, { w: 5.4, d: 4.6, h: 4.4, roofH: 2.3, floors: 2, shutter: 0x2f5a7a, roof: [70, 82, 104], chim: -1 });   // 좁고 높은 2층집 (푸른 지붕)
const hB = house(...ringPos(236), 0xe2c69a, undefined, { w: 5.6, roofH: 2.2, shutter: 0x3f6b4a, wing: -1, roof: [62, 86, 60] });   // 왼쪽 별채가 붙은 집 (초록 지붕)
// 레시피북 상점: 일반 집보다 크고 화려한 가게 건물 (빨간 벽 + 크림 장식, 가로 지붕, 모서리 뾰족탑, 진열창, 줄무늬 차양, 큰 간판, 앞 데크)
const awningTex = canvasTex(256, 64, (x, W, H) => { for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? '#f4ead8' : '#c8443a'; x.fillRect(i * W / 8, 0, W / 8, H); } });
function recipeShop(x, z) {
  const W = 7.6, D = 5.6, base = 0.5, h = 3.6, topY = base + h, fz = D / 2, g = new THREE.Group(); g.position.set(x, 0, z);
  const phi = Math.atan2(PLAZA.x - x, PLAZA.z - z); g.rotation.y = phi; scene.add(g);
  const wall = mat(0xc0604c, { map: stuccoTex }), trim = MATS.timberLight, dark = MATS.timber;
  part(W + 0.5, base, D + 0.5, MATS.stone, 0, base / 2, 0, g, { out: true, shadow: true });              // 돌 기단
  part(W, h, D, wall, 0, base + h / 2, 0, g, { out: true, shadow: true });                                // 빨간 벽
  for (const s of [-1, 1]) part(0.3, h + 0.1, 0.3, trim, s * W / 2, base + h / 2, fz, g, { out: true }); // 모서리 크림 기둥
  part(W + 0.3, 0.26, 0.3, trim, 0, topY, fz + 0.02, g, { out: true });                                 // 처마 띠
  // 앞면: 가운데 아치 문 + 양쪽 큰 진열창(안쪽 따뜻한 불빛)
  const f = new THREE.Group(); f.position.z = fz; g.add(f);
  archMesh(f, 0.95, 1.3, 0.14, dark, 0, base, 0.04); archMesh(f, 0.78, 1.3, 0.06, MATS.glassWarm, 0, base, 0.13);
  glow(f, 0, base + 1.3, 0.8, 1.9, 0.4);
  for (const s of [-1, 1]) {
    const cx = s * 2.4, cy = base + 1.45;
    part(2.1, 1.75, 0.14, trim, cx, cy, 0.05, f, { out: true });
    const gl = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.45, 0.1), MATS.glassWarm); gl.position.set(cx, cy, 0.1); f.add(gl);
    part(0.07, 1.45, 0.06, trim, cx, cy, 0.17, f);
    part(2.4, 0.12, 0.45, trim, cx, cy - 0.95, 0.2, f, { out: true }); blob(f, 1.15, 0.1, 0.2, cx, cy - 0.88, 0.22);   // 진열대 + 눈
    glow(f, cx, cy, 0.6, 3.4, 0.55);
  }
  // 줄무늬 차양 + 물결 끝
  const awM = mat(0xffffff, { map: awningTex, side: THREE.DoubleSide });
  const aw = new THREE.Mesh(new THREE.BoxGeometry(W - 0.2, 0.06, 1.3), awM); aw.position.set(0, base + 2.7, fz + 0.55); aw.rotation.x = 0.5; g.add(aw);
  for (let i = 0; i < 10; i++) {
    const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 14, 1, false, 0, Math.PI), mat(i % 2 ? 0xf4ead8 : 0xc8443a));
    sc.rotation.set(Math.PI / 2, 0, Math.PI / 2); sc.position.set(-(W - 0.2) / 2 + (i + 0.5) * (W - 0.2) / 10, base + 2.42, fz + 1.12); sc.scale.set(1, 1, (W - 0.2) / 10 / 0.6); g.add(sc);
  }
  const bulbM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd27a).multiplyScalar(2.2) });
  for (let i = 0; i < 9; i++) { const bx = -W / 2 + 0.4 + i * (W - 0.8) / 8, by = base + 2.22 - Math.sin(i / 8 * Math.PI) * 0.16; const b = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), bulbM); b.position.set(bx, by, fz + 1.15); g.add(b); }
  // 큰 간판 (차양 위, 벽 위쪽)
  const board = part(3.8, 0.95, 0.16, trim, 0, topY + 0.6, fz + 0.75, g, { out: true }); board.material = mat(0xffffff, { map: signTexture('양마을 상점') });
  blob(g, 1.95, 0.12, 0.16, 0, topY + 1.1, fz + 0.75); for (const s of [-1, 1]) part(0.12, 0.9, 0.12, dark, s * 1.5, topY + 0.1, fz + 0.7, g);   // 지붕 앞 간판 + 받침
  // 지붕: 가로 방향 박공(집은 앞이 삼각형, 상점은 옆이 삼각형) + 두꺼운 눈
  const rg = new THREE.Group(); rg.rotation.y = Math.PI / 2; g.add(rg);
  const a = 0.62, rh = D / 2 * Math.tan(a), gs = new THREE.Shape(); gs.moveTo(-D / 2, 0); gs.lineTo(D / 2, 0); gs.lineTo(0, rh); gs.closePath();
  const gable = new THREE.Mesh(new THREE.ExtrudeGeometry(gs, { depth: W, bevelEnabled: false }), wall); gable.position.set(0, topY, -W / 2); gable.castShadow = true; gable.userData.noOutline = true; rg.add(gable);
  const ov = 0.8, ex = D / 2 + ov, ey = topY - ov * Math.tan(a), ay = topY + rh + 0.05, L = Math.hypot(ex, ay - ey), RD = W + 1.2;
  for (const s of [-1, 1]) {
    const r = part(L, 0.22, W + 0.9, MATS.roof, s * ex / 2, (ay + ey) / 2, 0, rg, { out: true, shadow: true }); r.rotation.z = -s * a;
    const sn = snowSlab(L * 0.97, 0.42, RD, s, s * ex / 2 + s * Math.sin(a) * 0.3, (ay + ey) / 2 + Math.cos(a) * 0.3, rg, 11 + s); sn.rotation.z = -s * a;
    snowRoll(rg, s * (ex - 0.08), ey + 0.32, RD, 0.3, 13 + s);
  }
  snowRoll(rg, 0, ay + 0.2, RD, 0.38, 17);
  // 앞 지붕 위 작은 박공 창(도머): 둥근 창에 불빛
  const dm = new THREE.Group(); dm.position.set(-2.7, topY + 0.55, fz - 0.4); g.add(dm);
  part(1.5, 1.1, 1.2, wall, 0, 0.3, 0, dm, { out: true, shadow: true });
  const ds = new THREE.Shape(); ds.moveTo(-0.95, 0); ds.lineTo(0.95, 0); ds.lineTo(0, 0.8); ds.closePath();
  const dr = new THREE.Mesh(new THREE.ExtrudeGeometry(ds, { depth: 1.5, bevelEnabled: false }), MATS.snow); dr.position.set(0, 0.85, -0.75); dr.userData.noOutline = true; dm.add(dr);
  const ow = new THREE.Mesh(new THREE.CircleGeometry(0.3, 20), MATS.glassWarm); ow.position.set(0, 0.35, 0.61); dm.add(ow); glow(dm, 0, 0.35, 0.9, 1.8, 0.6);
  // 오른쪽 앞 모서리 뾰족탑 (가게의 상징)
  const tw = new THREE.Group(); tw.position.set(W / 2 - 0.1, 0, fz - 0.1); g.add(tw);
  part(1.7, base + h + 1.6, 1.7, trim, 0, (base + h + 1.6) / 2, 0, tw, { out: true, shadow: true });
  const tt = topY + 1.6;
  for (const s of [-1, 1]) part(0.12, 0.9, 0.1, dark, s * 0.3, tt - 0.75, 0.86, tw);
  const tg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.75, 0.08), MATS.glassWarm); tg.position.set(0, tt - 0.75, 0.86); tw.add(tg); glow(tw, 0, tt - 0.75, 1.2, 1.8, 0.6);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(1.45, 2.4, 4), MATS.roof); cone.rotation.y = Math.PI / 4; cone.position.y = tt + 1.2; cone.castShadow = true; tw.add(cone);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(1.2, 1.5, 4), MATS.snow); cap.rotation.y = Math.PI / 4; cap.position.y = tt + 1.62; cap.userData.noOutline = true; tw.add(cap);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd54a).multiplyScalar(2) })); knob.position.y = tt + 2.5; tw.add(knob);
  // 굴뚝 + 연기 (뒤쪽)
  part(0.8, 2.0, 0.8, MATS.stoneChim, -W * 0.3, topY + rh * 0.55, -fz * 0.4, g, { out: true, shadow: true });
  blob(g, 0.58, 0.2, 0.58, -W * 0.3, topY + rh * 0.55 + 1.05, -fz * 0.4); addSmoke(g, -W * 0.3, topY + rh * 0.55 + 1.1, -fz * 0.4);
  // 앞 데크 + 계단 + 문 옆 랜턴
  part(W - 0.4, base, 1.5, trim, 0, base / 2, fz + 0.75, g, { out: true, shadow: true }); blob(g, 0.5, 0.06, 0.4, -W / 2 + 0.8, base, fz + 1.1);
  part(2.6, base / 2, 0.5, MATS.stoneStep, 0, base / 4, fz + 1.75, g, { out: true });
  const lanM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd890).multiplyScalar(2.0) });
  for (const s of [-1, 1]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.36, 0.26), lanM); l.position.set(s * 1.25, base + 2.0, fz + 0.25); g.add(l); glow(g, s * 1.25, base + 2.0, fz + 0.5, 1.0, 0.45); }
  // 문 앞 소품: 나무 상자 · 통
  part(0.8, 0.6, 0.6, trim, W / 2 + 0.8, 0.3, fz + 0.4, g, { out: true, shadow: true }); blob(g, 0.42, 0.08, 0.32, W / 2 + 0.8, 0.61, fz + 0.4);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.8, 14), MATS.log); bar.position.set(-W / 2 - 0.6, 0.4, fz + 0.3); bar.castShadow = true; g.add(bar); blob(g, 0.34, 0.08, 0.34, -W / 2 - 0.6, 0.8, fz + 0.3);
  const pl = new THREE.PointLight(0xffa04a, 10, 11, 2); pl.position.set(0, 2.4, fz + 1.8); g.add(pl);
  HOUSES.push({ x, z, phi, w: W, d: D, base, h }); COLLIDERS.push({ x, z, r: W * 0.58 });
  const dist = fz + 2.1; g.userData.front = [x + Math.sin(phi) * dist, z + Math.cos(phi) * dist];
  return g;
}
const hC = recipeShop(16, 5.2);   // 상점: 광장 동쪽 (맨 오른쪽 집과 자리 교환, 옆집과 간격을 두려고 입구 쪽으로)
const hD = house(...ringPos(304), 0xe2c69a, undefined, { w: 5.0, d: 4.6, roofH: 3.2, shutter: 0x7a4a6a, porch: true, rng: mulberry32(304) });   // 하프팀버 집 (작은 것)
const hShop = house(...ringPos(340), 0xd9b27a, undefined, { w: 6.2, d: 4.8, sign: '상점', shutter: 0xb5483d, porch: true, wing: 1, roof: [128, 52, 40] });   // 현관 지붕 + 오른쪽 별채 (붉은 지붕)
const hTea = house(...ringPos(200), 0xead2b8, undefined, { w: 5.0, d: 4.8, roofH: 3.6, shutter: 0x7a4a6a, porch: true, chim: -1 });   // 뾰족 지붕 작은 집 + 현관 지붕
// 겨울 마을 GLB (assets/world): 집은 기존 위치·방향·충돌·문 앞 지점 그대로 두고 모양만 snow_cottage로 교체 (조명·글로우·상점 간판은 유지)
const WPN = ['snow_cottage', 'banner_lamp', 'plaza_tree', 'snow_fence'], WPT = {};
for (const n of WPN) WPT[n] = await makeWinterProp(n);
const wp = n => WPT[n].clone(true);
// 길: 회보라 돌바닥 (입구 → 중앙 광장의 메인 길 + 광장 → 각 집 문 앞). 광장이 노점을 한 바퀴 도는 순환 동선
const trail = pathRibbon;
trail([[0, 33], [0, 25], [0, 17], [0, 9.5]], 4.2);                                             // 입구 → 광장 (곧은 직선: 양옆 울타리가 반듯하게 평행)
for (const h of [hA, hB, hC, hD, hE, hShop, hTea]) { const f = h.userData.front, dx = f[0] - PLAZA.x, dz = f[1] - PLAZA.z, l = Math.hypot(dx, dz); trail([[PLAZA.x + dx / l * 9.5, PLAZA.z + dz / l * 9.5], [PLAZA.x + dx * 0.72 + dz / l * 1.2, PLAZA.z + dz * 0.72 - dx / l * 1.2], f], 2.0); }

const STREAMPTS = [];                                   // 개울(물 표현)은 쓰지 않음: 평지 중심

// 눈밭 요철: 마을(광장/집/개울) 가까이는 평평하게, 바깥으로 갈수록 완만하게 출렁이는 눈 언덕
{
  const g = new THREE.PlaneGeometry(110, 110, 80, 80); g.rotateX(-Math.PI / 2);
  const P = g.attributes.position, sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), z = P.getZ(i), r = Math.hypot(x, z);
    let amp = 0.6 * sm(15, 26, Math.hypot(x - PLAZA.x, z - PLAZA.z)) * (1 - sm(42, 54, r));   // 높이 차이 최소화
    for (const h of HOUSES) amp *= sm(5, 12, Math.hypot(x - h.x, z - h.z));
    amp *= sm(3, 6, Math.abs(x)) * sm(5, 9, Math.hypot(x, z - 28));   // 입구 길은 평평하게
    P.setY(i, amp * (0.1 + 0.14 * (Math.sin(x * 0.21 + 1.3) * Math.cos(z * 0.17) + 0.6 * Math.sin(x * 0.47 + z * 0.39) + 0.3 * Math.sin(z * 0.83 - x * 0.31))));
  }
  g.computeVertexNormals();
  const bump = new THREE.Mesh(g, mat(0xfff4e4, { map: snowBase.share(110 / SNOW_TILE, 110 / SNOW_TILE, 0.75, 0.75) }));   // 오프셋으로 바깥 땅과 무늬를 맞춤 bump.receiveShadow = true; bump.userData.noOutline = true; scene.add(bump);
  ground.position.y = -0.06;
}

// 소품/나무/눈사람/가로등/눈더미: Kenney Holiday Kit (village.js, decor.js)
const village = await buildVillage({ groundSnow: ground.material, wp, STALL, THREE, scene, mat, toonGrad, rng, R, PLAZA, HOUSES, COLLIDERS, ROADPTS, PATHS, STREAMPTS, catmull, ribbonGeo, glow, glowTex, addOutlines, box, skyGroup, HOUSE_FRONTS: [hA, hB, hC, hD, hE, hShop, hTea].map(h => h.userData.front), PLAZA_R,
  extra: (v, c) => buildDecor(v, c) });

// ---------- 붕어빵 노점 ----------
// 한국식 겨울 포장마차. 앞쪽(+z)은 광장, 뒤쪽은 판매자 통로.
const cart = new THREE.Group();
cart.position.copy(STALL);
scene.add(cart);
function cartPart(geometry, material, x, y, z, parent = cart) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.userData.noOutline = true;
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh); return mesh;
}
const steel = new THREE.MeshStandardMaterial({color:0xa89f91, roughness:0.52, metalness:0.15});
const rubber = mat(0x3e3632);
function panel(w,h,d,m,x,y,z) { return cartPart(new THREE.BoxGeometry(w,h,d),m,x,y,z); }
// 붕어빵 포차 (모두 3D 메시): 경사진 줄무늬 천막 지붕 + 네 방향 스캘럽 + 눈, 좌우·뒤 반투명 비닐막(앞은 개방), 빨간 등, 전구줄, 간판·붕어빵, 바퀴 2개
const redM=mat(0xc8443a), woodM2=mat(0x8a5a35), creamTop=mat(0xf6efe2), snowM=mat(0xf7f8ff), poleM=mat(0x9a948c), hubM=mat(0xe8cf9e);
// 본체: 빨간 몸통 + 원목 테두리 + 크림색 작업대
panel(4.95,0.66,1.72,redM,0,0.69,0);
panel(4.9,0.08,1.8,woodM2,0,0.36,0);
panel(4.9,0.08,1.8,woodM2,0,1.0,0);
panel(4.84,0.09,2.36,creamTop,0,1.035,0);   // 작업대: 옆 비닐막(x ±2.45) 안쪽으로
for(const x of [-2.42,2.42]) panel(0.05,0.66,3.3,redM,x,0.69,-0.61);
// 바퀴 2개 (앞면)
for(const x of [-1.75,1.75]){
  const w=cartPart(new THREE.CylinderGeometry(0.34,0.34,0.14,20),rubber,x,0.34,0.93);w.rotation.x=Math.PI/2;
  const h=cartPart(new THREE.CylinderGeometry(0.2,0.2,0.16,16),hubM,x,0.34,0.93);h.rotation.x=Math.PI/2;
  const c=cartPart(new THREE.CylinderGeometry(0.06,0.06,0.18,10),woodM2,x,0.34,0.93);c.rotation.x=Math.PI/2;
}
// 지지대: 네 모서리 원기둥 (천막 처마까지)
const RX=2.72,RZ=2.04,CZ=-0.59,EAVE=3.45,RIDGE=4.05;   // 천막 지붕: 처마 반폭(x)·반깊이(z)·가운데 z·처마/용마루 높이
for(const x of [-2.42,2.42]) for(const z of [-2.30,1.12]) cartPart(new THREE.CylinderGeometry(0.06,0.06,EAVE,10),poleM,x,EAVE/2,z);
// 천막 지붕: 4각 절두체(두께 있는 입체) + 경사면을 따라 내려오는 빨강·아이보리 줄무늬
const stripeTex=(()=>{const c=document.createElement('canvas');c.width=64;c.height=4;const g=c.getContext('2d');g.fillStyle='#c8443a';g.fillRect(0,0,32,4);g.fillStyle='#f6e6cc';g.fillRect(32,0,32,4);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=THREE.RepeatWrapping;t.repeat.set(28,1);t.magFilter=THREE.NearestFilter;return t;})();
const tentM=mat(0xffffff,{map:stripeTex});
const frustum=(rt,rb,h)=>new THREE.CylinderGeometry(rt,rb,h,4,1,false,Math.PI/4);   // 반지름 r → 반폭 r*RX, 반깊이 r*RZ (아래 scale)
const S2=Math.SQRT2;
const roof=cartPart(frustum(0.42,1,RIDGE-EAVE),[tentM,snowM,redM],0,(EAVE+RIDGE)/2,CZ);roof.scale.set(RX*S2,1,RZ*S2);
// 처마 띠 + 스캘럽 (네 방향 모두, 둥글게 내려옴)
const tabGeo=w=>{const sh=new THREE.Shape();sh.moveTo(-w/2,0);sh.lineTo(w/2,0);sh.lineTo(w/2,-0.2);sh.absarc(0,-0.2,w/2,0,Math.PI,true);sh.closePath();
  const g=new THREE.ExtrudeGeometry(sh,{depth:0.03,bevelEnabled:false,curveSegments:10});g.translate(0,0,-0.015);return g;};
const creamTab=mat(0xf6e6cc);
for(const [len,x,z,ry] of [[RX*2,0,CZ+RZ,0],[RX*2,0,CZ-RZ,Math.PI],[RZ*2,-RX,CZ,-Math.PI/2],[RZ*2,RX,CZ,Math.PI/2]]){
  const g=new THREE.Group();g.position.set(x,EAVE+0.04,z);g.rotation.y=ry;cart.add(g);
  const n=Math.round(len/0.46),w=len/n,geo=tabGeo(w);
  for(let i=0;i<n;i++) cartPart(geo,i%2?creamTab:redM,-len/2+w*(i+0.5),0,0.02,g);
  cartPart(new THREE.BoxGeometry(len+0.06,0.12,0.06),redM,0,0,0,g);
}
// 지붕 위 눈: 꼭대기 눈 이불 + 경사 위쪽을 덮은 눈 + 가장자리 눈덩이
const snowCap=cartPart(frustum(0.4,0.48,0.12),snowM,0,RIDGE+0.05,CZ);snowCap.scale.set(RX*S2,1,RZ*S2);
const snowSlope=cartPart(frustum(0.43,0.72,0.3),snowM,0,RIDGE-0.13,CZ);snowSlope.scale.set(RX*S2,1,RZ*S2);
const snowBall=new THREE.SphereGeometry(1,12,8);
for(let i=0;i<20;i++){const t=i/20*4,k=Math.floor(t),f=t-k,hx=0.71*RX,hz=0.71*RZ;
  const [x,z]=[[-hx+2*hx*f,hz],[hx,hz-2*hz*f],[hx-2*hx*f,-hz],[-hx,-hz+2*hz*f]][k];
  const b=cartPart(snowBall,snowM,x,RIDGE-0.27,CZ+z);b.scale.set(0.26,0.1+0.03*(i%3),0.26);}
// 비닐 바람막이 (좌·우·뒤): 위아래 빨간 띠 + 반투명 빨간 비닐 + 빛 반사 줄
const vinylM=new THREE.MeshStandardMaterial({color:0xff7a62,transparent:true,opacity:0.3,roughness:0.15,metalness:0,depthWrite:false,side:THREE.DoubleSide});
const shineM=new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0.14,depthWrite:false,side:THREE.DoubleSide});
for(const [len,y0,x,z,ry] of [[5.34,0.02,0,-2.33,0]]){   // 뒤쪽 비닐 (좌우는 아래 세로형 바람막이)
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=ry;cart.add(g);
  const h=EAVE-y0;
  const v=cartPart(new THREE.BoxGeometry(len,h-0.3,0.015),vinylM,0,y0+0.12+(h-0.3)/2,0,g);v.castShadow=false;v.renderOrder=2;
  cartPart(new THREE.BoxGeometry(len+0.04,0.2,0.04),redM,0,EAVE-0.1,0,g);
  cartPart(new THREE.BoxGeometry(len+0.04,0.2,0.04),redM,0,y0+0.1,0,g);
  for(let i=0;i<Math.round(len/0.9);i++){const s=cartPart(new THREE.PlaneGeometry(0.05,h-0.6),shineM,-len/2+0.45+i*0.9+0.2*Math.sin(i*3),y0+h/2,0.012,g);s.castShadow=s.receiveShadow=false;}
}
// 좌·우 세로형 비닐 바람막이: 천막 옆 처마 안쪽에서 조리대 아래까지 늘어지고, 아래로 갈수록 바깥으로 살짝 벌어짐 + 세로 주름.
// 두께 있는 박스 메시를 휘어서 만듦 → 옆에서 보면 두께·굴곡이 보임. 맨 아래는 두꺼운 빨간 천 마감.
{
  const sideVinylM=new THREE.MeshStandardMaterial({color:0xffa898,emissive:0x5a1a0c,emissiveIntensity:0.22,transparent:true,opacity:0.32,roughness:0.12,metalness:0,depthWrite:false,side:THREE.DoubleSide});
  const VX=RX-0.05, VTOP=EAVE-0.02, VBOT=0.42, SKB=0.06, Z0=-2.38, Z1=1.2, VL=Z1-Z0;
  const fold=(lx,amp)=>amp*Math.sin(lx*2*Math.PI/0.5+1.3*Math.sin(lx*2.1));   // 세로 주름 (간격 일정치 않게)
  const prof=(lx,y)=>{const v=Math.min(1,Math.max(0,(VTOP-y)/(VTOP-VBOT))),u=lx/VL+0.5;
    return 0.03+0.17*v**1.6*(0.45+0.55*Math.sin(Math.PI*u))+fold(lx,0.008+0.03*v);};   // 위는 처마에 붙고, 아래로 갈수록 바깥으로 불룩
  const sheet=(y1,y2,depth,sx,sy,off,m,g)=>{const geo=new THREE.BoxGeometry(VL,y2-y1,depth,sx,sy,1);geo.translate(0,(y1+y2)/2,0);
    const p=geo.attributes.position;for(let i=0;i<p.count;i++) p.setZ(i,p.getZ(i)+off(p.getX(i),p.getY(i)));
    geo.computeVertexNormals();return cartPart(geo,m,0,0,0,g);};
  for(const s of [-1,1]){
    const g=new THREE.Group();g.position.set(s*VX,0,(Z0+Z1)/2);g.rotation.y=s*Math.PI/2;cart.add(g);   // 로컬 +z = 바깥쪽
    const v=sheet(VBOT,VTOP,0.018,56,18,prof,sideVinylM,g);v.castShadow=false;v.renderOrder=2;
    sheet(SKB,VBOT+0.06,0.05,56,3,(lx)=>prof(lx,VBOT)+fold(lx,0.025),redM,g);   // 빨간 천 마감 (비닐 밑단을 살짝 덮음)
    sheet(VTOP-0.1,VTOP+0.02,0.04,56,1,(lx)=>prof(lx,VTOP),redM,g);              // 위 처마에 물리는 빨간 띠
    // 기둥과 연결: 앞·뒤 기둥에서 비닐까지 짧은 쇠 걸이 (위·가운데·아래)
    for(const pz of [-2.30,1.12]) for(const y of [1.2,2.1,3.0]){
      const lx=-s*(pz-(Z0+Z1)/2), out=VX+prof(lx,y)-2.42;   // 그룹 로컬 x로 환산한 비닐 위치까지 길이
      const r=cartPart(new THREE.CylinderGeometry(0.018,0.018,out,6),poleM,s*(2.42+out/2),y,pz);r.rotation.z=Math.PI/2;
    }
  }
}
// 천막 아래 전구줄 (앞 처마)
for(let k=0;k<4;k++){
  const x0=-2.6+k*1.3,y0=EAVE-0.5,zz=CZ+RZ-0.02,pts=[];for(let j=0;j<=8;j++){const t=j/8;pts.push(new THREE.Vector3(x0+t*1.3,y0-0.14*Math.sin(t*Math.PI),zz));}
  cartPart(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),16,0.012,5),rubber,0,0,0);
  for(const t of [0.3,0.7]) cartPart(new THREE.SphereGeometry(0.085,12,8),MATS.glassWarm,x0+t*1.3,y0-0.14*Math.sin(t*Math.PI)-0.09,zz);
}
// 양쪽 빨간 등 (앞 기둥에 매달림)
const lanternM=mat(0xff6a3a,{emissive:0xff4a1a,emissiveIntensity:0.9}), lanternRib=mat(0xc8401f,{emissive:0x80200a,emissiveIntensity:0.6});
for(const s of [-1,1]){
  const g=new THREE.Group();g.position.set(s*2.42,2.45,1.32);cart.add(g);
  const body=cartPart(new THREE.SphereGeometry(1,16,12),lanternM,0,0,0,g);body.scale.set(0.22,0.28,0.22);body.castShadow=false;
  for(const y of [-0.14,0,0.14]){const r=cartPart(new THREE.TorusGeometry(0.22*Math.sqrt(1-(y/0.28)**2),0.008,6,20),lanternRib,0,y,0,g);r.rotation.x=Math.PI/2;}
  cartPart(new THREE.CylinderGeometry(0.11,0.11,0.06,12),woodM2,0,0.29,0,g);
  cartPart(new THREE.CylinderGeometry(0.11,0.11,0.06,12),woodM2,0,-0.29,0,g);
  cartPart(new THREE.BoxGeometry(0.03,0.2,0.03),poleM,0,0.41,-0.1,g);
}
// 간판: 두께 있는 나무 판 + 앞면 '원조 붕어빵'
{
  const c=document.createElement('canvas');c.width=768;c.height=208;const p=c.getContext('2d');
  p.fillStyle='#8a5a35';p.fillRect(0,0,768,208);p.fillStyle='#f6e2b8';p.beginPath();p.roundRect(18,18,732,172,26);p.fill();
  p.fillStyle='#b98a55';for(const cx of [50,718]){p.beginPath();p.arc(cx,104,10,0,7);p.fill();}
  p.fillStyle='#5a3318';p.font='bold 100px "NPS","Malgun Gothic",sans-serif';p.textAlign='center';p.textBaseline='middle';p.fillText('원조 붕어빵',384,110,600);
  const map=new THREE.CanvasTexture(c);map.colorSpace=THREE.SRGBColorSpace;
  const face=mat(0xffffff,{map,emissive:0x33200c,emissiveMap:map});
  const sign=cartPart(new THREE.BoxGeometry(2.3,0.62,0.08),[woodM2,woodM2,woodM2,woodM2,face,woodM2],0,3.86,CZ+RZ+0.14);sign.rotation.x=-0.08;
}
function cartSign(text,w,h,x,y,z) {
  const c=document.createElement('canvas');c.width=768;c.height=192;
  const pen=c.getContext('2d');pen.fillStyle='#8a5a35';pen.beginPath();pen.roundRect(0,0,768,192,26);pen.fill();
  pen.fillStyle='#f6e2b8';pen.beginPath();pen.roundRect(16,16,736,160,18);pen.fill();
  pen.fillStyle='#b98a55';for(const [cx,cy] of [[44,96],[724,96]]){pen.beginPath();pen.arc(cx,cy,9,0,7);pen.fill();}
  pen.fillStyle='#4a2a18';pen.font='bold 92px "NPS","Malgun Gothic",sans-serif';pen.textAlign='center';pen.textBaseline='middle';pen.fillText(text,384,101,600);
  const map=new THREE.CanvasTexture(c);map.colorSpace=THREE.SRGBColorSpace;
  return cartPart(new THREE.PlaneGeometry(w,h),mat(0xffffff,{map,emissive:0x33200c,emissiveMap:map}),x,y,z);
}
cartSign('원조 붕어빵',2.2,0.55,0,0.69,0.871);
addSmoke(cart,0.9,4.2,-0.3);
const MOLD_Y=1.08, mold=new THREE.Group();
mold.position.set(STALL.x,MOLD_Y,STALL.z);scene.add(mold);
const slots=[],hitMat=new THREE.MeshBasicMaterial({visible:false});
// 붕어빵 굽기 바: 꼬리 위에 꼬리 폭만큼. 표시가 왼→오로 움직이고 초록 칸에서 꺼내면 맛있고, 빨간 칸으로 넘어가면 탄다
// 붕어빵 굽기 바(assets/ui/bake_bar.webp + bake_needle.png): 꼬리 위에서 늘 화면을 향하고, 초침이 왼→오로 움직인다
// 노란 칸(맛있음)에서 꺼내면 좋고, 붉은 칸으로 넘어가면 탄다. 그림의 칸 위치에 맞춰 익힘 정도를 구간별로 옮김
const BAR_W=0.4,BAR_H=BAR_W*329/1919,BAR_X=[0.05,0.961],BAR_MAX=1.6,BAR_Z=[0.378,0.735];   // 바 그림의 노란 칸 위치(0~1). 왼쪽 경계는 그림을 늘려 0.29→0.378로 좁힘
const barT=d=>Math.max(0,Math.min(1,d/BAR_MAX));   // 초침은 처음부터 끝까지 같은 속도
const FISH_PEAK=BAR_MAX*(BAR_Z[0]+BAR_Z[1])/2,fishQ=d=>Math.max(0,1-Math.abs(d-FISH_PEAK)/0.65),FISH_DONE=BAR_MAX*BAR_Z[0];   // 붕어빵 맛: 노란 칸 가운데가 최고, 노란 칸 안이면 '괜찮아요' 이상, 바 끝이면 숯
const uiTex=(f,x0,y0,x1,y1,W,H)=>{const t=new THREE.TextureLoader().load('assets/ui/'+f);t.colorSpace=THREE.SRGBColorSpace;t.repeat.set((x1-x0)/W,(y1-y0)/H);t.offset.set(x0/W,(H-y1)/H);return t;};
const barTex=(()=>{const c=document.createElement('canvas');c.width=2000;c.height=688;const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.repeat.set(1919/2000,329/688);t.offset.set(44/2000,161/688);
 const im=new Image();im.onload=()=>{const x=c.getContext('2d');x.drawImage(im,0,0);x.drawImage(im,300,0,375,688,300,0,529,688);t.needsUpdate=true;};im.src='assets/ui/bake_bar.webp';return t;})(),   // 노란 칸 왼쪽 경계를 오른쪽으로: 왼쪽 연한 칸(x300~675)을 가로로 늘려 그림
 needleTop=uiTex('bake_needle.png',17,19,181,185,205,440),needleBot=uiTex('bake_needle.png',17,285,181,421,205,440);   // 초침 가운데 막대 100px를 잘라 짧게
function makeBakeBar(){
 const g=new THREE.Group();g.position.set(0.27,0.32,0);g.visible=false;
 const quad=(tex,w,h,ro)=>{const m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({map:tex,transparent:true,depthTest:false,depthWrite:false}));m.renderOrder=ro;m.userData.noOutline=true;g.add(m);return m;};
 const UP=0.016;quad(barTex,BAR_W,BAR_H,20).position.y=UP;   // 꼬리보다 살짝 위
 const px=BAR_H*1.7/402,mk=new THREE.Group(),y0=UP-BAR_H*0.17;g.add(mk);g.userData.mk=mk;   // 초침: 끝이 바 안쪽 칸을 가리킴
 const top=quad(needleTop,164*px,166*px,21),bot=quad(needleBot,164*px,136*px,21);mk.add(top,bot);bot.position.y=y0+68*px;top.position.y=y0+136*px+83*px;
 return g;
}
const _bq=new THREE.Quaternion();
const ironStd=c=>{const m=new THREE.MeshStandardMaterial({color:c,roughness:0.58,metalness:0.12,side:THREE.DoubleSide});m.userData.keep=true;return m;};   // 뚜껑과 같은 윤기 있는 주철 재질
const iron=ironStd(0x4f4b57), cavity=mat(0x1c1a1f), detail=mat(0x4a4650);
const turn=new THREE.Group();mold.add(turn);   // 드래그로 돌아가는 불판
const fishTurn=new THREE.Group(),fishKit=new THREE.Group();turn.add(fishTurn);mold.add(fishKit);   // 붕어빵 도구 묶음 (Tab으로 호떡 도구와 바꿔 보임)
const fishSilhouette=new THREE.Shape();
// UI 아이콘(bungeoppang.png) 모양 붕어빵: 둥근 머리(-x) + 등지느러미(+y) + 가운데가 파인 부채꼴 꼬리(+x)
{
 const F=0.92,V=(x,y)=>new THREE.Vector2(x*F,y*F),fs=fishSilhouette,q=(cx,cy,x,y)=>fs.quadraticCurveTo(cx*F,cy*F,x*F,y*F);
 fs.moveTo(-0.335*F,-0.02*F);
 fs.splineThru([V(-0.31,0.09),V(-0.24,0.165),V(-0.13,0.2)]);   // 머리 위
 q(-0.06,0.27,0.03,0.25);q(0.12,0.22,0.17,0.1);                  // 등지느러미
 q(0.19,0.075,0.2,0.07);q(0.27,0.17,0.335,0.16);                 // 꼬리 위쪽 끝
 q(0.31,0.08,0.28,0);q(0.31,-0.08,0.335,-0.15);                  // 꼬리 가운데 홈 → 아래쪽 끝
 q(0.27,-0.15,0.2,-0.08);
 fs.splineThru([V(0.12,-0.17),V(0,-0.215),V(-0.13,-0.21),V(-0.25,-0.16),V(-0.32,-0.08),V(-0.335,-0.02)]);   // 배 → 턱
}
{ // 간판 위 붕어빵 장식 (틀과 같은 윤곽을 두께 있게)
 const g=new THREE.Group();g.position.set(0,4.33,CZ+RZ+0.14);g.scale.setScalar(1.55);cart.add(g);
 const geo=new THREE.ExtrudeGeometry(fishSilhouette,{depth:0.05,bevelEnabled:true,bevelThickness:0.03,bevelSize:0.025,bevelSegments:3,curveSegments:20});geo.translate(0,0,-0.025);
 cartPart(geo,mat(0xf2b04e),0,0,0,g);
 cartPart(new THREE.SphereGeometry(0.025,10,8),mat(0x3a2412),-0.2,0.06,0.06,g);
 for(const x of [0.0,0.07,0.14]){const r=cartPart(new THREE.TorusGeometry(0.09,0.008,6,16,Math.PI*0.8),mat(0xc9822e),x,0,0.06,g);r.rotation.z=Math.PI*0.6;}
}
// 은색 원형 철판 둘레에 검은 주철 물고기 틀 4개를 방사형으로 (머리=바깥, 꼬리=가운데 쪽). 앞(+z, 플레이어 정면: 머리가 나를 향함)·오른쪽·뒤·왼쪽
const R0=0.6,ANGS=[Math.PI/2,0,-Math.PI/2,Math.PI];
const centers=ANGS.map(a=>[Math.cos(a)*R0,Math.sin(a)*R0]);
const slotRot=ANGS.map(a=>-(a+Math.PI));   // 틀의 로컬 +x(꼬리)가 가운데를 향하도록
const plate=new THREE.Shape();plate.absarc(0,0,1.04,0,Math.PI*2,false);
const outline=fishSilhouette.getPoints(16);
centers.forEach(([x,z],k)=>{
 const th=slotRot[k],c=Math.cos(th),s=Math.sin(th),cut=new THREE.Path();
 outline.forEach((p,i)=>{const lx=p.x,lz=-p.y,wx=x+lx*c+lz*s,wz=z-lx*s+lz*c;if(i)cut.lineTo(wx,-wz);else cut.moveTo(wx,-wz);});
 cut.closePath();plate.holes.push(cut);
});
cartPart(new THREE.CylinderGeometry(1.06,1.03,0.12,64),cavity,0,0.06,0,mold);
const topPlate=new THREE.ExtrudeGeometry(plate,{depth:0.05,bevelEnabled:false,curveSegments:32});topPlate.rotateX(-Math.PI/2);
cartPart(topPlate,iron,0,0.121,0,fishTurn);
const rim=cartPart(new THREE.TorusGeometry(1.04,0.04,8,80),ironStd(0x3c3943),0,0.17,0,mold);rim.rotation.x=Math.PI/2;
const lidMat=mat(0x2a292e),lids=[],castIron=ironStd(0x46434e),floorIron=ironStd(0x55515d);
const fp16=outline.map(p=>new THREE.Vector2(p.x,p.y));
const frameShape=new THREE.Shape(fp16.map(p=>new THREE.Vector2(p.x*1.18,p.y*1.18)));frameShape.holes.push(new THREE.Path(fp16));
const lidRingShape=new THREE.Shape(fp16.map(p=>new THREE.Vector2(p.x*1.12,p.y*1.12)));lidRingShape.holes.push(new THREE.Path(fp16.map(p=>new THREE.Vector2(p.x*0.98,p.y*0.98))));
const lidRing=new THREE.ExtrudeGeometry(lidRingShape,{depth:0.018,bevelEnabled:true,bevelThickness:0.008,bevelSize:0.008,bevelSegments:4,curveSegments:24});lidRing.translate(0,0,0.008);lidRing.rotateX(-Math.PI/2);   // 뚜껑 테두리 (가운데는 볼록한 붕어빵 껍데기)
const frameGeo=new THREE.ExtrudeGeometry(frameShape,{depth:0.02,bevelEnabled:false,curveSegments:16});frameGeo.rotateX(-Math.PI/2);   // 검은 주철 테두리
const floorGeo=new THREE.ShapeGeometry(new THREE.Shape(fp16));floorGeo.rotateX(-Math.PI/2);                                           // 틀 바닥
const LID_OPEN=2.0;   // 열린 뚜껑 각도 (클수록 더 젖혀짐)
centers.forEach(([cx,rz],k)=>{
 const unit=new THREE.Group();unit.position.set(cx,0,rz);unit.rotation.y=slotRot[k];fishTurn.add(unit);   // 이 틀의 모든 부품(테두리·음각·경첩·뚜껑·클릭판)이 한 몸으로 움직인다
 cartPart(frameGeo,castIron,0,0.171,0,unit);
 cartPart(floorGeo,floorIron,0,0.126,0,unit);
 const hit=new THREE.Mesh(new THREE.BoxGeometry(0.72,0.11,0.46),hitMat);hit.position.set(0,0.20,0);unit.add(hit);
 const slot={x:cx,z:rz,rot:slotRot[k],state:'empty',d:[0,0],down:0,flip:0,flipT:1,group:null,hit,batter:null};
 hit.userData.slot=slot;slots.push(slot);
 slot.bar=makeBakeBar();unit.add(slot.bar);   // 꼬리 위 굽기 바
 // 뚜껑은 모두 몸통 옆 가장자리(로컬 -z)에 경첩을 달아 왼쪽으로 젖혀진다 (같은 회전 방향이라 서로 부딪히지 않음)
 const sideHinge=true,hx=0,hz=-1,ext=0.235;
 const lid=new THREE.Group();lid.position.set(hx*ext,0.2,hz*ext);unit.add(lid);
 const lg=lidRing.clone();lg.translate(-hx*ext,0,-hz*ext);
 const lm=new THREE.Mesh(lg,lidMat);lm.userData.slot=slot;lm.castShadow=true;lid.add(lm);lids.push(lm);
 const pin=cartPart(new THREE.CylinderGeometry(0.024,0.024,0.5,10),mat(0x16151a),hx*(ext+0.01),0.2,hz*(ext+0.01),unit);if(sideHinge)pin.rotation.z=Math.PI/2;else pin.rotation.x=Math.PI/2;   // 경첩 이음새
 for(const b of [-0.17,0.17])cartPart(new THREE.BoxGeometry(sideHinge?0.1:0.07,0.06,sideHinge?0.07:0.1),castIron,hx*(ext+0.01)+(sideHinge?b:0),0.185,hz*(ext+0.01)+(sideHinge?0:b),unit);
 slot.lid=lid;slot.open=true;slot.hAxis=new THREE.Vector3(hz,0,-hx);slot.ang=LID_OPEN;
});
const batterShape=buildFishHalf(true);batterShape.scale(1,0.6,1);batterShape.translate(0,-0.004,0);   // 반죽: 붕어빵과 같은 윤곽에서 가장자리부터 둥글게 부푼 높이맵 (꼬리 끝도 얇게 자연스럽게)
const batterStd=fish=>{const m=new THREE.MeshPhysicalMaterial({color:0xf2cf78,emissive:0x2a1a06,roughness:0.5,metalness:0,clearcoat:0.35,clearcoatRoughness:0.38,sheen:0.2,sheenColor:new THREE.Color(0xfff0c8)});if(fish){m.alphaMap=batterShape.userData.mask;m.alphaTest=0.5;m.side=THREE.DoubleSide;}m.userData.keep=true;return m;},batterMaterial=batterStd(true),hotBatterMat=batterStd();
// 붓는 중인 반죽: 물고기 모양 메시를 쓰되, 붓는 지점(uC)에서 반지름 uR 밖은 버려서 액체처럼 퍼져 차오르게 한다
function makePourMat(fish){
 const m=batterStd(fish),u={uC:{value:new THREE.Vector2()},uR:{value:0},uT:{value:0}};m.userData.u=u;
 m.onBeforeCompile=sh=>{Object.assign(sh.uniforms,u);
  sh.vertexShader='varying vec3 vLP;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvLP=position;');
  sh.fragmentShader='varying vec3 vLP;uniform vec2 uC;uniform float uR;uniform float uT;\n'+sh.fragmentShader.replace('#include <clipping_planes_fragment>','#include <clipping_planes_fragment>\nvec2 dP=vLP.xz-uC;float an=atan(dP.y,dP.x);if(length(dP)+0.018*sin(an*6.0+uT*5.0)+0.012*sin(an*11.0-uT*7.0)>uR)discard;');};
 m.customProgramCacheKey=()=>'pourBatter';return m;
}
let fishGeo = null;
// 오른쪽 반죽 주전자: 드래그해서 틀 위로 가져가면 기울어지며 반죽이 부어진다
const KETTLE_HOME = new THREE.Vector3(-1.6, 0, -0.15), kOrange = mat(0xf2a31c), kDark = mat(0x2b2623);
const pitcher = new THREE.Group(); pitcher.position.copy(KETTLE_HOME); pitcher.scale.setScalar(1.1); fishKit.add(pitcher);
cartPart(new THREE.LatheGeometry([[0.001, 0], [0.2, 0], [0.26, 0.05], [0.3, 0.15], [0.29, 0.26], [0.22, 0.34], [0.13, 0.38], [0.1, 0.385]].map(p => new THREE.Vector2(p[0], p[1])), 28), kOrange, 0, 0, 0, pitcher);   // 몸통
const lid = cartPart(new THREE.SphereGeometry(0.115, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), kOrange, 0, 0.385, 0, pitcher); lid.scale.y = 0.7;                                                        // 뚜껑
cartPart(new THREE.SphereGeometry(0.034, 10, 8), kDark, 0, 0.47, 0, pitcher);                                                                                                                      // 꼭지
const spoutCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(0.26, 0.1, 0), new THREE.Vector3(0.36, 0.18, 0), new THREE.Vector3(0.44, 0.3, 0), new THREE.Vector3(0.5, 0.38, 0)]);
cartPart(new THREE.TubeGeometry(spoutCurve, 14, 0.036, 10), kOrange, 0, 0, 0, pitcher);                                                                                                            // 주둥이
const handleArc = cartPart(new THREE.TorusGeometry(0.2, 0.02, 8, 24, Math.PI), kDark, 0, 0.34, 0, pitcher); handleArc.rotation.y = Math.PI / 2;                                                       // 손잡이
cartPart(new THREE.BoxGeometry(0.1, 0.035, 0.07), kDark, 0, 0.545, 0, pitcher);                                                                                                                    // 손잡이 검은 띠
const spoutTip = new THREE.Object3D(); spoutTip.position.set(0.5, 0.38, 0); pitcher.add(spoutTip);
const pitcherHit = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.75, 0.7), hitMat); pitcherHit.position.set(0.1, 0.3, 0); pitcher.add(pitcherHit);
// 팥 통 + 숟가락: 통을 누른 채 드래그하면 숟가락이 팥을 퍼서 따라온다
// 알갱이 재질(팥소·설탕): 바탕색 위에 작은 알갱이 점을 찍은 텍스처 + 울퉁불퉁한 표면. 점토 재질로 바꾸지 않음(keep)
function grainMat(base, specks, n, rough) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.fillStyle = base; x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < n; i++) { x.fillStyle = specks[i % specks.length]; x.beginPath(); x.arc(Math.random() * 128, Math.random() * 128, 0.8 + Math.random() * 2.2, 0, Math.PI * 2); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: rough, metalness: 0 }); m.userData.keep = true; return m;
}
const lumpy = (g, amt, f = 9) => { const p = g.attributes.position, v = new THREE.Vector3();   // 위치 기반 잡음이라 이음새가 벌어지지 않음
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 1 + amt * (Math.sin(v.x * f * 7.1 + v.z * f * 3.3) * Math.cos(v.z * f * 6.7 - v.y * f * 4.1) + 0.5 * Math.sin((v.x + v.z) * f * 13.7)); if (v.y > 1e-4) v.y *= k; v.x *= 1 + (k - 1) * 0.4; v.z *= 1 + (k - 1) * 0.4; p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals(); return g; };
const steelM = steel, pasteM = grainMat('#5c1a1e', ['#7d2a26', '#43101a', '#8e3a2e', '#2e0a10'], 900, 0.72);   // 팥소 (알갱이, 은은한 윤기)
function makeSpoon(withPaste, pm = pasteM) {
  const g = new THREE.Group();
  cartPart(new THREE.CylinderGeometry(0.014, 0.014, 0.42, 8), steelM, 0, 0, -0.23, g).rotation.x = Math.PI / 2;
  cartPart(new THREE.SphereGeometry(0.075, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), steelM, 0, 0, 0, g);
  if (withPaste) { const p = cartPart(new THREE.SphereGeometry(0.07, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), pm, 0, 0, 0, g); p.scale.y = 0.65; }
  return g;
}
const beanBowl = new THREE.Group(); beanBowl.position.set(0, 0, -1.34); beanBowl.scale.setScalar(0.8); fishKit.add(beanBowl);   // 소스통 크기 80%
const bowlWood = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#7a4a2e'; x.fillRect(0, 0, 256, 64);   // 월넛 원목: 은은한 세로 나뭇결
    for (let i = 0; i < 70; i++) { x.strokeStyle = `rgba(${Math.random() < 0.5 ? '60,34,20' : '150,100,64'},${0.12 + Math.random() * 0.14})`; x.lineWidth = 0.6 + Math.random() * 1.6; const px = Math.random() * 256; x.beginPath(); x.moveTo(px, 0); x.bezierCurveTo(px + (Math.random() - 0.5) * 10, 20, px + (Math.random() - 0.5) * 10, 44, px + (Math.random() - 0.5) * 6, 64); x.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.x = 2; return t; })();
const bowlWoodM = (o) => { const m = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, flatShading: true, ...o }); m.userData.keep = true; return m; };
const bowlMats = [bowlWoodM({ map: bowlWood }), bowlWoodM({ color: 0x4a2a18 }), bowlWoodM({ color: 0xead7b8 })];
function buildBowl(g) {   // 팥·소스 공통 그릇: 월넛 원목 몸통 + 짙은 갈색 띠 + 크림 베이지 테두리
  cartPart(new THREE.CylinderGeometry(0.31, 0.28, 0.16, 28), bowlMats[0], 0, 0.08, 0, g);
  cartPart(new THREE.CylinderGeometry(0.2985, 0.2945, 0.02, 28, 1, true), bowlMats[1], 0, 0.075, 0, g);
  cartPart(new THREE.TorusGeometry(0.3, 0.022, 6, 28), bowlMats[2], 0, 0.16, 0, g).rotation.x = Math.PI / 2;
}
buildBowl(beanBowl);
const pasteTex = (() => {   // 팥소 사진(위에서 본 원형)을 팥 더미에 위에서 내려 씌움. gray: 다른 맛용 무채색 결
  const cv = document.createElement('canvas'); cv.width = cv.height = 512; const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  const gv = document.createElement('canvas'); gv.width = gv.height = 512; const gt = new THREE.CanvasTexture(gv); gt.colorSpace = THREE.SRGBColorSpace;
  const im = new Image(); im.onload = () => {
    const tc = document.createElement('canvas'); tc.width = im.width; tc.height = im.height; const tx = tc.getContext('2d'); tx.drawImage(im, 0, 0);
    const d = tx.getImageData(0, 0, im.width, im.height).data; let x0 = im.width, y0 = im.height, x1 = 0, y1 = 0;
    for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) { const i = (y * im.width + x) * 4; if (d[i] + d[i + 1] + d[i + 2] < 450) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
    const c = cv.getContext('2d'), mx = (x1 - x0) * 0.08, my = (y1 - y0) * 0.08; c.drawImage(im, x0 + mx, y0 + my, x1 - x0 - mx * 2, y1 - y0 - my * 2, 0, 0, 512, 512); t.needsUpdate = true;
    const px = c.getImageData(0, 0, 512, 512), a = px.data; let mean = 0; for (let i = 0; i < a.length; i += 4) mean += a[i] + a[i + 1] + a[i + 2]; mean /= a.length * 0.75;
    for (let i = 0; i < a.length; i += 4) a[i] = a[i + 1] = a[i + 2] = Math.min(255, (a[i] + a[i + 1] + a[i + 2]) / 3 / mean * 200);
    gv.getContext('2d').putImageData(px, 0, 0); gt.needsUpdate = true;
  }; im.src = 'assets/fish/bean_paste.webp';
  return { t, gt };
})();
function pasteMat(id) {   // 팥은 사진 그대로, 다른 맛은 같은 결에 맛 색만 입힘
  const m = new THREE.MeshStandardMaterial({ map: id === 'red' ? pasteTex.t : pasteTex.gt, roughness: 0.75, metalness: 0 });
  if (id !== 'red') m.color.setHex(SAUCE_COLOR[id]).multiplyScalar(1.27);
  m.userData.keep = true; return m;
}
const moundGeo = lumpy(new THREE.SphereGeometry(0.29, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2), 0.035, 4);
{ const P = moundGeo.attributes.position, uv = moundGeo.attributes.uv; for (let i = 0; i < P.count; i++) uv.setXY(i, 0.5 + P.getX(i) / 0.83, 0.5 - P.getZ(i) / 0.83); }   // 위에서 내려 찍는 평면 UV (사진 가장자리의 어두운 띠가 소스 테두리에 검게 찍혀 깨져 보이지 않게 안쪽만 씀)
const mound = cartPart(moundGeo, pasteMat('red'), 0, 0.14, 0, beanBowl); mound.scale.set(1.08, 0.4, 1.08);   // 테두리까지 빈틈없이 채움
const restSpoon = makeSpoon(false); restSpoon.position.set(0.1, 0.22, 0.02); restSpoon.rotation.set(0, 0.5, 0.12); beanBowl.add(restSpoon);
const spoonPasteM = mat(0x7a1f2b), activeSpoon = makeSpoon(true, spoonPasteM); activeSpoon.visible = false; mold.add(activeSpoon);   // 붕어빵·호떡 모드에서 함께 쓰는 끄는 숟가락
const trayHit = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.3, 0.7), hitMat); trayHit.position.set(0, 0.14, 0); beanBowl.add(trayHit);
trayHit.userData = { flavor: 'red', rest: restSpoon };
let spoonFrom = trayHit.userData;   // 지금 들고 있는 숟가락이 어느 통 것인지 (맛·내려놓을 숟가락)
// 레시피북을 사면 팥 통 옆에 그 맛의 소스통이 하나씩 놓인다 (팥 통처럼 숟가락을 끌어다 반죽 위에 올림)
const SAUCE_COLOR = { red: 0x6b1f2a, pizza: 0xd8452a, cream: 0xf3d98a, choco: 0x5a3220 }, SAUCE_HITS = [];
let sauceN = 0;
function addSauce(id) {
  const g = new THREE.Group(); g.position.set([-0.56, 0.56, -1.12][sauceN++ % 3], 0, beanBowl.position.z); g.scale.setScalar(0.8); fishKit.add(g);   // 통 사이 살짝만 띄움
  buildBowl(g);                                                                                       // 팥 통과 같은 그릇
  const m = cartPart(moundGeo, pasteMat(id), 0, 0.14, 0, g); m.scale.set(1.08, 0.4, 1.08);                        // 팥과 같은 모양·결, 색만 맛에 맞게
  const sp = makeSpoon(false); sp.position.set(0.1, 0.22, 0.02); sp.rotation.set(0, 0.5, 0.12); g.add(sp);
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.3, 0.7), hitMat); hit.position.set(0, 0.14, 0); hit.userData = { flavor: id, rest: sp }; g.add(hit); SAUCE_HITS.push(hit);
}
// ---------- 호떡 도구 (Tab으로 붕어빵 도구와 바꿔 보임): 평평한 철판 · 누르개(주전자 자리) · 반죽 통 · 설탕 통 · 작업판 ----------
const hotPlate = cartPart(new THREE.CylinderGeometry(1.04, 1.04, 0.05, 64), iron, 0, 0.146, 0, turn); hotPlate.visible = false;   // 물고기 구멍 없는 평평한 철판
const hotKit = new THREE.Group(); mold.add(hotKit); hotKit.visible = false;   // 호떡 도구 묶음
const woodM = mat(0x9a6a44);
const PRESS_HOME = KETTLE_HOME.clone().add(new THREE.Vector3(0, 0, 0.35)), press = new THREE.Group(); press.position.copy(PRESS_HOME); hotKit.add(press);   // 누르개 자리: 주전자 자리보다 조금 위(안쪽)
{ const pSteel = new THREE.MeshStandardMaterial({ color: 0x9a97a3, roughness: 0.58, metalness: 0.12 }), pWood = new THREE.MeshStandardMaterial({ color: 0x7a4628, roughness: 0.7 }); pSteel.userData.keep = pWood.userData.keep = true;   // 불판보다 살짝 밝은 주철색, 반사·발광 없이 차분하게. 에셋처럼: 은색 둥근 판 + 은색 목 + 세운 나무 손잡이
  cartPart(new THREE.CylinderGeometry(0.235, 0.25, 0.05, 40), pSteel, 0, 0.025, 0, press);                     // 누르는 둥근 판 (두툼하게)
  cartPart(new THREE.CylinderGeometry(0.045, 0.06, 0.07, 20), pSteel, 0, 0.085, 0, press);                     // 은색 목
  cartPart(new THREE.CylinderGeometry(0.055, 0.068, 0.25, 20), pWood, 0, 0.245, 0, press);                     // 나무 손잡이
  cartPart(new THREE.SphereGeometry(0.055, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), pWood, 0, 0.37, 0, press); }   // 둥근 손잡이 끝
const pressHit = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), hitMat); pressHit.position.set(0, 0.25, 0); press.add(pressHit);
// 반죽 통(가운데) · 설탕 통(왼쪽) · 작업판(오른쪽): 반죽 통을 끌면 반죽 덩어리가 따라온다
const sugarM = grainMat('#8f5e33', ['#b07a42', '#6a3f1f', '#c9965c', '#5a3318', '#a8703a'], 2200, 0.95); sugarM.map.repeat.set(3, 3);   // 흑설탕 + 시나몬: 작은 황갈색 입자, 무광
const planarUV = (g, r) => { const P = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < P.count; i++) uv.setXY(i, 0.5 + P.getX(i) / (2 * r), 0.5 - P.getZ(i) / (2 * r)); return g; };   // 위에서 찍는 UV: 구 꼭대기로 결이 모여 소용돌이처럼 보이지 않게
const doughM = new THREE.MeshStandardMaterial({ color: 0xd69c7c, roughness: 0.95, metalness: 0 }); doughM.userData.keep = true;   // 따뜻한 크림 베이지 무광 밀가루 반죽
function makeBowl(x, m, spoon, z = -1.3) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(0.8); hotKit.add(g);   // 소스통 크기 80%
  if (spoon) buildBowl(g); else cartPart(new THREE.CylinderGeometry(0.31, 0.28, 0.16, 28), steel, 0, 0.08, 0, g);   // 설탕 통은 팥 통과 같은 갈색 원목 그릇
  cartPart(spoon ? planarUV(lumpy(new THREE.SphereGeometry(0.29, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), 0.012, 6), 0.29) : new THREE.SphereGeometry(0.27, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2), m, 0, 0.14, 0, g).scale.y = spoon ? 0.4 : 0.55;   // 설탕은 고운 더미, 반죽은 살짝 납작한 둥근 덩어리
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.3, 0.7), hitMat); hit.position.set(0, 0.14, 0); g.add(hit);
  if (spoon) { const sp = makeSpoon(false); sp.position.set(0.1, 0.22, 0.02); sp.rotation.set(0, 0.5, 0.12); g.add(sp); hit.userData = { rest: sp }; }   // 설탕 숟가락 (팥 숟가락처럼 끌어서 넣음)
  return hit;
}
const doughHit = makeBowl(0, doughM, false, -1.315), sugarHit = makeBowl(-1.4, sugarM, true, -0.72);   // 설탕 통: 누르개와 작업판 사이 빈자리
const BOARD = new THREE.Vector3(-0.8, 0.045, -1.3);   // 작업판 윗면
cartPart(new THREE.BoxGeometry(0.62, 0.045, 0.52), woodM, BOARD.x, 0.022, BOARD.z, hotKit);
// ---------- 호떡 만들기: 상태는 데이터(c.state)로 두고, 메시는 상태에 맞춰 모양·색만 바꾼다 ----------
// dough_raw(끌고 가는 덩어리) → dough_flat(작업판에서 퍼짐) → dough_filled(설탕) → dough_closed(오므림)
// → grilling(철판) → pressed(누르개) → flipped(뒤집음) → cooked(완성) / burned(탐·터짐)
const HOT_SHAPE = { dough_raw: [0.85, 2.8], dough_flat: [1.3, 0.9], dough_filled: [1.3, 0.9], dough_closed: [0.95, 2.4], grilling: [1, 2.2], pressed: [1.2, 1.15], flipped: [1.2, 1.15], cooked: [1.2, 1.15], burned: [1.2, 1.15], burst: [1.3, 0.85] };   // 철판에 6개가 들어가는 크기   // [가로, 세로] 배율
const GRILL = ['grilling', 'pressed', 'flipped', 'cooked', 'burned', 'burst'], onGrill = c => GRILL.includes(c.state);
const GREEN = { bake: [0.8, 1.25], press: [0.73, 1] };   // 고리가 초록인 구간 (굽기 정도 / 누르기 정도)
const BAKE_T = 6, PRESS_T = 1.6, GRILL_Y = 0.171;            // 한 면 알맞게 익는 시간(초) / 끝까지 누르는 시간 / 철판 윗면
const cakes = []; let dragCake = null, pressOn = null, pressDrag = false;
const sugarPile = planarUV(fixNormals(lumpy(new THREE.SphereGeometry(0.08, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0.05, 18)), 0.08);   // 반죽 위 소복한 설탕 더미 / 
const HOT_MAX = 1.6, gaugeGeo = new THREE.PlaneGeometry(0.72, 0.72); gaugeGeo.rotateX(-Math.PI / 2);
const GPX = 0.00036, gaugeNeedle = [[needleTop, 166, 0.305 + (136 + 83) * GPX], [needleBot, 136, 0.305 + 68 * GPX]].map(([t, h, u]) => { const g = new THREE.PlaneGeometry(164 * GPX, h * GPX); g.rotateX(-Math.PI / 2); g.translate(0, 0.006, -u); return [g, new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false })]; }), _gv = new THREE.Vector3();   // 붕어빵 바와 같은 초침: 끝이 고리 칸을 가리키게 눕혀 둔다
const gaugeTex = (() => {   // 호떡 굽기 고리: 붕어빵 바처럼 칸이 미리 그려져 있고 표시가 위에서 시계 방향으로 돈다 (연한 칸 → 노란 칸(맛있음) → 붉은 칸(탐))
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), R = 115, a0 = -Math.PI / 2, A = f => a0 + f * Math.PI * 2;
  const lo = GREEN.bake[0] / HOT_MAX, hi = GREEN.bake[1] / HOT_MAX, mix = (p, q, t) => `rgb(${p.map((v, i) => Math.round(v + (q[i] - v) * t))})`;
  const col = f => f < lo ? '#e3d0bb' : f < hi ? mix([255, 220, 90], [255, 176, 58], (f - lo) / (hi - lo)) : mix([240, 130, 72], [214, 80, 58], (f - hi) / (1 - hi));
  x.lineCap = 'round'; x.strokeStyle = '#6b3f22'; x.lineWidth = 22; x.beginPath(); x.arc(128, 128, R, 0, Math.PI * 2); x.stroke();
  x.lineCap = 'butt'; x.lineWidth = 15; for (let k = 0; k < 180; k++) { const f = k / 180; x.strokeStyle = col(f + 0.5 / 180); x.beginPath(); x.arc(128, 128, R, A(f), A(f + 1 / 180) + 0.01); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
function setCake(c, st) { c.state = st; c.pop = 1; c.sugar.visible = st === 'dough_filled' || st === 'burst'; }   // 터지면 설탕 속이 밖으로 보임
function newCake() {
  const g = makeHotteok(), sugar = new THREE.Mesh(sugarPile, sugarM); sugar.scale.y = 0.6; sugar.visible = false; g.add(sugar);
  g.traverse(o => { o.userData.noOutline = true; });
  const ring = new THREE.Mesh(gaugeGeo, new THREE.MeshBasicMaterial({ map: gaugeTex, transparent: true, depthWrite: false })); ring.visible = false; ring.userData.noOutline = true; turn.add(ring);
  const mk = new THREE.Group(); for (const [g, m] of gaugeNeedle) { const n = new THREE.Mesh(g, m); n.renderOrder = 2; n.userData.noOutline = true; mk.add(n); } ring.renderOrder = 1; ring.add(mk); ring.userData.mk = mk;   // 도는 초침
  const c = { state: 'dough_raw', g, hit: g, sugar, ring, d: [0, 0], side: 0, press: 0, pop: 0, flipT: 1, sugarT: 0, back: false, sx: 0.5, sy: 1 };
  g.position.set(0, 0.25, -1.3); mold.add(g); cakes.push(c); return c;
}
function removeCake(c) { c.g.parent.remove(c.g); turn.remove(c.ring); cakes.splice(cakes.indexOf(c), 1); if (dragCake === c) dragCake = null; }
const boardCake = () => cakes.find(c => !onGrill(c) && c.state !== 'dough_raw');   // 작업판 위 반죽 (한 번에 하나)
function startDough() {   // 1) 반죽 통을 누르면 동그란 덩어리가 마우스를 따라온다
  if (boardCake() || cakes.some(c => c.state === 'dough_raw')) { say('작업판의 반죽부터 철판에 올려요', 1.5); return; }
  dragCake = newCake(); sfx.click();
}
function addSugar() {     // 2) 작업판의 펴진 반죽에만 설탕
  const c = boardCake();
  if (!c) say('먼저 반죽 통을 끌어 작업판에 반죽을 올려요', 1.8);
  else if (c.state !== 'dough_flat') say(c.state === 'dough_filled' ? '설탕은 넣었어요. 반죽을 클릭해 닫아요' : '닫힌 반죽을 철판으로 끌어요', 1.6);
  else { setCake(c, 'dough_filled'); c.sugarT = 1; sfx.bean(); say('반죽을 클릭해 동그랗게 닫아요', 1.6); }
}
function dropSugar() {   // 설탕 숟가락을 작업판 반죽 위에서 놓으면 설탕이 들어간다
  spoonDrag = false; activeSpoon.visible = false; sugarHit.userData.rest.visible = true;
  mold.worldToLocal(activeSpoon.getWorldPosition(tmpV));
  if (Math.hypot(tmpV.x - BOARD.x, tmpV.z - BOARD.z) < 0.4) addSugar(); else say('설탕 숟가락을 작업판의 반죽 위에서 놓아요', 1.5);
}
function dropCake(c) {
  dragCake = null; { const p = cursorOnPlane(0.35); if (p) { c.g.parent.worldToLocal(tmpV.copy(p)); c.g.position.x = tmpV.x; c.g.position.z = tmpV.z; c.g.updateMatrixWorld(true); } }   // 놓은 순간의 마우스 위치로
  if (c.state === 'burst') {   // 터진 호떡: 쓰레기통 위에서 놓으면 버림, 아니면 제자리로
    ray.setFromCamera(mouse, camera);
    if (ray.intersectObject(binHit, false).length) { removeCake(c); sfx.burnt(); say('터진 호떡은 버렸어요', 1.4); } else c.g.position.copy(c.home);
    return;
  }
  if (c.state === 'dough_raw') {   // 작업판이면 퍼지고, 아니면 통으로 돌아간다
    mold.worldToLocal(c.g.getWorldPosition(tmpV));
    if (Math.hypot(tmpV.x - BOARD.x, tmpV.z - BOARD.z) < 0.45) { c.g.position.set(BOARD.x, c.g.position.y, BOARD.z); setCake(c, 'dough_flat'); sfx.bean(); say('설탕 숟가락을 끌어 반죽 위에 놓아요', 1.6); }
    else { c.back = true; say('반죽은 작업판(나무판)에 놓아요', 1.5); }
  } else if (c.state === 'dough_closed') {   // 4) 철판 빈자리면 굽기 시작
    turn.worldToLocal(c.g.getWorldPosition(tmpV));
    const inPlate = Math.hypot(tmpV.x, tmpV.z) < 0.8, free = cakes.filter(o => o !== c && onGrill(o)).length < 6 && cakes.every(o => o === c || !onGrill(o) || Math.hypot(o.g.position.x - tmpV.x, o.g.position.z - tmpV.z) > 0.47);   // 철판에 최대 6개
    if (inPlate && free) { turn.attach(c.g); c.g.rotation.set(0, 0, 0); setCake(c, 'grilling'); sfx.start(); say('지글지글! 누르개를 끌어 호떡 위에서 꾹 눌러요', 2); }
    else { c.g.position.set(BOARD.x, c.g.position.y, BOARD.z); say(inPlate ? '다른 호떡과 너무 가까워요' : '철판 위에 놓아요', 1.4); }
  }
}
function releasePress() {   // 5) 누르개를 뗀 순간의 누름 정도로 판정
  pressDrag = false; const c = pressOn; pressOn = null; if (!c) return;
  if (c.press < GREEN.press[0]) { say('고리가 노란 칸에 올 때까지 꾹 눌러요', 1.5); return; }
  c.pressOk = true; setCake(c, 'pressed'); sfx.bean();   // 누르기는 판정 없음
  say('꾹! 표시가 노란 칸에 오면 톡 눌러 뒤집어요', 2);
}
function clickCake(c) {
  const st = c.state;
  if (st === 'dough_flat') say('설탕이 없으면 닫을 수 없어요. 설탕 숟가락을 끌어 와요', 1.6);
  else if (st === 'dough_filled') { setCake(c, 'dough_closed'); sfx.flip(); say('닫힌 반죽을 철판으로 끌어 올려요', 1.6); }   // 3) 설탕이 있어야 닫힌다
  else if (st === 'dough_closed') say('닫힌 반죽을 철판으로 끌어 올려요', 1.4);
  else if (st === 'grilling') say('누르개로 먼저 꾹 눌러요', 1.4);
  else if (st === 'burst') say('터진 호떡은 X키를 누르거나 쓰레기통으로 끌어 버려요', 1.6);
  else if (st === 'pressed') { c.side = 1; c.flipT = 0; setCake(c, 'flipped'); sfx.flip(); say(c.d[0] >= GREEN.bake[0] ? '톡! 잘 뒤집었어요' : '아직 덜 익었는데 뒤집었어요', 1.4); }   // 6) 뒤집기
  else if (st === 'flipped') { if (c.d[1] >= GREEN.bake[0]) { setCake(c, 'cooked'); takeOutCake(c); } else say('반대쪽도 표시가 노란 칸에 올 때까지 기다려요', 1.5); }   // 고리가 초록이면 바로 꺼냄
  else takeOutCake(c);   // 완성(또는 탄) 호떡은 클릭하면 진열대로
}
function updateCakes(dt, k) {
  if (menu !== 'hotteok') return;   // 붕어빵 도구를 보는 동안 호떡은 숨기고 멈춰 둔다
  // 누르개: 끄는 동안 마우스를 따라오고, 철판 위 굽는 호떡 위에 있으면 꾹 눌러진다
  let tx = PRESS_HOME.x, ty = 0, tz = PRESS_HOME.z, tgt = null;
  if (mode === 'first' && pressDrag) {
    const p = cursorOnPlane(0.3);
    if (p) {
      mold.worldToLocal(tmpV.copy(p)); tx = tmpV.x; tz = tmpV.z; ty = 0.45; turn.worldToLocal(tmpV.copy(p));
      tgt = cakes.find(c => onGrill(c) && Math.hypot(c.g.position.x - tmpV.x, c.g.position.z - tmpV.z) < 0.3);
      if (tgt && tgt.state !== 'grilling') tgt = null;   // 누르개는 굽기 시작한 호떡에만
    }
  }
  pressOn = tgt;
  if (tgt) { tgt.press += dt / PRESS_T; ty = GRILL_Y + 0.042 * (2.2 - 1.2 * Math.min(1, tgt.press)) * 2;
    if (tgt.press * 1.1 >= HOT_MAX) { setCake(tgt, 'burst'); pressOn = null; sfx.burnt(); say('앗, 너무 세게 눌러 호떡이 터졌어요! X키나 쓰레기통으로 버려요', 2.2); } }   // 고리가 빨간 칸 끝을 넘으면 터짐 (더는 안 구워짐)
  press.position.x += (tx - press.position.x) * k; press.position.y += (ty - press.position.y) * Math.min(1, k * 2); press.position.z += (tz - press.position.z) * k;
  for (const c of [...cakes]) {
    if (c !== pressOn && c.state === 'grilling') c.press = Math.max(0, c.press - dt * 2);   // 덜 누르고 떼면 다시 부푼다
    // 굽기: 철판에 닿은 면(c.side)만 익는다
    const cooking = menu !== 'fish' && onGrill(c) && c.state !== 'burned' && c.state !== 'grilling' && c.state !== 'burst';   // 붕어빵 화면에선 일시정지   // 누르개로 눌러 납작해진 뒤부터 익는다
    if (cooking) {
      const was = c.d[c.side]; c.d[c.side] += dt / BAKE_T;
      if (was < 1 && c.d[c.side] >= 1) { sparkle(c); if (c.state === 'flipped') setCake(c, 'cooked'); }
      if (c.d[c.side] >= 1.6) { c.d = [1.7, 1.7]; c.burnT = 0; setCake(c, 'burned'); sfx.burnt(); say('앗, 호떡이 탔어요! 우클릭으로 꺼내 진열하거나 X로 버려요', 2.2); }
    }
    if (menu !== 'fish' && onGrill(c) && c.state !== 'grilling' && c.state !== 'burst') emitSmoke(c, dt);   // 누른 뒤부터 지글지글 김 (너무 익으면 검게)
    setBake(c.g.userData.top, Math.max(c.d[0], c.d[1] * 0.7)); setBake(c.g.userData.bot, Math.max(c.d[1], c.d[0] * 0.7)); c.g.userData.top.material.userData.u.uUnder.value = c.d[1]; c.g.userData.bot.material.userData.u.uUnder.value = c.d[0];   // 윗면도 아랫면 열기로 따라 익어 타 가는 게 보이게
    // 모양: 상태별 배율로 부드럽게 + 바뀌는 순간 말랑하게 출렁
    let [sx, sy] = HOT_SHAPE[c.state];
    if (c.state === 'grilling' && c.press > 0) { const t = Math.min(1, c.press); sx += (1.2 - sx) * t; sy += (1.15 - sy) * t; }   // 납작해지는 한계: 가로 1.3배, 두께 1.15까지만
    c.sx += (sx - c.sx) * k; c.sy += (sy - c.sy) * k; c.pop = Math.max(0, c.pop - dt * 3);
    const w = Math.sin(c.pop * Math.PI * 2) * c.pop * 0.18; c.g.scale.set(c.sx * (1 + w), c.sy * (1 - w), c.sx * (1 + w));
    c.flipT = Math.min(1, c.flipT + dt * 3); c.g.rotation.x = c.side ? Math.PI * c.flipT : 0;
    const hop = Math.sin(c.flipT * Math.PI) * 0.3, half = 0.042 * c.g.scale.y;
    if (c === dragCake) { const p = cursorOnPlane(0.35); if (p) { c.g.parent.worldToLocal(tmpV.copy(p)); c.g.position.set(tmpV.x, 0.3 + half, tmpV.z); } }
    else if (c.back) { c.g.position.lerp(tmpV.set(0, 0.3, -1.3), k); if (Math.hypot(c.g.position.x, c.g.position.z + 1.3) < 0.05) removeCake(c); continue; }
    else c.g.position.y = (onGrill(c) ? GRILL_Y : BOARD.y) + half + hop;
    c.sugarT = Math.max(0, c.sugarT - dt * 3); c.sugar.position.y = 0.04 + c.sugarT * 0.5;   // 설탕이 톡 떨어진다
    // 타이밍 고리: 굽는 면의 익힘 정도만큼 표시가 돈다
    const pressing = menu !== 'fish' && c.state === 'grilling' && c.press > 0;   // 누르는 동안엔 고리가 누름 정도를 보여 줌 (노란 칸 = 다 눌림)
    c.ring.visible = cooking || pressing;   // 누른 뒤부터 고리가 서서히 차오름 (붕어빵 화면에선 숨김)
    if (c.ring.visible) {
      const v = pressing ? c.press * 1.1 : c.d[c.side];   // 누름: 노란 칸 = 알맞음, 빨간 칸 끝 = 터짐
      c.ring.position.set(c.g.position.x, GRILL_Y + 0.005, c.g.position.z); c.ring.scale.setScalar(Math.max(0.8, c.sx * 0.75)); turn.worldToLocal(camera.getWorldPosition(_gv)); c.ring.rotation.y = Math.atan2(_gv.x - c.ring.position.x, _gv.z - c.ring.position.z);   // 시작(12시)이 늘 화면 위쪽
      c.ring.userData.mk.rotation.y = -Math.min(1, v / HOT_MAX) * Math.PI * 2;
    }
  }
}
function hotMouseDown(e) {   // 호떡 모드 클릭: 호떡 · 누르개 · 반죽 통 · 설탕 통
  hoverSlot = pointedSlot();
  if (e.button === 2) { if (hoverSlot) takeOutCake(hoverSlot); return true; }
  ray.setFromCamera(mouse, camera);
  if (ray.intersectObjects(shelfBreads.children, true).length) return false;   // 진열대 빵은 원래 처리로 (담기·옮기기·버리기)
  const t = ray.intersectObjects([pressHit, doughHit, sugarHit], false)[0];
  down = { hot: true, kind: hoverSlot ? 'cake' : t ? (t.object === pressHit ? 'press' : t.object === doughHit ? 'dough' : 'sugar') : 'plate', x: e.clientX, y: e.clientY, moved: false, slot: hoverSlot };
  if (down.kind === 'press') pressDrag = true;
  if (down.kind === 'dough') startDough();
  if (down.kind === 'sugar') { const pm = activeSpoon.children[2]; activeSpoon.userData.m0 ??= pm.material; pm.material = sugarM; spoonDrag = true; activeSpoon.visible = true; sugarHit.userData.rest.visible = false; }   // 설탕 숟가락을 끌어 반죽 위에서 놓음
  return true;
}

// 타공 진열 선반: 처음엔 비어 있고, 다 구운 붕어빵을 끌어다 놓으면 쌓인다 (보유 개수와 같이 움직임)
panel(1.05, 0.065, 0.65, steel, 1.66, 1.16, -0.64);
for (let i = 0; i < 7; i++) panel(0.035, 0.04, 0.60, iron, 1.23 + i * 0.14, 1.22, -0.64);
const shelfHit = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.5, 0.75), hitMat); shelfHit.position.set(1.66, 1.4, -0.64); cart.add(shelfHit);
const shelfBreads = new THREE.Group(); cart.add(shelfBreads);
// 진열대 아래 쓰레기통: 진열된 빵을 끌어다 놓으면 버린다
const binM = ironStd(0x5d6b62), bin = new THREE.Group(); bin.position.set(1.66, 0, -1.28); cart.add(bin);
cartPart(new THREE.CylinderGeometry(0.19, 0.16, 0.6, 24, 1, true), binM, 0, 0.3, 0, bin);
cartPart(new THREE.CircleGeometry(0.16, 24), mat(0x1c1a1f), 0, 0.02, 0, bin).rotation.x = -Math.PI / 2;
cartPart(new THREE.TorusGeometry(0.19, 0.018, 8, 28), ironStd(0x48544c), 0, 0.6, 0, bin).rotation.x = Math.PI / 2;
const binHit = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.75, 12), hitMat); binHit.position.y = 0.35; bin.add(binHit);
function trashTray(i) { const f = trayF[i]; if (f == null) return; tray.splice(i, 1); trayF.splice(i, 1); trayB.splice(i, 1); sfx.burnt(); say(`${snackName(f)}을 버렸어요`, 1.4); updateHUD(); }
function renderShelf() {
  while (shelfBreads.children.length) shelfBreads.remove(shelfBreads.children[0]);
  tray.slice(0, 6).forEach((q, i) => {
    const bread = trayF[i] === 'hotteok' ? makeHotteok() : makeFish(); bread.position.set(1.26 + i * 0.16, 1.4, -0.64); bread.rotation.set(Math.PI / 2, Math.PI / 2, 0, 'YXZ'); bread.scale.setScalar(0.79);   // 배를 아래로 세워서 한 줄로 꽂아 둠
    const [bt, bb] = trayB[i] || [1, 1.05]; setBake(bread.userData.top, bt); setBake(bread.userData.bot, bb); shelfBreads.add(bread);   // 철판에서 꺼낸 굽기 상태 그대로
  });
}

// ---------- 쇼핑백: 노점 카운터에 놓이고, 붕어빵을 담으면 들고 다닌다 ----------
function makeBag() {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 144; const g = cv.getContext('2d');
  g.fillStyle = '#fbf3e6'; g.fillRect(0, 0, 128, 144); g.fillStyle = '#c8343a'; g.fillRect(0, 112, 128, 32);
  g.fillStyle = '#fff'; for (let x = 6; x < 128; x += 22) { g.beginPath(); g.arc(x, 112, 9, Math.PI, 0); g.fill(); }   // 아래 눈 무늬
  g.fillStyle = '#5c8a3a'; for (const [w, y] of [[22, 52], [30, 70], [38, 90]]) { g.beginPath(); g.moveTo(64, y - 24); g.lineTo(64 - w, y + 6); g.lineTo(64 + w, y + 6); g.fill(); }
  g.fillStyle = '#7a4a2a'; g.fillRect(58, 96, 12, 12);
  g.fillStyle = '#d24a4a'; g.font = 'bold 22px sans-serif'; g.fillText('✻', 14, 60); g.fillText('✻', 94, 72);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const face = mat(0xffffff, { map: tex }), side = mat(0xc8343a), inner = mat(0x6e2620);
  const bag = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.4, 0.18), [side, side, inner, side, face, face]); body.position.y = 0.2; body.castShadow = true; bag.add(body);
  const hm = mat(0x9a6a44);
  for (const z of [-0.07, 0.07]) { const h = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.012, 6, 18, Math.PI), hm); h.position.set(0, 0.4, z); bag.add(h); }
  const bowM = mat(0xd83a3a);
  for (const z of [-0.095, 0.095]) for (const s of [-1, 1]) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), bowM); b.scale.set(1.3, 0.75, 0.45); b.position.set(s * 0.05, 0.33, z); b.rotation.z = s * 0.3; bag.add(b); }
  for (const z of [-0.1, 0.1]) { const k = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), bowM); k.position.set(0, 0.33, z); bag.add(k); }
  const fill = new THREE.Group(); bag.add(fill); bag.userData.fill = fill;
  bag.traverse(o => { if (o.isMesh) o.userData.noOutline = true; });
  return bag;
}
const bagStall = makeBag(); bagStall.position.set(1.55, 1.08, 0.32); bagStall.scale.setScalar(1.5); bagStall.rotation.y = 0.35; bagStall.visible = false; cart.add(bagStall);   // 치운 소품 자리 (노점 안에서 보면 왼쪽 카운터)
const bagHand = makeBag(); bagHand.scale.setScalar(0.9); bagHand.position.set(-0.52, 0.04, 0.06); bagHand.visible = false;   // 오른손에 든 쇼핑백 (player에 붙임)
const TAIL_UP = 1;   // 붕어빵을 세워 넣을 때 꼬리가 위로 오게 하는 방향 (+1/-1)
function renderBag() {   // 붕어빵을 머리부터 세워 넣어서 담긴 개수만큼 꼬리가 쇼핑백 위로 보인다
  for (const b of [bagStall, bagHand]) {
    const f = b.userData.fill; while (f.children.length) f.remove(f.children[0]);
    const n = Math.min(bagQ.length, 6);
    bagQ.slice(0, n).forEach((q, i) => {
      const k = i - (n - 1) / 2, fish = bagF[i] === 'hotteok' ? makeHotteok() : makeFish(); fish.scale.setScalar(0.55);
      fish.position.set(k * 0.065, 0.32, (i % 2 ? 0.035 : -0.035)); fish.rotation.set(Math.PI / 2, 0, TAIL_UP * Math.PI / 2 - k * 0.16, 'ZYX');
      setBake(fish.userData.top, q > 0.5 ? 1.0 : 0.6); setBake(fish.userData.bot, q > 0.5 ? 1.05 : 0.65); f.add(fish);
    });
  }
}
function putInBag(i) {   // 진열대 간식을 쇼핑백에 담기 (주문과 상관없이 무엇이든 담을 수 있고, 건넬 때 쇼핑백에서 먼저 꺼내 줌)
  const f = trayF[i]; if (f == null) return;
  bagQ.push(tray.splice(i, 1)[0]); bagF.push(trayF.splice(i, 1)[0]); trayB.splice(i, 1); updateHUD();
  say(`쇼핑백에 ${snackName(f)}을 담았어요 (${bagQ.length}개)`, 1.8);
}

function cookColor(d) {
  const stops = [[0, [0.96, 0.9, 0.62]], [0.5, [0.9, 0.7, 0.35]], [1.0, [0.78, 0.48, 0.14]], [1.3, [0.42, 0.22, 0.09]], [1.6, [0.07, 0.05, 0.04]]];
  d = Math.max(0, d);
  for (let i = 1; i < stops.length; i++) if (d <= stops[i][0]) {
    const [a, ca] = stops[i - 1], [b, cb] = stops[i]; const t = (d - a) / (b - a);
    return new THREE.Color(ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t);
  }
  return new THREE.Color(0.05, 0.04, 0.03);
}

// ---------- 붕어빵 3D: 통통하게 부푼 반쪽(높이맵 메시) 두 장을 위아래로 맞붙인다. 머리는 -x, 등은 +y(모양 좌표)
// 높이 = 가장자리에서 둥글게 솟는 몸통 + 얕은 양각(눈·입술·아가미·비늘·지느러미 결). 'crust' 값(가장자리·양각일수록 큼)으로 구움색 그라데이션
const FISH_COL = { batter: new THREE.Color(0xf7e8c4), light: new THREE.Color(0xf6c76c), gold: new THREE.Color(0xf3a22f), caramel: new THREE.Color(0xe08726), edge: new THREE.Color(0xbc6420), burnt: new THREE.Color(0x7a3a1a), char: new THREE.Color(0x24150d) };   // 레퍼런스: 크림 → 밝은 황금 → 황금빛 오렌지 → 진갈색 + 탄 자국
function buildFishHalf(plain) {   // plain: 비늘·눈 같은 양각 없이 매끈한 반죽 모양
  const out = fishSilhouette.getPoints(40), box = new THREE.Box2().setFromPoints(out), pad = 0.004;
  const minX = box.min.x - pad, minY = box.min.y - pad, W = box.max.x - box.min.x + pad * 2, H = box.max.y - box.min.y + pad * 2, NX = 128, NY = Math.round(NX * H / W);
  const inside = (x, y) => { let c = false; for (let i = 0, j = out.length - 1; i < out.length; j = i++) { const a = out[i], b = out[j]; if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) c = !c; } return c; };
  const edgeDist = (x, y) => { let m = 1; for (let i = 0, j = out.length - 1; i < out.length; j = i++) { const a = out[j], b = out[i], dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1))); m = Math.min(m, Math.hypot(x - a.x - dx * t, y - a.y - dy * t)); } return m; };
  const g = (d, w) => Math.exp(-(d * d) / (w * w));                                         // 부드러운 띠/점
  const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const SCALES = [[-0.1, 0.1], [-0.1, 0.01], [-0.1, -0.08], [-0.03, 0.14], [-0.03, 0.055], [-0.03, -0.03], [-0.03, -0.11], [0.04, 0.1], [0.04, 0.015], [0.04, -0.07], [0.1, 0.055], [0.1, -0.025]];
  const pos = [], uv = [], crust = [];
  for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
    const x = minX + W * i / NX, y = minY + H * j / NY, inn = inside(x, y), d = inn ? edgeDist(x, y) : 0;
    const tail = ss(0.13, 0.24, x), fin = ss(0.16, 0.2, y);                                      // 꼬리·등지느러미는 얇게
    const T = 0.072 * (1 - tail * 0.62) * (1 - fin * 0.55), t = Math.min(1, d / 0.085), body = T * Math.pow(1 - (1 - t) * (1 - t), 0.62);   // 가장자리까지 둥글게 부푼 단면
    const dome = 0.018 * Math.max(0, 1 - Math.hypot((x + 0.04) / 0.22, y / 0.15) ** 2);            // 몸통 중앙 볼록
    let rel = 0;
    const er = Math.hypot(x + 0.245, y - 0.055);
    rel += 0.009 * g(er, 0.018) - 0.004 * g(er - 0.034, 0.006);                                 // 눈 (볼록 + 둘레 홈)
    rel += 0.007 * g(Math.hypot((x + 0.295) / 1.5, y + 0.025), 0.022);                           // 입술
    const gr = Math.hypot(x + 0.31, y - 0.01), ga = Math.atan2(y - 0.01, x + 0.31);
    if (Math.abs(ga) < 1.0) rel -= 0.006 * g(gr - 0.15, 0.007) * ss(1.0, 0.7, Math.abs(ga));    // 아가미 홈
    for (const [sx, sy] of SCALES) { const r = Math.hypot(x - sx, y - sy), ang = Math.atan2(y - sy, x - sx); if (Math.abs(ang) < 1.5) rel += 0.0035 * g(r - 0.036, 0.006) * ss(1.5, 1.1, Math.abs(ang)); }   // 비늘 양각 (꼬리 쪽으로 볼록한 호)
    if (x > 0.2) { const ph = Math.atan2(y, x - 0.17); rel += 0.0022 * Math.max(0, Math.cos(ph * 22)) * ss(0.2, 0.25, x); }     // 꼬리 지느러미 결
    if (y > 0.15) { rel += 0.0018 * Math.max(0, Math.cos((x - y * 0.5) * 95)) * ss(0.15, 0.19, y); }                          // 등지느러미 결
    const pf = Math.hypot((x - 0.0 - (y + 0.07) * 0.4) / 0.07, (y + 0.07) / 0.03);                                           // 배 옆 작은 지느러미
    rel += 0.006 * Math.max(0, 1 - pf * pf) + 0.0012 * Math.max(0, Math.cos((x * 3 + y) * 60)) * Math.max(0, 1 - pf * pf);
    if (plain) rel = 0;
    const h = inn ? 0.003 + body + dome * ss(0, 0.05, d) + rel * ss(0, 0.02, d) : 0;
    const n = Math.sin(x * 173.1 + y * 91.7) * Math.sin(x * 61.3 - y * 147.9);                  // 불규칙한 구움 얼룩
    pos.push(x, h, -y); uv.push((x - minX) / W, (y - minY) / H);
    crust.push(Math.min(1, Math.max(0, (1 - ss(0, 0.045, d)) * 0.7 + rel * 38 + tail * 0.2 + fin * 0.15 + n * 0.07)));
  }
  if (plain) for (let it = 0; it < 4; it++) {   // 반죽: 높이를 살짝 흐려 표면을 매끈하게
    const hs = pos.filter((_, k) => k % 3 === 1);
    for (let j = 1; j < NY; j++) for (let i = 1; i < NX; i++) { const k = j * (NX + 1) + i; if (!hs[k]) continue; let s = 0, n = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const v = hs[k + dj * (NX + 1) + di]; if (v) { s += v; n++; } } pos[k * 3 + 1] = s / n; }   // 윤곽 밖(0)은 빼고 평균: 가장자리가 꺼지지 않게
  }
  if (plain) { const hs = pos.filter((_, k) => k % 3 === 1);   // 윤곽 바로 밖 한 줄도 가장자리 높이로: 마스크가 매끈한 면을 잘라 톱니 모양이 안 생김
    for (let j = 1; j < NY; j++) for (let i = 1; i < NX; i++) { const k = j * (NX + 1) + i; if (hs[k]) continue; let s = 0, n = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const v = hs[k + dj * (NX + 1) + di]; if (v) { s += v; n++; } } if (n) pos[k * 3 + 1] = s / n; } }
  const idx = [];
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i, b = a + 1, c = a + NX + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const geo = new THREE.BufferGeometry(); geo.setIndex(idx);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('crust', new THREE.Float32BufferAttribute(crust, 1));
  geo.computeVertexNormals();
  // 실루엣 마스크(alphaMap): 격자 밖은 잘라내 매끈한 윤곽선
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = Math.round(512 * H / W); const cx = cv.getContext('2d');
  cx.fillStyle = '#000'; cx.fillRect(0, 0, cv.width, cv.height); cx.fillStyle = '#fff'; cx.beginPath();
  out.forEach((q, k) => { const px = (q.x - minX) / W * cv.width, py = (1 - (q.y - minY) / H) * cv.height; k ? cx.lineTo(px, py) : cx.moveTo(px, py); }); cx.fill();
  const mask = new THREE.CanvasTexture(cv); mask.flipY = true;
  geo.userData.mask = mask;
  geo.userData.depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap: mask, alphaTest: 0.5 });
  geo.userData.dist = new THREE.MeshDistanceMaterial({ alphaMap: mask, alphaTest: 0.5 });
  return geo;
}
// 반죽 재질: uBake(0 반죽 → 1 완성 → 1.1~1.6 타버림)에 따라 크림 → 밝은 황금 → 윤기 있는 황금빛 오렌지 → 진갈색 + 불규칙한 탄 자국
// 레퍼런스 그림(assets/fish/front_*.png) 4장을 2x2로 모은 표면 그림: 몸통 영역을 붕어빵 UV(위에서 본 실루엣 범위)에 맞춰 늘리고, 바깥은 번지게 채움
const fishSkin = (() => {
  const CW = 512, CH = 330, cv = document.createElement('canvas'); cv.width = CW * 2; cv.height = CH * 2;
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  ['front_01_raw', 'front_02_light_golden', 'front_03_perfect_golden', 'front_04_burnt'].forEach((f, k) => {
    const im = new Image(); im.onload = () => {
      const tc = document.createElement('canvas'); tc.width = im.width; tc.height = im.height; const tx = tc.getContext('2d'); tx.drawImage(im, 0, 0);
      const d = tx.getImageData(0, 0, im.width, im.height).data; let x0 = im.width, y0 = im.height, x1 = 0, y1 = 0, r = 0, g = 0, b = 0, n = 0;
      for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) { const i = (y * im.width + x) * 4; if (d[i + 3] > 200) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; } }
      const x = cv.getContext('2d'), ox = (k % 2) * CW, oy = (k >> 1) * CH, w = x1 - x0, h = y1 - y0;
      x.save(); x.beginPath(); x.rect(ox, oy, CW, CH); x.clip();
      x.fillStyle = `rgb(${r / n | 0},${g / n | 0},${b / n | 0})`; x.fillRect(ox, oy, CW, CH);
      x.filter = 'blur(14px)'; x.drawImage(im, x0, y0, w, h, ox - CW * 0.08, oy - CH * 0.08, CW * 1.16, CH * 1.16);
      x.filter = 'none'; x.drawImage(im, x0, y0, w, h, ox, oy, CW, CH); x.restore(); t.needsUpdate = true;
    }; im.src = `assets/fish/${f}.png`;
  });
  return t;
})(), FISH_SKIN_MIX = 0.6;
const fishTop = (() => {   // 위에서 본 잘 구운 붕어빵 사진(꼬리 위·머리 아래): 주황 부분만 잘라 겉면에 씌운다
  const cv = document.createElement('canvas'); cv.width = cv.height = 512; const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  const im = new Image(); im.onload = () => {
    const tc = document.createElement('canvas'); tc.width = im.width; tc.height = im.height; const tx = tc.getContext('2d'); tx.drawImage(im, 0, 0);
    const d = tx.getImageData(0, 0, im.width, im.height).data; let x0 = im.width, y0 = im.height, x1 = 0, y1 = 0;
    for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) { const i = (y * im.width + x) * 4; if (d[i] - d[i + 2] > 80) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
    const c = cv.getContext('2d'); c.drawImage(im, x0, y0, x1 - x0, y1 - y0, 0, 0, 512, 512);
    const px = c.getImageData(0, 0, 512, 512), a = px.data, B = 0xf3, G = 0xb4, Rr = 0x62;   // 부드러운 황금빛 살구색
    for (let i = 0; i < a.length; i += 4) if (a[i] - a[i + 2] < 80) { a[i] = B; a[i + 1] = G; a[i + 2] = Rr; }   // 사진 배경(흰색)은 주황으로 채워 가장자리 깨짐 방지
    c.putImageData(px, 0, 0);
    const bl = document.createElement('canvas'); bl.width = bl.height = 512; const bx = bl.getContext('2d'); bx.filter = 'blur(48px)'; bx.drawImage(cv, 0, 0);
    const lo = bx.getImageData(0, 0, 512, 512).data;   // 사진 속 큰 명암(아래쪽 그늘)은 없애고 비늘 같은 잔무늬만 남긴다
    const sq = (v, l, t) => { let r = v / Math.max(l, 1); if (r > 1) r = 1 + (r - 1) * 0.35; return Math.min(255, r * t); };   // 무늬 결의 흰 하이라이트 선은 약하게
    for (let i = 0; i < a.length; i += 4) { a[i] = sq(a[i], lo[i], B); a[i + 1] = sq(a[i + 1], lo[i + 1], G); a[i + 2] = sq(a[i + 2], lo[i + 2], Rr); }
    c.putImageData(px, 0, 0); t.needsUpdate = true;
  }; im.src = 'assets/fish/top_golden.webp';
  return t;
})();   // 그림을 입히는 정도 (0: 모델 색만, 1: 그림만)
function fishMat(geo) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0, sheen: 0.2, sheenColor: new THREE.Color(0xfff0c8), alphaMap: geo.userData.mask, alphaTest: 0.5, side: THREE.DoubleSide });
  const u = { uBake: { value: 0 }, cBat: { value: FISH_COL.batter }, cGold: { value: FISH_COL.gold }, cCar: { value: FISH_COL.caramel }, cEdge: { value: FISH_COL.edge }, cBurn: { value: FISH_COL.burnt }, cLight: { value: FISH_COL.light }, cChar: { value: FISH_COL.char }, uSkin: { value: fishSkin }, uSkinMix: { value: FISH_SKIN_MIX }, uTop: { value: fishTop }, uDark: { value: 0 } };
  m.userData.u = u;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = 'attribute float crust;\nvarying float vCrust;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCrust = crust;');
    sh.fragmentShader = `varying float vCrust;
uniform float uBake;
uniform vec3 cBat, cGold, cCar, cEdge, cBurn, cLight, cChar;
uniform sampler2D uSkin;
uniform float uSkinMix;
uniform sampler2D uTop;
uniform float uDark;
float gGold, gPatch;
float fhash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(fhash(i), fhash(i + vec2(1, 0)), f.x), mix(fhash(i + vec2(0, 1)), fhash(i + vec2(1, 1)), f.x), f.y); }
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float c = vCrust;
      vec3 baked = mix(cGold, cCar, smoothstep(0.3, 0.62, c));
      baked = mix(baked, cEdge, 0.7 * smoothstep(0.7, 1.0, c));
      float b = clamp(uBake * (0.8 + 0.45 * c), 0.0, 1.0);          // 가장자리·양각이 먼저 익는다
      vec3 col = mix(cBat, cLight, smoothstep(0.05, 0.55, b));
      col = mix(col, baked, smoothstep(0.45, 1.0, b));
      float burn = clamp((uBake - 1.1) / 0.5, 0.0, 1.0);
      col = mix(col, cBurn, burn * (0.6 + 0.4 * c));
      vec2 q = vAlphaMapUv * vec2(6.0, 4.0);
      float n = 0.55 * fnoise(q) + 0.3 * fnoise(q * 2.3 + 7.1) + 0.15 * fnoise(q * 5.1 - 3.7);
      gPatch = smoothstep(0.66 - 0.4 * burn, 0.8 - 0.4 * burn, n + 0.2 * c) * smoothstep(0.0, 0.2, burn);   // 탄 자국: 양각·가장자리부터 얼룩지게 번진다
      vec2 su = clamp(vAlphaMapUv, 0.004, 0.996) * 0.5;   // 굽기 단계별 그림 (크림 → 밝은 황금 → 황금빛 오렌지 → 탐)
      vec3 sk = mix(texture2D(uSkin, su + vec2(0.0, 0.5)).rgb, texture2D(uSkin, su + vec2(0.5, 0.5)).rgb, smoothstep(0.15, 0.55, uBake));
      sk = mix(sk, texture2D(uSkin, su).rgb, smoothstep(0.55, 0.95, uBake));
      sk = mix(sk, texture2D(uSkin, su + vec2(0.5, 0.0)).rgb, smoothstep(1.1, 1.5, uBake));
      col = mix(col, mix(2.0 * col * sk, 1.0 - 2.0 * (1.0 - col) * (1.0 - sk), step(0.5, col)), uSkinMix * (1.0 - smoothstep(0.3, 0.9, uBake)));   // 덜 익었을 땐 단계별 그림 오버레이
      vec3 top = texture2D(uTop, vec2(1.0 - vAlphaMapUv.y, vAlphaMapUv.x)).rgb;   // 위에서 본 사진 (꼬리=위, 등지느러미=왼쪽)
      col = mix(col, mix(top, vec3(0.11, 0.025, 0.012) * dot(top, vec3(0.3, 0.59, 0.11)) * 2.0, smoothstep(1.0, 1.55, uBake)), smoothstep(0.3, 0.9, uBake));   // 익을수록 사진 색으로, 바가 빨간 칸에 다가갈수록 팥색 같은 진한 적갈색으로
      col *= 1.0 - 0.5 * uDark;   // 틀 바닥에 닿은 아래쪽 반은 어둡게
      col *= 1.0 + 0.18 * (1.0 - smoothstep(0.0, 0.45, distance(vAlphaMapUv, vec2(0.45, 0.5))));   // 가운데가 조명 받은 듯 밝게
      col = mix(col, vec3(0.644, 0.262, 0.065), 0.45 * smoothstep(0.35, 0.75, vCrust) * smoothstep(0.3, 0.9, uBake) * (1.0 - burn));   // 그늘은 바깥 가장자리에만, 어둡지 않은 따뜻한 황갈색
      col = mix(col, cChar, gPatch * 0.5);
      gGold = smoothstep(0.55, 1.0, b) * (1.0 - burn);
      diffuseColor.rgb = col;`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor += 0.15 * gPatch;   // 탄 곳은 더 푸석`).replace('#include <opaque_fragment>', `outgoingLight = max(mix(outgoingLight * 1.1, diffuseColor.rgb * 1.05, 0.7), diffuseColor.rgb * 0.8);   // 조명 그늘은 약하게: 머리·입까지 밝게   // 주변 조명을 그대로 받되, 그늘이 새까맣게 되지는 않게
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'fishCrust15';
  return m;
}
const setBake = (half, v) => { const u = half.material.userData.u; if (u) u.uBake.value = v; else half.material.color.copy(cookColor(v)); };   // 호떡(일반 재질)은 색으로
function makeFish() {
  const g = new THREE.Group();
  if (!fishGeo) fishGeo = buildFishHalf(true);   // 무늬는 사진으로 (양각과 겹치지 않게)
  const mk = () => { const h = new THREE.Mesh(fishGeo, fishMat(fishGeo)); h.castShadow = true; h.receiveShadow = false;   // 자기 그림자 줄무늬(검은 얼룩) 방지
    h.customDepthMaterial = fishGeo.userData.depth; h.customDistanceMaterial = fishGeo.userData.dist; h.userData.noOutline = true; return h; };
  const top = mk(), bot = mk();
  bot.scale.y = -1;   // 위아래 거울상 (등지느러미 방향이 위/아래 쪽에서 같도록 회전 대신 뒤집기)
  top.position.y = -0.002; bot.position.y = 0.002;   // 두 쪽 가장자리가 딱 맞닿게 (많이 겹치면 아래쪽이 위로 비쳐 깨져 보임)
  g.add(top, bot);
  g.userData = { top, bot, tail: bot, tail2: top };
  return g;
}
// 붕어빵 틀 뚜껑 윗면: 진짜 기구처럼 붕어빵 모양으로 볼록 (눈·비늘이 주철에 도드라짐)
{ const dg = buildFishHalf(), P = dg.attributes.position, I = dg.index.array, keep = [];   // 붕어빵 실루엣 밖 격자(네모)는 버림
  for (let k = 0; k < I.length; k += 3) if (P.getY(I[k]) > 0 && P.getY(I[k + 1]) > 0 && P.getY(I[k + 2]) > 0) keep.push(I[k], I[k + 1], I[k + 2]);
  dg.setIndex(keep);
  const shell = new THREE.MeshStandardMaterial({ color: 0x5c5866, roughness: 0.42, metalness: 0.15, side: THREE.DoubleSide }); shell.userData.keep = true;   // 테두리와 같은 재질, 윤기로 볼록한 양감이 보이게   // 양면: 위는 봉긋, 뚜껑을 열면 안쪽이 붕어빵 모양으로 파여 보임
  for (const lm of [...lids]) { lm.material = shell; const d = new THREE.Mesh(dg, shell); d.scale.set(1.02, 1.5, 1.02); d.position.set(0, 0.0, 0.235); d.castShadow = true; d.userData.slot = lm.userData.slot; lm.add(d); lids.push(d); }
  for (const sl of slots) { const pit = new THREE.Mesh(dg, floorIron); pit.scale.set(1.0, -0.45, 1.0); pit.position.y = 0.171; sl.lid.parent.add(pit); } }   // 틀 바닥도 뚜껑 안쪽처럼 붕어빵 모양으로 오목하게 파임

// 호떡: 위/아래 반쪽을 따로 익힌다 (top=처음 불판에 닿는 면, d[0] / bot=뒤집은 뒤 닿는 면, d[1])
const hotGeo = new THREE.SphereGeometry(0.19, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
const hotDough = new THREE.CylinderGeometry(0.17, 0.17, 0.032, 24); hotDough.translate(0, 0.016, 0);
// 호떡 재질: 철판에 닿은 가운데부터 노릇하게, 가장자리는 하얀 반죽, 얼룩덜룩한 갈색 반점 + 기름 윤기
const hotSkin = (() => {   // 에셋 시트의 반죽 그림(펼친 반죽 · 초기 · 완성 · 탐) 윗면을 잘라 4칸 아틀라스로
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256; const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  const im = new Image(); im.onload = () => { const x = cv.getContext('2d');
    [[207, 430, 176, 323], [877, 1082, 170, 323], [1098, 1304, 163, 323], [1319, 1519, 163, 323]].forEach(([x0, x1, y0, y1], k) => { const w = x1 - x0, h = y1 - y0; x.drawImage(im, x0 + w * 0.12, y0 + h * 0.08, w * 0.76, h * 0.6, k * 256, 0, 256, 256); });
    t.needsUpdate = true; }; im.src = 'assets/hotteok/dough_sheet.webp';
  return t;
})();
function hotMat() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 }), u = { uBake: { value: 0 }, uSkin: { value: hotSkin }, uUnder: { value: 0 } };
  m.userData.u = u;
  m.onBeforeCompile = sh => {
    sh.uniforms.uBake = u.uBake; sh.uniforms.uSkin = u.uSkin; sh.uniforms.uUnder = u.uUnder;
    sh.vertexShader = 'varying vec3 vHP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvHP = position;');
    sh.fragmentShader = `varying vec3 vHP;
uniform float uBake;
uniform float uUnder;
uniform sampler2D uSkin;
vec3 hotTile(float k, vec2 q) { return texture2D(uSkin, vec2((k + q.x) * 0.25, q.y)).rgb; }
float hh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hh(i), hh(i + vec2(1, 0)), f.x), mix(hh(i + vec2(0, 1)), hh(i + vec2(1, 1)), f.x), f.y); }
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float c = smoothstep(0.25, 0.95, vHP.y / 0.19);                 // 0 가장자리 → 1 철판에 닿는 가운데
      float n = vn(vHP.xz * 22.0) * 0.6 + vn(vHP.xz * 60.0) * 0.4;
      float b = uBake * (0.72 + 0.5 * c) + (n - 0.5) * 0.45 * c;
      vec3 col = mix(vec3(0.96, 0.88, 0.66), vec3(0.97, 0.72, 0.3), smoothstep(0.12, 0.6, b));
      col = mix(col, vec3(0.84, 0.52, 0.15), smoothstep(0.6, 1.05, b));   // 누렇고 노릇하게
      col = mix(col, vec3(0.45, 0.24, 0.08), 0.9 * smoothstep(0.5, 0.85, n) * smoothstep(0.6, 1.0, b));   // 진한 반점 (크고 또렷하게)
      col = mix(col, vec3(0.58, 0.32, 0.1), 0.55 * smoothstep(0.8, 1.05, uBake) * smoothstep(0.1, 0.35, c) * (1.0 - smoothstep(0.5, 0.8, c)));   // 가장자리 안쪽 진하게 눌은 테
      float burn = clamp((uBake - 1.1) / 0.5, 0.0, 1.0);
      col = mix(col, vec3(0.07, 0.05, 0.04), burn * (0.8 + 0.2 * c));   // 숯덩이: 가장자리까지 까맣게
      vec2 q = clamp(vHP.xz / 0.2 * 0.5 + 0.5, 0.03, 0.97);   // 에셋 반죽 그림을 위에서 씌움: 반죽 → 초기 → 완성 → 탐
      vec3 sk = mix(hotTile(0.0, q), hotTile(1.0, q), smoothstep(0.1, 0.55, uBake));
      sk = mix(sk, hotTile(2.0, q), smoothstep(0.55, 1.0, uBake));
      sk = mix(sk, hotTile(3.0, q), smoothstep(1.1, 1.45, uBake));
      sk = mix(sk, vec3(0.88, 0.6, 0.3), 0.65 * (1.0 - smoothstep(0.1, 0.5, uBake)));   // 굽기 전 반죽은 따뜻한 누런 크림색
      col = mix(col, sk, 0.85 * (1.0 - smoothstep(1.4, 1.6, uBake)));
      col = mix(col, vec3(0.045, 0.022, 0.01), 0.9 * smoothstep(1.15, 1.6, uBake));   // 탈수록 점점 까맣게
      float rim = 1.0 - smoothstep(0.35, 0.75, vHP.y / 0.19);   // 아랫면이 타면 위에서 보이는 가장자리에 갈색 → 까만 띠
      col = mix(col, mix(vec3(0.32, 0.15, 0.05), vec3(0.03, 0.015, 0.008), smoothstep(1.2, 1.55, uUnder)), rim * smoothstep(0.9, 1.3, uUnder));
      diffuseColor.rgb = col;`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(0.95, 0.42, 0.7 * c * smoothstep(0.5, 1.0, uBake));   // 반죽은 무광, 구워지면 기름 윤기   // 구워지면 기름 윤기`);
  };
  m.customProgramCacheKey = () => 'hotCrust6';
  return m;
}
doughHit.parent.children[1].material = hotMat();   // 반죽 통 반죽도 작업판 반죽과 같은 재질·조명 (볼록하게 솟은 반죽)
function makeHotteok() {   // 반죽처럼 살짝 찌그러진 둥근 모양 (호떡마다 다르게)
  const g = new THREE.Group(), m = hotMat;
  const geo = hotGeo.clone(), p = geo.attributes.position, A = [0.03, 0.012, 0.012, 0.006].map(v => v * (0.6 + Math.random() * 0.8));
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), th = Math.atan2(z, x), r = 1 + A[0] * Math.cos(2 * th) + A[1] * Math.cos(3 * th) + A[2] * Math.cos(5 * th) + A[3] * Math.cos(7 * th); p.setX(i, x * r); p.setZ(i, z * r); }   // cos만 써서 z 대칭 → 뒤집은 아래쪽과 테두리가 딱 맞음
  geo.computeVertexNormals(); fixNormals(geo);   // 꼭대기 꼭짓점 법선이 0이 되어 검은 깜빡임을 내지 않게
  const inner = new THREE.Group(); inner.rotation.y = Math.random() * Math.PI * 2; g.add(inner);
  const a = new THREE.Mesh(geo, m()), b = new THREE.Mesh(geo, m());
  a.scale.y = b.scale.y = 0.22; a.rotation.x = Math.PI; a.castShadow = b.castShadow = true; inner.add(a, b);
  g.userData = { top: a, bot: b, tail: b, tail2: a };
  return g;
}

const beanBall = new THREE.SphereGeometry(0.09, 24, 16), beanBlob = fixNormals(lumpy(new THREE.SphereGeometry(0.09, 32, 16), 0.14, 5));
function setSlotState(s, st) {
  s.state = st;
  if (st === 'empty') { s.d = [0, 0]; s.flavor = null; s.side = 0; }
  if (s.pour) { fishTurn.remove(s.pour); s.pour = null; s.fill = 0; }
  if (s.group) { fishTurn.remove(s.group); s.group = null; }
  if (st === 'batter' || st === 'bean' || st === 'ready') {
    const g = new THREE.Group();
    const b = new THREE.Mesh(s.kind === 'hotteok' ? hotDough : batterShape, s.kind === 'hotteok' ? hotBatterMat : batterMaterial);
    const bw = s.kind === 'hotteok' ? 0.92 : 1; b.scale.set(bw, st === 'ready' ? 1.15 : 1, bw); g.add(b);   // 붕어빵 반죽은 틀을 빈틈없이 채운다
    if (st === 'ready') { b.material = b.material.clone(); s.d = [0, 0]; }   // 덮은 반죽: 뚜껑 닫고 구우면 색이 변한다
    if (st === 'bean') {
      const bm = batterStd(); bm.color.setHex(s.kind === 'hotteok' ? 0x8a4b1c : SAUCE_COLOR[s.flavor || 'red']); bm.emissive.setHex(0x000000);   // 소스도 반죽과 같은 윤기 재질
      const flat = s.kind !== 'hotteok', bean = new THREE.Mesh(flat ? beanBlob : beanBall, bm);
      if (flat) bean.scale.set(1.9, 0.26, 1.3); else bean.scale.set(1.4, 0.5, 0.9); bean.position.set(-0.02, flat ? 0.038 : 0.04, 0); g.add(bean);   // 붕어빵 소스는 모든 맛이 반죽 위에 납작하게 퍼진 모양
    }
    g.position.set(s.x, st === 'ready' ? 0.165 : 0.155, s.z); g.rotation.y = s.rot; fishTurn.add(g); s.group = g;
  } else if (st === 'cooking') {
    const f = s.kind === 'hotteok' ? makeHotteok() : makeFish(); f.position.set(s.x, s.kind === 'hotteok' ? 0.2 : 0.18, s.z); f.rotation.y = s.rot; fishTurn.add(f); if (f.userData.bot?.material.userData.u) f.userData.bot.material.userData.u.uDark.value = 1;
    s.group = f;   // 뚜껑을 열어 드러난 붕어빵 (익은 정도 s.d는 유지)
  }
}

// ---------- 플레이어 / 손님 ----------
// 2등신 겨울 캐릭터 (characters.js: 옵션 조합식)
const CH = await loadChars({ THREE, toonGrad });   // 주인공 양 + NPC 6명 (chars3d.js의 DESIGN 파라미터로 차별화)
const player = CH.heroM();
player.add(bagHand);   // 붕어빵을 담은 쇼핑백을 오른손에 든다
player.position.set(0, 0, 24.2); player.rotation.y = Math.PI;   // 시작: 다리 위에서 북쪽(광장·민수 쪽)을 바라봄
const customer = CH.npc('kid');   // 꼬마 민수: 처음엔 눈물, 퀘스트를 마치면 해맑게 웃음
const CUST_POS = new THREE.Vector3(-1.1, 0, 19.6), CUST_ROT = 0;   // 튜토리얼 민수: 울타리 안쪽, 우체통 바로 오른쪽에 서서 다리 쪽(+z, 화면)을 바라봄 (걸어다니지 않음)
let kidGreeted = false;   // 민수가 이번에 다가왔을 때 이미 말을 걸었는지 (멀어지면 다시 false)
customer.userData.id = 'kid'; customer.position.copy(CUST_POS); customer.rotation.y = CUST_ROT;

// 마을 주민 5명 (손님 자리의 꼬마 포함 총 6명 + 플레이어): 집 앞/광장에 배치, 각자 다른 대기 모션
const NPC_LIST = [customer];
// 주민 6명: kid=모모(양, 위 customer) · postman=루루(흰 유령) · grandma=북극곰 · cafe=토끼 · prankster=다람쥐 · popo=눈사람
const NPC_SPOTS = { grandma: [-2.6, -6.4], postman: [6.4, 3.0], cafe: [-3.8, 6.6], prankster: [3.6, -6.4], popo: [3.4, 7.2] };   // 모두 광장 둘레 (중앙은 붕어빵 노점)
for (const [id, [x, z]] of Object.entries(NPC_SPOTS)) {
  const n = CH.npc(id); n.position.set(x, 0, z);
  n.rotation.y = Math.atan2(PLAZA.x - x, PLAZA.z - z); n.userData.id = id; NPC_LIST.push(n);
}
// 발밑 둥근 그림자: 가운데가 진하고 가장자리로 흐려지는 원 (캐릭터를 따라 움직임)
const REAL_SHADOW = new Set([player, ...NPC_LIST]);   // 달빛 실시간 그림자를 쓰는 캐릭터 (주인공 + 모든 NPC)
{
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.35, '#d8d8d8'); gr.addColorStop(0.7, '#404040'); gr.addColorStop(1, '#000000');   // 주민: 발밑에 작고 진한 접지 그림자
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  const geo = new THREE.CircleGeometry(0.5, 32); geo.rotateX(-Math.PI / 2);
  const sm = new THREE.MeshBasicMaterial({ color: 0x1a1830, alphaMap: new THREE.CanvasTexture(c), transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  // 주인공(점토 질감): 발 가까이는 진하고 바깥으로 넓게 흐려지는 그림자
  const c2 = document.createElement('canvas'); c2.width = c2.height = 64; const x2 = c2.getContext('2d');
  const g2 = x2.createRadialGradient(32, 32, 0, 32, 32, 32); g2.addColorStop(0, '#ffffff'); g2.addColorStop(0.4, '#f0f0f0'); g2.addColorStop(0.72, '#707070'); g2.addColorStop(1, '#000000');
  x2.fillStyle = g2; x2.fillRect(0, 0, 64, 64);
  const pgeo = new THREE.CircleGeometry(0.34, 32); pgeo.rotateX(-Math.PI / 2);   // 실시간 그림자를 쓰는 캐릭터: 발 닿는 곳의 작은 접촉 그림자만
  const psm = sm.clone(); psm.alphaMap = new THREE.CanvasTexture(c2); psm.color.set(0x1e1630); psm.opacity = 0.5;
  for (const ch of [player, ...NPC_LIST]) {
    const real = REAL_SHADOW.has(ch);   // 달빛 실시간 그림자 (머리·털·귀·팔다리 모양 그대로)
    const noCast = () => ch.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = real && !o.userData.isOutline && !o.userData.contact; }); noCast();   // 머리·털 그림자가 몸통에도 드리움
    const wear = ch.userData.wear; if (wear) ch.userData.wear = id => { wear(id); noCast(); };   // 옷을 입어도 다시 생기지 않게
    const s = real ? new THREE.Mesh(pgeo, psm) : new THREE.Mesh(geo, sm); s.position.y = 0.04; s.userData.noOutline = s.userData.contact = true; s.castShadow = false; s.renderOrder = ch === player ? 3 : 1; if (ch.userData.id === 'popo') s.scale.setScalar(1.3); ch.add(s); }   // 주인공 그림자는 빛 웅덩이(2) 위에
}
scene.add(player, ...NPC_LIST);
// 어슬렁 걷기: 주민은 트리 광장 안에서만 자유롭게 돌아다님 (민수는 우체통 앞 고정). 플레이어가 가까이 오거나 대화 중이면 멈춤
const WALKERS = [...NPC_LIST.filter(o => o !== customer).map(o => ({ o, r: 4, sp: 1.1, roam: true }))]
  .map(w => ({ ...w, home: w.o.position.clone(), to: null, wait: Math.random() * 2, moving: false }));
const walkFree = (x, z) => COLLIDERS.every(c => Math.hypot(x - c.x, z - c.z) > c.r + 0.6) && Math.hypot(x - STALL.x, z - STALL.z) > 4.2 && Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA_R - 1
  && !(Math.abs(x - STALL.x) < 5.4 && z < STALL.z + 1.2 && z > STALL.z - 4.2);   // 광장 밖, 노점 옆·뒤(통·장작 사이 막다른 틈)는 못 들어감
const lineFree = (x0, z0, x1, z1) => { const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.4); for (let i = 1; i <= n; i++) if (!walkFree(x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n)) return false; return true; };
function pickTarget(w) {   // 가는 직선 경로가 막히지 않은 목적지만 고름
  const p = w.o.position, ok = (x, z) => walkFree(x, z) && lineFree(p.x, p.z, x, z), k = Math.random();
  if (w.roam && k < 0.75) for (let i = 0; i < 12; i++) { const a = Math.random() * Math.PI * 2, r = 3.2 + Math.random() * 5, x = PLAZA.x + Math.cos(a) * r, z = PLAZA.z + Math.sin(a) * r; if (ok(x, z)) return new THREE.Vector3(x, 0, z); }   // 광장 안 아무 곳
  if (w.roam && k < 0.8 && ok(w.home.x, w.home.z)) return w.home.clone();                                                       // 제자리로 돌아오기
  for (let i = 0; i < 12; i++) { const a = Math.random() * Math.PI * 2, r = w.r * Math.sqrt(Math.random()), x = w.home.x + Math.cos(a) * r, z = w.home.z + Math.sin(a) * r; if (ok(x, z)) return new THREE.Vector3(x, 0, z); }
  return null;
}
const NPC_GAP = 0.9;
const npcAt = (w, x, z) => WALKERS.find(o => o !== w && Math.hypot(o.o.position.x - x, o.o.position.z - z) < NPC_GAP) || (Math.hypot(customer.position.x - x, customer.position.z - z) < NPC_GAP ? { o: customer, i: -1 } : null);
WALKERS.forEach((w, i) => { w.i = i; w.side = 0; w.sideT = 0; w.blockT = 0; w.watch = false; });
function updateWalkers(dt) {
  for (const w of WALKERS) {
    const p = w.o.position; w.moving = false;
    if (mode === 'first') continue;
    const pd = player.position.distanceTo(p); w.watch = w.watch ? pd < 3.6 : pd < 3;   // 멈춤 3 / 다시 걷기 3.6 (경계에서 반복 전환 방지)
    if ((ui && ui !== 'cine') || w.watch) {                                                       // 멈춰서 플레이어 쪽 보기 (대화 중엔 그대로)
      if (!ui) { const a = Math.atan2(player.position.x - p.x, player.position.z - p.z), d = Math.atan2(Math.sin(a - w.o.rotation.y), Math.cos(a - w.o.rotation.y)); w.o.rotation.y += d * Math.min(1, dt * 6); }
      continue;
    }
    if (w.wait > 0) { w.wait -= dt; continue; }
    if (!w.to) { w.to = pickTarget(w); w.stuck = 0; w.side = 0; if (!w.to) { w.wait = 1; continue; } }
    if ((w.pt = (w.pt || 0) + dt) > 3) { if (w.lp && w.lp.distanceTo(p) < 0.3 && !w.esc) w.trapped = true; w.lp = p.clone(); w.pt = 0; }   // 3초 동안 거의 못 움직였으면 갇힌 것
    const dx = w.to.x - p.x, dz = w.to.z - p.z, d = Math.hypot(dx, dz);
    if (d < 0.15) { w.to = null; w.wait = 1 + Math.random() * 2.5; continue; }
    const st = Math.min(d, w.sp * dt), base = Math.atan2(dx, dz);
    if (!walkFree(p.x, p.z) || w.trapped) {   // 막다른 틈에 갇혔으면 가장 가까운 빈 자리로 곧장 걸어 나옴 (잠깐 소품을 통과)
      if (!w.esc) for (let r = w.trapped ? 2 : 0.5; r < 7 && !w.esc; r += 0.5) for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r; if (walkFree(x, z)) { w.esc = new THREE.Vector3(x, 0, z); break; } }
      if (w.esc) { const ex = w.esc.x - p.x, ez = w.esc.z - p.z, ed = Math.hypot(ex, ez), es = Math.min(ed, w.sp * dt), ea = Math.atan2(ex, ez); p.x += Math.sin(ea) * es; p.z += Math.cos(ea) * es; w.moving = true; w.o.rotation.y += Math.atan2(Math.sin(ea - w.o.rotation.y), Math.cos(ea - w.o.rotation.y)) * Math.min(1, dt * 8); if (ed < 0.05) { w.esc = w.trapped = null; w.to = null; } continue; }
    } else w.esc = null;
    // NPC끼리 마주치면 순번이 늦은 쪽이 잠깐 기다림
    const ahead = npcAt(w, p.x + Math.sin(base) * 0.5, p.z + Math.cos(base) * 0.5);
    if (ahead && ahead.i < w.i) { w.wait = 0.6 + Math.random() * 0.5; continue; }
    const stepOk = a => { const nx = p.x + Math.sin(a) * st, nz = p.z + Math.cos(a) * st, o = npcAt(w, nx, nz); return walkFree(nx, nz) && (!o || Math.hypot(o.o.position.x - nx, o.o.position.z - nz) > Math.hypot(o.o.position.x - p.x, o.o.position.z - p.z)); };
    let dir = null;
    w.sideT = Math.max(0, w.sideT - dt);
    if (w.sideT <= 0 && stepOk(base)) { dir = base; w.side = 0; }                  // 앞이 뚫려 있고 돌아가는 중이 아니면 곧장
    else {                                                                          // 돌아가기: 한 번 고른 쪽(왼/오른)을 최소 0.8초 유지
      const sides = w.side ? [w.side] : [1, -1];
      for (const sd of sides) { for (const off of [0.5, 1.0, 1.5, 2.2]) if (stepOk(base + sd * off)) { dir = base + sd * off; break; } if (dir !== null) { if (!w.side) w.sideT = 0.8; w.side = sd; break; } }
      if (dir === null && w.side && w.sideT <= 0) w.side = 0;                       // 유지 시간이 끝났는데 그쪽도 막혔으면 다음엔 반대쪽도 봄
    }
    if (dir === null) { if ((w.blockT += dt) > 0.3) { w.blockT = 0; w.to = null; w.side = 0; w.wait = 0.6 + Math.random() * 0.8; } continue; }   // 비비지 말고 서 있다가 새 목적지
    w.blockT = 0;
    if ((w.stuck += dt) > 8) { w.to = null; w.wait = 0.5; continue; }               // 오래 못 가면 다른 목표로
    p.x += Math.sin(dir) * st; p.z += Math.cos(dir) * st; w.moving = true;
    const da = Math.atan2(Math.sin(dir - w.o.rotation.y), Math.cos(dir - w.o.rotation.y)); w.o.rotation.y += da * Math.min(1, dt * 8);
  }
}
const walking = o => o === customer ? kidMoving : WALKERS.find(w => w.o === o)?.moving || false;

addOutlines(scene);

// 마을 전체를 주인공과 같은 점토 재질·빛 규칙으로: 무광 Standard + 카메라 기준 주광 + 가로등 빛 + 푸른 보랏빛 그늘, 부드러운 외곽선
// (난간은 나무색 + 둥근 법선, 우체통·장작·눈은 둥근 법선. 바닥·길·발광·투명·전용 셰이더 재질은 그대로)
{
  const lamps = [], wp = new THREE.Vector3(), bb = new THREE.Box3(), bs = new THREE.Sphere();
  scene.traverse(o => { if (o.isMesh && o.material?.name === 'light') lamps.push(bb.setFromObject(o).getCenter(new THREE.Vector3())); });   // banner_lamp 등불 위치
  CH.setLamps(lamps);
  const WOOD = new THREE.Color(0xc8956a), soft = new Map(), roundGeo = g => { if (!soft.has(g)) { const c = g.clone(); for (const k of ['normal', 'uv']) if (c.attributes[k]) c.deleteAttribute(k); const m = mergeVertices(c, 1e-3); m.computeVertexNormals(); soft.set(g, m); } return soft.get(g); };
  const ok = m => m && !m.userData.keep && (m.isMeshToonMaterial || m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial) && !m.transparent && !m.alphaMap && !m.vertexColors
    && !Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile') && !(m.emissive && m.emissiveIntensity > 0 && m.emissive.getHex() !== 0) && m.name !== 'light';
  const kind = o => {
    const n = o.name || '', m = o.material, mm = Array.isArray(m) ? m[0] : m;
    if (/^cabin-fence/.test(n)) return 'fence';
    if (o.parent?.userData.bridgeProp) return 'prop';
    if (/^snow-/.test(n) || (o.geometry?.type === 'SphereGeometry' && mm?.isMeshToonMaterial && !mm.map)) return 'snow';
    if (['brass', 'iron', 'red', 'snow', 'stone'].includes(mm?.name)) return 'lamp';
    return 'other';
  };
  const edgeMat = CH.edgeMat();   // 살짝 두껍고 바깥으로 번지듯 부드러운 외곽선 (chars3d.js)
  const isChar = o => { for (let p = o; p; p = p.parent) if (p === player || NPC_LIST.includes(p)) return true; return false; };
  const list = []; scene.traverse(o => {
    if (!o.isMesh || o.userData.isOutline || o.isSkinnedMesh || o.userData.glowMat || o.userData.lightPool || isChar(o)) return;
    if (!(Array.isArray(o.material) ? o.material : [o.material]).every(ok)) return;
    if (!o.isInstancedMesh) { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); if (bs.copy(o.geometry.boundingSphere).applyMatrix4(o.matrixWorld).radius > 15) return; }   // 바닥·큰 눈 언덕 제외
    list.push([o, kind(o)]);
  });
  for (const [o, k] of list) {
    let had = k !== 'other' && k !== 'snow';
    for (const c of o.children) if (c.userData.isOutline) { if (c.visible) had = true; c.visible = false; }
    if (k === 'fence') { o.geometry = roundGeo(o.geometry); o.material = CH.clay(o.material, { key: 'fence', color: WOOD, map: null }); }
    else {
      if ((k === 'prop' || k === 'snow') && !o.isInstancedMesh && !Array.isArray(o.material) && !o.material.map) o.geometry = roundGeo(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(m => CH.clay(m)) : CH.clay(o.material);
    }
    if (!had) continue;   // 원래 외곽선이 있던 것(+다리 소품)만 부드러운 외곽선으로 교체
    const e = o.isInstancedMesh ? new THREE.InstancedMesh(o.geometry, edgeMat, o.count) : new THREE.Mesh(o.geometry, edgeMat);
    if (o.isInstancedMesh) e.instanceMatrix = o.instanceMatrix;
    e.userData.isOutline = e.userData.noOutline = true; e.castShadow = e.receiveShadow = false; o.add(e);
  }
  // 길이 0인 법선(겹친 꼭짓점)은 조명 계산에서 NaN → 검은 깜빡임의 원인이라 위쪽(0,1,0)으로 바꿔 둔다
  const fixed = new Set(); scene.traverse(o => { const g = o.geometry; if (!g || fixed.has(g)) return; fixed.add(g); fixNormals(g); });
}
function fixNormals(g) { const n = g.attributes.normal; if (!n) return g;
  for (let i = 0; i < n.count; i++) { const x = n.getX(i), y = n.getY(i), z = n.getZ(i); if (!(x * x + y * y + z * z > 1e-8)) { n.setXYZ(i, 0, 1, 0); n.needsUpdate = true; } } return g; }

// ---------- 눈 ----------
const SN = 750;                                   // 내리는 눈 양 (점 하나씩이라 늘려도 가벼움)
const snowGeo = new THREE.BufferGeometry();
const sp = new Float32Array(SN * 3), sv = new Float32Array(SN);
for (let i = 0; i < SN; i++) { sp[i * 3] = (Math.random() - .5) * 60; sp[i * 3 + 1] = Math.random() * 25; sp[i * 3 + 2] = (Math.random() - .5) * 60; sv[i] = 1 + Math.random() * 1.5; }
snowGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
// 동그랗고 가장자리가 흐릿한 눈송이 텍스처
const flakeTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.85)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({ map: flakeTex, color: 0xdfe8ff, size: 0.28, transparent: true, opacity: 0.95, depthWrite: false }));
snow.frustumCulled = false; scene.add(snow);

// ---------- 게임 상태 ----------
let mode = 'third';           // 'third' | 'first'
const saved = loadSave();     // 돈·구운 간식·쇼핑백·받은 주문·이야기 진행·구매품은 localStorage에 저장 (다시 실행해도 유지)
let saveReady = false;        // 저장본을 다 되살린 뒤부터 저장 (아래 restoreSave)
let money = saved.tray ? saved.money : 0;   // 시작 돈 (저장본이 없으면 0원)
let tray = Array.isArray(saved.tray) ? saved.tray.filter(q => typeof q === 'number') : [];   // 구운 간식 품질(0~1) 목록
const trayF = Array.isArray(saved.trayF) && saved.trayF.length === tray.length ? saved.trayF : tray.map(() => 'red');   // tray와 같은 순서의 맛 ('red' | 'pizza' | 'cream' | 'choco' | 'hotteok')
const trayB = Array.isArray(saved.trayB) && saved.trayB.length === tray.length ? saved.trayB : tray.map(q => q > 0.5 ? [1.0, 1.05] : [0.6, 0.65]);   // 진열대 빵의 굽기 상태 [윗면, 아랫면] (꺼낼 때 그대로)
let bagOn = false; const bagQ = [], bagF = [];   // 쇼핑백(상점 구매 후): 담은 붕어빵 품질·맛. 산 뒤에는 쇼핑백에 담은 것만 건넬 수 있다
let doneCount = saved.done || 0;
let menu = 'fish';            // 노점에서 새로 구울 메뉴 ('fish' | 'hotteok', 1인칭에서 Tab)
const hotteokIcon = 'assets/ui/hotteok.webp';
const MENU = { fish: { name: '붕어빵', icon: 'assets/ui/bungeoppang.png' }, hotteok: { name: '호떡', icon: hotteokIcon } };
const FLAVOR_NAME = { red: '팥', pizza: '피자맛', cream: '슈크림맛', choco: '초코맛', hotteok: '호떡' };
const fl = q => q.flavor || 'red', haveOf = f => bagF.concat(trayF).filter(x => x === f).length, have = q => haveOf(fl(q));
const mainN = q => q.n - (q.red || 0);   // 섞은 주문(q.red = 그중 팥붕어빵 개수)이면 새 맛은 나머지 개수만
const snackName = f => f === 'hotteok' ? '호떡' : (f && f !== 'red' ? FLAVOR_NAME[f] + ' ' : '') + '붕어빵';
const fishName = q => q.flavor === 'hotteok' ? '호떡' : (q.flavor && q.flavor !== 'red' ? FLAVOR_NAME[q.flavor] + ' ' : '팥') + '붕어빵';
const snackIcon = q => q.flavor === 'hotteok' ? hotteokIcon : 'assets/ui/bungeoppang.png';
function pickFlavor() {   // 레시피북을 살 돈이 모이면 아직 없는 맛을 주문해서 상점으로 유도, 산 맛·호떡도 가끔 주문
  const buy = SHOP_RECIPES.filter(r => !ownedRecipes.has(r.id) && money >= r.price).sort((a, b) => a.price - b.price)[0];
  if (buy) return buy.id;
  if (Math.random() < 0.25) return 'hotteok';
  const own = [...ownedRecipes];
  return own.length && Math.random() < 0.6 ? own[Math.random() * own.length | 0] : null;
}
const keys = {};
let yaw = 0, pitch = 0.45, camDist = 13, camDistTarget = 13;   // 휠로 camDistTarget을 바꾸면 camDist가 부드럽게 따라감 (6.5~29, 3인칭 시야각 35° 기준)
let dragging = false;
let hoverSlot = null;
const mouse = new THREE.Vector2();
const ray = new THREE.Raycaster();

// ---------- 퀘스트: NPC별 주문 카드 (데이터만 바꾸면 NPC 추가·수정 가능) ----------
const NPC_QUESTS = {
  kid:       { dName: '', dLine: '', name: '꼬마 민수', line: '“추운 날에는 역시 따뜻한 붕어빵이지!”', n: 3, reward: 1500 },
  grandma:   { dName: '', dLine: '', name: '복순 할머니', line: '“손주 줄 간식이 필요해서 왔다우.”', n: 2, reward: 1000 },
  postman:   { dName: '', dLine: '', name: '우체부 아저씨', line: '“배달하다 보니 출출하네요.”', n: 4, reward: 2000 },
  cafe:      { dName: '은하', dLine: '', name: '카페 사장님 은하', line: '“문 열기 전에 한 입 먹고 싶어요.”', n: 1, reward: 600 },
  prankster: { dName: '다람이', dLine: '', name: '장난꾸러기 다람이', line: '“히히, 제일 맛있는 걸로 주세요!”', n: 3, reward: 1400 },
  popo:      { dName: '', dLine: '', name: '눈사람 포포', line: '“녹기 전에 따끈한 붕어빵 먹어보고 싶어요.”', n: 2, reward: 800 },
};
const quests = [], questCool = {};   // 수락한 퀘스트 id 목록 / 완료 후 다시 주문하기까지 남은 초
// ---------- 이야기 퀘스트: 한 명씩 차례로 '!'가 뜬다 (민수 튜토리얼 → 복순 할머니 → 우체부 → 은하 → 다람이 → 포포) ----------
// 배경: 이 노점은 원래 '봉 할아버지'가 사십 년 동안 지켜 온 곳. 지난겨울 할아버지가 떠난 뒤 불이 꺼졌고, 플레이어가 다시 불을 켠다.
const STORY_ORDER = ['kid', 'grandma', 'postman', 'cafe', 'prankster', 'popo'];
const STORY = {
  kid: { n: 1, reward: 500,
    intro: ['(훌쩍…) 아, 혹시… 새로 온 붕어빵 가게 주인이에요?',
      '저는 민수예요. 저 노점은 원래 봉 할아버지 거였어요. 할아버지는… 지난겨울에 하늘나라로 가셨어요.',
      '그래도 괜찮아요! 할아버지가 굽는 걸 매일 옆에서 봤거든요. 제가 방법 알려줄게요. WASD로 걷고, 마우스를 끌면 주위를 둘러볼 수 있어요.',
      '광장 북쪽 빨간 노점 앞에서 E를 누르면 안으로 들어가요. 오른쪽 주전자를 끌어다 틀 위에 반죽을 붓고, 팥 통의 숟가락을 끌어다 반죽 위에 올려요.',
      '반죽을 한 번 더 부어 덮고, 뚜껑을 눌러 닫아요. 김이 폴폴 나면 뚜껑을 열고 우클릭으로 꺼내요. 잘못 만들었으면 X로 버려요. 너무 오래 두면 타니까 조심! 다 구웠으면 ESC로 나와요.',
      '구운 붕어빵을 들고 부탁한 사람 앞에서 E를 누르면 건넬 수 있어요. 받은 돈으로는 노점 옆 상점에서 새 레시피도 살 수 있고요.',
      '아, 그리고 바깥을 걸어 다닐 때 ESC를 누르면 처음부터 다시 시작할 수도 있어요. 다음 사람이 새로 할 때 쓰면 돼요!',
      '그럼 첫 번째 손님은… 저예요! 딱 한 개만 구워 주세요.'],
    wait: '노점 앞에서 E! 주전자 → 팥 → 주전자 → 뚜껑 닫기 → 뚜껑 열기 → 우클릭으로 꺼내기. 할 수 있어요!',
    thanks: ['…(한 입) 와아. 할아버지 붕어빵이랑 똑같은 냄새가 나요.',
      '할아버지가 그랬어요. 붕어빵 노점에 불이 켜져 있으면, 한겨울에도 마을이 춥지 않다고.',
      '저는 여기 우체통 앞에서 할아버지한테 편지 쓸게요. 노점에 다시 불이 켜졌다고요. 아, 광장에 복순 할머니가 계셔요. 할아버지 짝꿍이셨어요. 꼭 가 봐요!'],
    idle: '오늘도 할아버지한테 편지 썼어요. 노점 불이 오늘도 반짝반짝 켜져 있다고요!' },
  grandma: { n: 2, reward: 1000,
    locked: '날이 참 차구먼. 젊은이도 감기 조심하게.',
    intro: ['아이고… 노점에 다시 불이 켜졌네. 꼭 영감이 돌아온 것만 같구먼.',
      '그 양반이랑 사십 년을 저 노점에서 붕어빵을 구웠다우. 영감 가고 나서는 한 번도 못 먹었어. 차마 못 먹겠더라고.',
      '그런데 오늘은… 먹어 보고 싶네. 두 개만 구워 주겠나? 하나는 내 거, 하나는 영감 몫이야.'],
    wait: '천천히 하게. 영감도 처음엔 다 태워 먹었다우, 허허.',
    thanks: ['…따뜻하구먼. 손에 쥐니까 꼭 그 양반 손을 잡은 것 같아.',
      '하나는 영감 사진 앞에 놓아 줘야겠어. 오랜만에 둘이 나눠 먹는구먼.',
      '고맙네, 젊은이. 참, 우체부 양반이 자네를 찾더구먼. 꼭 전해 줄 게 있다고.'],
    idle: '영감 사진 앞에 붕어빵을 놓았더니, 사진 속 그 양반이 웃는 것 같더라니까.' },
  postman: { n: 4, reward: 1800,   // 주문 종류: 할머니·우체부 = 붕어빵만, 은하 = 호떡만, 다람이·포포 = 붕어빵 + 호떡
    locked: '오늘도 배달이 산더미네요. 좋은 하루 보내세요!',
    intro: ['아, 새 주인님! 마침 잘 만났어요. 제 가방에 일 년 넘게 전하지 못한 편지가 하나 있거든요.',
      '봉 할아버지가 남기신 편지예요. 받는 사람이… \'다음에 이 노점에 불을 켤 사람에게\'라고 적혀 있어서요.',
      '편지를 건네기 전에, 언 손 좀 녹이게 붕어빵 네 개만 부탁해도 될까요? 우체국 동료들이랑 나눠 먹으려고요.'],
    wait: '편지는 잘 간직하고 있어요. 천천히 구워 오세요!',
    thanks: ['아, 이 맛이에요! 할아버지는 제가 지나갈 때마다 하나씩 손에 쥐여 주셨거든요.',
      '자, 약속한 편지예요. \'내 노점을 다시 따뜻하게 해 줘서 고맙네. 우리 마을 사람들을 잘 부탁하네.\'',
      '할아버지는 알고 계셨나 봐요. 누군가 꼭 와 줄 거라는 걸. 아, 카페 사장님이 요즘 기운이 없으시던데… 한번 들러 주세요.'],
    idle: '요즘 배달 가방에서 붕어빵 냄새가 난다고 다들 좋아해요!' },
  cafe: { n: 5, only: 'hotteok', reward: 2000,
    locked: '좋은 하루 보내세요. …손님이 좀 오면 좋을 텐데.',
    intro: ['…사실 이번 겨울만 지나면 카페 문을 닫을까 해요. 손님이 너무 없어서요.',
      '처음 가게를 열었을 때도 아무도 안 왔어요. 그때 봉 할아버지가 매일 아침 커피 한 잔을 사 가시면서, 붕어빵 하나를 두고 가셨어요.',
      '\'처음엔 다 그런 거여. 따뜻한 건 결국 사람들이 알아줘.\' 그 말이 다시 듣고 싶어서요… 오늘 오는 손님들께 나눠 드리게 호떡 다섯 개, 부탁해도 될까요?',
      '호떡은 노점 안에서 Tab을 누르면 호떡 굽기로 바꿀 수 있대요. 반죽에 설탕을 넣고, 누르개로 꾹 눌러 굽다가 뒤집으면 돼요!'],
    wait: '커피 내려 놓고 기다릴게요.',
    thanks: ['…맞아요, 이 냄새였어요. 갓 구운 붕어빵이랑 커피 향이 섞이던 아침.',
      '결심했어요. 문 닫지 않을래요. 내일부터 \'붕어빵이랑 어울리는 커피\'를 메뉴에 올릴 거예요!',
      '정말 고마워요. 아, 다람이가 아까부터 노점 근처를 기웃거리던데… 무슨 할 말이 있는 것 같았어요.'],
    idle: '붕어빵 세트 메뉴, 벌써 인기예요! 다 사장님 덕분이에요.' },
  prankster: { n: 2, hot: 2, reward: 2000,
    locked: '히히, 아무것도 안 했어요! 진짜로요!',
    intro: ['저기… 고백할 게 있어요. 저 예전에 저 노점에서 붕어빵을 몰래 훔쳐 먹었어요. 매일요.',
      '근데 이상하죠? 할아버지는 다 알고 계셨던 거예요. 제가 지나가는 길목에 매일 붕어빵 하나를 \'깜빡\' 두고 가셨거든요.',
      '끝내 고맙다는 말을 못 했어요. 그래서 돼지 저금통을 다 털어 왔어요! 붕어빵 두 개랑 호떡 두 개 사서, 저처럼 배고픈 애들한테 나눠 줄 거예요.'],
    wait: '저금통 꼭 쥐고 있어요! 이젠 진짜 안 훔쳐요!',
    thanks: ['와, 따끈따끈하다… 이번엔 훔친 게 아니라 제 돈으로 산 거예요. 기분이 완전 달라요!',
      '할아버지, 그때 모른 척해 주셔서 고마웠어요. 이제 제가 그렇게 할게요.',
      '아 참! 눈사람 포포가 아까부터 노점 쪽을 계속 바라보던데요? 포포는 할아버지랑 민수가 같이 만든 눈사람이래요.'],
    idle: '오늘은 붕어빵 나눠 주는 날! 장난은… 조금만 칠게요. 히히.' },
  popo: { n: 4, hot: 2, reward: 3000,
    locked: '(포포가 조용히 노점 불빛을 바라보고 있다)',
    intro: ['안녕하세요. 저는 포포예요. 작년 겨울, 봉 할아버지랑 민수가 저를 만들어 줬어요.',
      '할아버지는 매일 밤 노점 문을 닫고 제 옆에 앉아 붕어빵을 드셨어요. \'포포야, 너도 하나 먹어 보면 좋을 텐데\' 하시면서요.',
      '따뜻한 걸 먹으면 저는 녹을지도 몰라요. 그래도 봄이 오기 전에 꼭 한 번 먹어 보고 싶어요. 마을 사람들이랑 다 같이 먹게, 붕어빵 네 개랑 호떡 두 개 부탁해요.'],
    wait: '다들 광장에 모이라고 할게요. 천천히 오세요.',
    thanks: ['…따뜻해요. 녹을 줄 알았는데, 이상하게 하나도 안 무서워요.',
      '이제 알 것 같아요. 할아버지가 지키고 싶었던 건 붕어빵이 아니라, 이렇게 다 같이 모여 따뜻해지는 순간이었어요.',
      '고마워요, 새 주인님. 이제 저 노점은 당신 거예요. 할아버지도 분명 하늘에서 웃고 계실 거예요.'],
    idle: '봄이 와도, 오늘의 따뜻함은 꼭 기억할게요.' },
};
// ---------- 전체 진행: 프롤로그(민수) → 민수 따라 포차로 → 굽기 튜토리얼 → 메인 퀘스트(한 명씩) → 엔딩 → 완료 ----------
// 주민 퀘스트 상태: LOCKED(잠김, 표시 없음) / AVAILABLE('!') / DIALOGUE(이야기 듣는 중) / IN_PROGRESS('…') / COMPLETED(표시 없음)
const PHASES = ['PROLOGUE', 'FOLLOW_MINSU', 'COOKING_TUTORIAL', 'MAIN_QUESTS', 'ENDING', 'COMPLETED'];
const Q_STATES = ['LOCKED', 'AVAILABLE', 'DIALOGUE', 'IN_PROGRESS', 'COMPLETED'];
const MAIN_ORDER = STORY_ORDER.slice(1);   // 민수(튜토리얼) 다음 차례: 복순 할머니 → 우체부 → 은하 → 다람이 → 포포
let storyStep = saved.story || 0;          // 끝낸 이야기 수 + 1 (예전 저장본 호환)
let phase = PHASES.includes(saved.prog) ? saved.prog : storyStep >= STORY_ORDER.length ? 'COMPLETED' : storyStep > 0 ? 'MAIN_QUESTS' : 'PROLOGUE';   // 예전 저장본은 이야기 순서로 추정
const qState = {};
for (const [i, id] of MAIN_ORDER.entries()) { const s = saved.qs?.[id]; qState[id] = Q_STATES.includes(s) ? (s === 'DIALOGUE' ? 'AVAILABLE' : s) : i + 1 < storyStep ? 'COMPLETED' : 'LOCKED'; }
if (phase === 'ENDING' || phase === 'COMPLETED') for (const id of MAIN_ORDER) qState[id] = 'COMPLETED';
else if (phase !== 'MAIN_QUESTS') for (const id of MAIN_ORDER) qState[id] = 'LOCKED';
function unlockNext() {   // 순서대로 다음 한 명만 '!' (이미 열렸거나 진행 중이면 그대로). 남은 사람이 없으면 undefined
  storyStep = 1 + MAIN_ORDER.filter(id => qState[id] === 'COMPLETED').length;
  const id = MAIN_ORDER.find(i => qState[i] !== 'COMPLETED');
  if (id && qState[id] === 'LOCKED') qState[id] = 'AVAILABLE';
  return id;
}
if (phase === 'MAIN_QUESTS') { for (const [i, id] of MAIN_ORDER.entries()) if (qState[id] !== 'COMPLETED' && MAIN_ORDER.slice(0, i).some(p => qState[p] !== 'COMPLETED')) qState[id] = 'LOCKED'; if (!unlockNext()) phase = 'ENDING'; }   // 저장본이 꼬여도 한 명만 열리게
const storyDone = () => phase === 'COMPLETED';
const isChapter = id => ['AVAILABLE', 'DIALOGUE', 'IN_PROGRESS'].includes(qState[id]);
let tutStep = 0, tutBase = { fish: 0, hot: 0 }, cine = null, kidArrived = false, kidArrive = false, chatI = 0;
const tutOut = { fish: 0, hot: 0 };   // 꺼낸 붕어빵·호떡 수 (튜토리얼 '꺼내기' 확인용)
const questOpen = id => id === 'kid' ? phase === 'PROLOGUE' || phase === 'ENDING' || (phase === 'COOKING_TUTORIAL' && tutStep >= TUT_DONE && mode === 'third') : qState[id] === 'AVAILABLE';   // 머리 위 '!'
// 민수 대사 (프롤로그·따라가기·도착·엔딩)
const PROLOGUE = ['어, 안녕하세요! 처음 보는 얼굴이네요. 저는 민수예요.',
  '저기 광장 한가운데 빨간 붕어빵 포차 보이죠? 저희 할아버지가 하시던 포차예요.',
  '그런데 할아버지가 지난겨울에 하늘나라로 가셔서… 그 뒤로 포차 불이 꺼졌어요.',
  '저 혼자서는 도저히 못 하겠어요. 반죽도 붓고, 굽고, 손님도 맞아야 하는데….',
  '혹시… 저 좀 도와주실 수 있어요? 할아버지 포차에 다시 불을 켜고 싶어요!',
  '정말요? 그럼 같이 포차로 가 봐요! 제가 앞장설게요, 따라오세요!'];
const FOLLOW_CHAT = ['할아버지는 매일 아침 이 길로 포차에 가셨어요.', '포차가 문을 닫은 뒤로 광장이 너무 조용해졌어요.', '거의 다 왔어요! 광장 한가운데 빨간 지붕 보이죠?'];
const ARRIVE = ['여기가 할아버지 포차예요! 불은 꺼져 있지만, 도구는 다 그대로 있어요.', '포차 앞에서 E를 누르면 안으로 들어갈 수 있어요. 들어가면 제가 하나씩 알려 줄게요!'];
const ENDING = ['다들 포차 붕어빵 덕분에 웃고 있어요. 우리… 정말 해냈어요!',
  '아까 우체통에 할아버지께 편지를 넣었어요. 포차에 다시 불이 켜졌다고요.',
  '할아버지도 하늘에서 분명 기뻐하고 계실 거예요!',
  '고마워요. 이제 이 포차는 우리가 같이 지키는 거예요. 마을 한번 같이 둘러봐요!'];
// 굽기 튜토리얼: 실제로 그 동작을 해야 다음 단계로 (붕어빵 0~5 → Tab 6 → 호떡 7~13 → 끝 14)
const TUT = ['오른쪽 주전자를 마우스로 끌어서 빈 틀 위에 대고 있으면 반죽이 부어져요.',
  '잘했어요! 이번엔 팥 통의 숟가락을 끌어서 반죽 위에 놓아요.',
  '팥 위로 주전자를 한 번 더 끌어 와서 반죽을 부어 덮어요.',
  '틀 뚜껑을 클릭해서 닫아요. 뚜껑이 닫혀 있어야 구워져요.',
  '틀 위 막대 표시가 노란 칸에 오면 뚜껑을 다시 클릭해서 열어요.',
  '다 구운 붕어빵을 우클릭하거나, 끌어서 진열대에 놓아 꺼내요.',
  '붕어빵 완성! 이번엔 Tab 키나 오른쪽 아래 버튼으로 호떡 굽기로 바꿔요.',
  '반죽 통을 끌어서 나무 작업판 위에 놓아요.',
  '설탕 숟가락을 끌어서 반죽 위에 놓아요.',
  '반죽을 클릭해서 동그랗게 오므려요.',
  '오므린 반죽을 끌어서 철판 위에 올려요.',
  '누르개를 끌어 호떡 위에 대고 꾹! 고리 표시가 노란 칸에 오면 손을 떼요. 너무 오래 누르면 터져요.',
  '고리 표시가 다시 노란 칸에 오면 호떡을 클릭해서 뒤집어요.',
  '반대쪽도 노란 칸에 오면 호떡을 클릭해서 꺼내요.',
  '최고예요! 이제 Esc를 눌러 포차 밖으로 나와요.'];
const TUT_DONE = TUT.length - 1;
const FISH_LV = s => ({ batter: 1, bean: 2, ready: s.open ? 3 : 4, cooking: s.open ? 5 : 4 })[s.state] || 0;
const CAKE_LV = c => ({ dough_flat: 1, dough_filled: 2, dough_closed: 3, grilling: 4, pressed: 5, flipped: 6, cooked: 6 })[c.state] || 0;
for (const id of STORY_ORDER) Object.assign(NPC_QUESTS[id], { n: STORY[id].n, hot: STORY[id].hot || 0, only: STORY[id].only, reward: STORY[id].reward, line: `“${STORY[id].wait}”` });
// 붕어빵 + 호떡 함께 주문 (q.hot = 함께 필요한 호떡 개수)
const hotHave = () => haveOf('hotteok');   // 쇼핑백 + 진열대 모두 셈
const ready = q => have(q) >= mainN(q) && haveOf('red') >= (q.red || 0) && hotHave() >= (q.hot || 0) && (!q.bag || bagOn);   // 쇼핑백 주문은 쇼핑백을 산 뒤(=쇼핑백에 담은 것)만
const needText = q => { const a = [...(q.red ? [`팥붕어빵 ${q.red}개`] : []), `${fishName(q)} ${mainN(q)}개`, ...(q.hot ? [`호떡 ${q.hot}개`] : [])]; return a.length > 1 ? a.slice(0, -1).join(', ') + '와 ' + a.at(-1) : a[0]; };   // 팥붕어빵 1개, 피자맛 붕어빵 2개와 호떡 1개
const progText = q => `${q.red ? `팥붕어빵 ${Math.min(haveOf('red'), q.red)}/${q.red}개, ` : ''}${fishName(q).replace('맛 ', ' ')} ${Math.min(have(q), mainN(q))}/${mainN(q)}개${q.hot ? `, 호떡 ${Math.min(hotHave(), q.hot)}/${q.hot}개` : ''}${q.bag ? `, 쇼핑백 ${bagOn ? 1 : 0}/1개` : ''}`;   // 퀘스트 창: 슈크림 붕어빵 0/2개, 호떡 0/1개
const fishIcon = 'assets/ui/bungeoppang.png';   // 붕어빵 아이콘 (UI 에셋)
// 민수(꼬마) 머리 위 주문 말풍선: 아이콘 + 개수(2개 이상이면 x2), NPC 머리 위 '!' = 받을 수 있는 주문
const bubble = document.createElement('div');
bubble.style.cssText = 'position:fixed;display:none;align-items:center;gap:4px;padding:6px 14px 6px 10px;background:#fff;border-radius:22px;box-shadow:0 3px 10px #0006;transform:translate(-50%,-100%);pointer-events:none;font:bold 24px "NPS","Malgun Gothic",sans-serif;color:#5a3210;z-index:10';
bubble.innerHTML = `<img src="${fishIcon}" width="52" height="39"><span></span>`;
document.body.append(bubble);
const markers = {};
for (const id in NPC_QUESTS) {
  const d = document.createElement('div');   // 머리 위 퀘스트 말풍선: '!' = 받을 수 있는 주문, '…' = 진행 중
  d.innerHTML = '<img class="qmark" src="assets/ui/quest_open.png" width="58" height="63" draggable="false">';
  d.style.cssText = 'position:fixed;display:none;transform:translate(-50%,-100%);pointer-events:none;z-index:9';
  document.body.append(d); markers[id] = d;
}
const _bp = new THREE.Vector3();
function project(obj, up, el, show, px = 0) {
  obj.getWorldPosition(_bp); _bp.y += up; _bp.project(camera);
  if (_bp.z > 1) { el.style.display = 'none'; return; }
  el.style.display = show; el.style.left = (_bp.x * 0.5 + 0.5) * innerWidth + 'px'; el.style.top = Math.max(70, (-_bp.y * 0.5 + 0.5) * innerHeight - px) + 'px';
}
const _nb = new THREE.Box3();
const npcTop = n => n.userData.top ??= (n.getWorldPosition(_bp), _nb.setFromObject(n).max.y - _bp.y);   // NPC 머리 꼭대기 높이 (처음 한 번만 잼)
function updateBubble() {
  for (const n of NPC_LIST) {
    const id = n.userData.id, el = markers[id];
    if (mode === 'third' && !ui && (quests.includes(id) || questOpen(id))) { project(n, npcTop(n), el, 'block', 10); const src = quests.includes(id) ? 'assets/ui/quest_active.png' : 'assets/ui/quest_open.png'; if (!el.firstChild.src.endsWith(src)) el.firstChild.src = src; } else el.style.display = 'none';   // 머리 꼭대기에서 화면으로 10px 위, 받은 주문은 '…' 말풍선
  }
}
const questBox = $('quest-list');
function updateHUD() {
  $('money').textContent = money.toLocaleString('ko-KR') + '원';
  renderShelf(); renderBag();
  questBox.replaceChildren();
  if (!quests.length) { const e = document.createElement('div'); e.className = 'q-empty'; e.textContent = '지금은 한가해요.'; questBox.append(e); }
  for (const id of quests) {
    const q = NPC_QUESTS[id], ok = ready(q), card = document.createElement('div');
    card.className = 'q-card' + (ok ? ' ready' : ''); card.onclick = () => { sfx.click(); openDetail(id); };
    card.innerHTML = `<div class="q-top"><b>${q.name}</b><span>${ok ? '전달 가능' : '제작 중'}</span></div><p class="q-line">${q.line}</p>${q.flavor && q.flavor !== 'hotteok' && !ownedRecipes.has(q.flavor) ? '<p class="q-tip">새로운 맛이 필요해요! 양마을 상점에 가서 레시피북을 사보자!</p>' : ''}${q.bag && !bagOn ? '<p class="q-tip">쇼핑백이 필요해요! 양마을 상점에 가서 쇼핑백을 사보자!</p>' : ''}
      <div class="q-mid"><img src="${snackIcon(q)}" alt=""><div class="q-info"><strong>${progText(q)}</strong></div></div>
      <div class="q-foot"><span>답례</span><span class="q-pay"><i class="coin"></i>${q.reward.toLocaleString('ko-KR')}원</span></div>`;
    questBox.append(card);
  }
  bubble.lastChild.textContent = quests.includes('kid') && NPC_QUESTS.kid.n > 1 ? 'x' + NPC_QUESTS.kid.n : '';
  $('order').style.display = phase === 'COOKING_TUTORIAL' ? 'none' : '';   // 튜토리얼 중엔 퀘스트 창 숨김
  updateTut(); persist();
}
let msgT = 0;
const guideBar = new Image(); guideBar.src = 'assets/ui/guide_bar.png';
const KEY_IMG = { W: 'w', A: 'a', S: 's', D: 'd', E: 'e', X: 'x', Esc: 'esc' };   // 안내창 글자 속 키 → 키캡 그림
function say(t, sec = 2) {
  const m = $('msg');
  if (!m.firstChild) m.innerHTML = '<img class="g-snow l" src="assets/ui/snow_l.png" alt=""><img class="g-snow r" src="assets/ui/snow_r.png" alt=""><span class="g-txt"></span>';
  keyText(m.lastChild, t);
  m.style.display = 'block'; msgT = sec;
  if (!guideBar.complete) { m.style.visibility = 'hidden'; guideBar.decode().catch(() => {}).finally(() => m.style.visibility = ''); }   // 판 그림이 오기 전엔 글자만 뜨지 않게
}
function keyText(box, t) {   // 글자 속 키 이름은 키캡 그림으로
  box.replaceChildren();
  let line = document.createElement('span'); box.append(line);
  for (const part of t.split(/(WASD|Esc|(?<![A-Za-z])[WASDEX](?![A-Za-z]))/)) {
    if (!part) continue;
    const keys = part === 'WASD' ? [...part] : KEY_IMG[part] ? [part] : null;
    if (!keys) { line.append(part); continue; }
    for (const k of keys) { const i = document.createElement('img'); i.className = 'g-key'; i.src = `assets/ui/key_${KEY_IMG[k]}.png`; i.alt = k; box.append(i); }
    line = document.createElement('span'); box.append(line);
  }
}
// 굽기 튜토리얼 안내: 화면 위 가운데 민수의 말 (안내 바 그림 재사용)
const tutEl = $('tut');
function updateTut() {
  tutEl.hidden = phase !== 'COOKING_TUTORIAL'; if (tutEl.hidden) return;
  const t = mode !== 'first' ? (tutStep >= TUT_DONE ? '고마워요! 저한테 와서 E를 눌러 말을 걸어 줘요.' : '포차 앞에서 E를 눌러 안으로 들어가요.')
    : tutStep < 6 && menu === 'hotteok' ? 'Tab 키를 눌러 붕어빵 굽기로 돌아가요.' : tutStep > 6 && tutStep < TUT_DONE && menu === 'fish' ? 'Tab 키를 눌러 호떡 굽기로 바꿔요.' : TUT[tutStep];
  if (tutEl.dataset.t !== t) { tutEl.dataset.t = t; keyText(tutEl.querySelector('.tut-line'), t); }
}
function tutTick() {   // 실제로 한 동작을 보고 다음 단계로. 망쳐서 틀·반죽이 비면 그 요리 처음 단계로
  if (phase !== 'COOKING_TUTORIAL' || mode !== 'first' || tutStep >= TUT_DONE) return;
  const fl = Math.max(0, ...slots.map(FISH_LV)), cl = Math.max(0, ...cakes.map(CAKE_LV));
  const done = tutStep < 5 ? fl > tutStep : tutStep === 5 ? tutOut.fish > tutBase.fish : tutStep === 6 ? menu === 'hotteok' : tutStep < 13 ? cl >= tutStep - 6 : tutOut.hot > tutBase.hot;
  if (done) { tutStep++; tutBase = { ...tutOut }; if (tutStep === TUT_DONE) sfx.done(); else sfx.click(); }
  else if (tutStep >= 1 && tutStep <= 5 && fl === 0) { tutStep = 0; say('괜찮아요, 처음부터 다시 해 봐요', 2); }
  else if (tutStep >= 8 && tutStep <= 13 && cl === 0) { tutStep = 7; say('괜찮아요, 반죽부터 다시 해 봐요', 2); }
}
function setHelp() {}   // 하단 조작 안내 바는 제거함

function enterFirst() {
  returnSpot.copy(player.position);
  player.position.copy(sellerFloor);
  camera.position.copy(FP_POS); camera.lookAt(FP_LOOK); camera.updateMatrixWorld(true);
  dragging = false;
  mode = 'first'; player.visible = false; warm.intensity = 15; setHelp(); $('msg').style.display = 'none';
  menuBtn.hidden = false; updateTut();
}
// 1인칭 메뉴 전환 버튼 (Tab 키도 가능): 새로 붓는 틀부터 적용
const menuBtn = $('menu-btn');
function setMenu(k) { menu = k; const f = k === 'fish'; fishKit.visible = fishTurn.visible = f; hotKit.visible = hotPlate.visible = !f; for (const c of cakes) c.g.visible = !f; if (f) for (const c of cakes) c.ring.visible = false; /* 붕어빵으로 바꾸면 호떡은 일시정지 → 고리도 숨김 (돌아오면 updateCakes가 다시 켬) */ menuBtn.innerHTML = `<img src="${MENU[k].icon}" alt=""> ${MENU[k].name} 굽는 중 <small>(클릭·Tab: ${MENU[k === 'fish' ? 'hotteok' : 'fish'].name}으로)</small>`; }
menuBtn.onclick = () => { sfx.click(); setMenu(menu === 'fish' ? 'hotteok' : 'fish'); menuBtn.blur(); };
setMenu('fish');
function exitFirst() {
  player.position.copy(returnSpot);
  camera.position.set(returnSpot.x + Math.sin(yaw)*Math.cos(pitch)*camDist,
    1 + Math.sin(pitch)*camDist,returnSpot.z + Math.cos(yaw)*Math.cos(pitch)*camDist);
  camera.lookAt(returnSpot.x,1.2,returnSpot.z);
  mode = 'third'; player.visible = true; warm.intensity = 14; hoverSlot = null; setHelp();
  menuBtn.hidden = true; updateTut();
  if (phase === 'COOKING_TUTORIAL' && tutStep >= TUT_DONE) startTalk(customer);   // 튜토리얼을 마치고 나오면 민수가 고마워한다
}

// ---------- 입력 ----------
addEventListener('keydown', e => {
  const k = e.key.toLowerCase(); keys[k] = true;
  sfx.init();
  if (k === 'm') { say(sfx.toggleMute() ? '소리 끔 (M)' : '소리 켬 (M)', 1.2); return; }
  if (ui) { if (ui === 'cine' || ui === 'title') return; if (k === 'escape') { if (ui === 'reset') closeReset(); else if (ui === 'shop') closeShop(); else if (ui === 'talk') endTalk(); else if (!confirmEl.hidden) confirmEl.hidden = true; else closeDetail(); } return; }
  if (mode === 'third' && k === 'e') interact();
  if (mode === 'third' && k === 'escape') openReset();   // 기본 화면에서 Esc: 처음부터 다시 시작할지 묻기 (시연용 초기화)
  if (mode === 'first') {
    if (k === 'escape') exitFirst();
    if (k === 'tab') { e.preventDefault(); menuBtn.onclick(); }
    if (k === 'x' && hoverSlot) { if (menu === 'hotteok') takeOutCake(hoverSlot); else if (hoverSlot.state !== 'empty') { setSlotState(hoverSlot, 'empty'); sfx.burnt(); say('붕어빵을 버렸어요', 1.2); } }   // 붕어빵: X는 어느 단계든 그 틀을 비움
    if (k === ' ' && hoverSlot) (menu === 'hotteok' ? clickCake : clickSlot)(hoverSlot);
  }
});
addEventListener('keyup', e => keys[e.key.toLowerCase()] = false);
// 1인칭 마우스: 주전자 클릭=반죽 붓기 / 팥 그릇 드래그→반죽 위에 놓기 / 불판 드래그=돌리기 / 불판 클릭=굽기·뒤집기 / 우클릭=꺼내기
let down = null, hoverTool = false, curKind = '';
const cur = (n, x, y, fb) => `image-set(url(assets/ui/${n}_2x.png) 1.54x) ${x} ${y}, ${fb}`;   // 64px 이미지를 1.54배율로 → 약 1.3배 크기
const CURSORS = { arrow: cur('pointer_a', 4, 2, 'auto'), closed: cur('hand_closed', 21, 21, 'grabbing') }; CURSORS.point = CURSORS.arrow;   // 올릴 때는 화살표 그대로, 쥘(드래그) 때만 주먹
function setCursor(k) { if (k !== curKind) { curKind = k; renderer.domElement.style.cursor = CURSORS[k]; } }
let kettleDrag = false, spoonDrag = false, carrySlot = null, lookX = 0, lookY = 0;
const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.012, 1, 8), new THREE.MeshBasicMaterial({ color: 0xf6e7a6 })), tipW = new THREE.Vector3();
stream.visible = false; stream.userData.noOutline = true; scene.add(stream);
const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitPt = new THREE.Vector3(), tmpV = new THREE.Vector3();
const shelfPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function cursorOnPlane(h) { ray.setFromCamera(mouse, camera); dragPlane.constant = -(mold.position.y + h); return ray.ray.intersectPlane(dragPlane, hitPt); }
renderer.domElement.addEventListener('mousedown', e => {
  sfx.init();
  if (ui) return;
  if (mode === 'third') { dragging = true; return; }
  mouse.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2);
  if (menu === 'hotteok' && hotMouseDown(e)) return;
  hoverSlot = pointedSlot();
  if (e.button === 2) { if (hoverSlot) takeOut(hoverSlot); return; }
  ray.setFromCamera(mouse, camera);
  { const bh = ray.intersectObjects(shelfBreads.children, true)[0]; if (bh) { let o = bh.object; while (o.parent !== shelfBreads) o = o.parent; o.getWorldPosition(tmpV); shelfPlane.constant = -tmpV.y; down = { kind: 'shelf', i: shelfBreads.children.indexOf(o), o, x: e.clientX, y: e.clientY, moved: false }; return; } }   // 진열대 빵: 클릭은 쇼핑백 담기, 끌어서 쓰레기통·쇼핑백에 놓기
  const lh = ray.intersectObjects(lids, false)[0];
  if (lh) { down = { kind: 'lid', x: e.clientX, y: e.clientY, moved: false, slot: lh.object.userData.slot }; return; }
  const t = ray.intersectObjects([pitcherHit, trayHit, ...SAUCE_HITS], false)[0];
  down = { kind: t ? (t.object === pitcherHit ? 'kettle' : 'spoon') : 'plate', x: e.clientX, y: e.clientY, moved: false, slot: hoverSlot };
  if (down.kind === 'kettle') kettleDrag = true;
  if (down.kind === 'spoon') { spoonFrom = t.object.userData; spoonPasteM.color.setHex(SAUCE_COLOR[spoonFrom.flavor]); { const pm = activeSpoon.children[2]; activeSpoon.userData.m0 ??= pm.material; pm.material = spoonFrom.flavor === 'red' ? pasteM : activeSpoon.userData.m0; } spoonDrag = true; activeSpoon.visible = true; spoonFrom.rest.visible = false; }
});
addEventListener('mouseup', e => {
  dragging = false;
  if (!down) return;
  const d = down; down = null;
  mouse.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2);
  if (d.hot) { if (d.kind === 'sugar') dropSugar(); else if (d.kind === 'press') releasePress(); else if (dragCake) dropCake(dragCake); else if (d.kind === 'cake' && !d.moved) clickCake(d.slot); return; }   // 호떡 모드
  if (d.kind === 'kettle') kettleDrag = false;
  else if (d.kind === 'lid') {
    if (!d.moved) { const s = d.slot; s.open = !s.open; if (!s.open && (s.state === 'ready' || s.state === 'cooking')) sfx.start(); else sfx.click(); if (s.open && s.state === 'ready' && s.d[0] > 0.04) { const v = s.d[0]; setSlotState(s, 'cooking'); s.d = [v, v]; } }   // 뚜껑을 열면 붕어빵이 드러난다
  }   // 뚜껑을 누르면 닫혔다 열렸다
  else if (d.kind === 'spoon') {   // 숟가락을 반죽이 담긴 틀 위에서 놓으면 팥이 올라간다
    spoonDrag = false; activeSpoon.visible = false; spoonFrom.rest.visible = true;
    turn.worldToLocal(activeSpoon.getWorldPosition(tmpV));
    let best = null, bd = 0.3; for (const s of slots) { const dd = Math.hypot(s.x - tmpV.x, s.z - tmpV.z); if (dd < bd) { bd = dd; best = s; } }
    if (best && best.open && best.state === 'batter') { best.flavor = spoonFrom.flavor; setSlotState(best, 'bean'); sfx.bean(); if (best.kind === 'hotteok') say('틀을 클릭해 호떡을 꾹 눌러요', 1.8); }
  } else if (d.kind === 'fish') {   // 다 구운 붕어빵을 선반 위에서 놓으면 선반으로 옮겨진다
    const s = carrySlot; carrySlot = null; s.carry = false;
    ray.setFromCamera(mouse, camera);
    const fail = slotQ(s) <= 0.25;   // 실패작은 클릭만 해도 진열대로
    if ((!d.moved && fail) || ray.intersectObject(shelfHit, false).length) takeOut(s); else if (s.group) s.group.position.set(s.x, s.group.position.y, s.z);
  } else if (d.kind === 'shelf') {
    ray.setFromCamera(mouse, camera);
    if (!d.moved) { if (bagOn) putInBag(d.i); }
    else if (ray.intersectObject(binHit, false).length) trashTray(d.i);
    else if (bagOn && bagStall.visible && ray.intersectObject(bagStall, true).length) putInBag(d.i);
    renderShelf();
  } else if (!d.moved) { if (d.slot) clickSlot(d.slot); }
});
addEventListener('contextmenu', e => e.preventDefault());
// 휠/터치패드 핀치(ctrl+휠로 들어옴): 3인칭에서만 확대·축소
addEventListener('wheel', e => {
  if (e.target.closest && e.target.closest('#order')) return;   // 퀘스트 창 안에서는 목록 스크롤
  e.preventDefault();
  if (mode === 'first' || ui) return;
  camDistTarget = THREE.MathUtils.clamp(camDistTarget + e.deltaY * (e.ctrlKey ? 0.03 : 0.006), 9, 18);
}, { passive: false });
addEventListener('mousemove', e => {
  mouse.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  if (down) {
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) down.moved = true;
    if (down.kind === 'shelf' && down.moved) { ray.setFromCamera(mouse, camera); if (ray.ray.intersectPlane(shelfPlane, tmpV)) down.o.position.copy(cart.worldToLocal(tmpV)); }   // 진열대 빵을 끄는 동안 마우스를 따라온다
    if (down.kind === 'plate' && down.moved) {
      if (!down.hot && down.slot && down.slot.state === 'cooking') { down.kind = 'fish'; carrySlot = down.slot; carrySlot.carry = true; }
      else down.kind = 'spin';   // 빈 곳을 끌면 불판이 돌아간다
    }
    if (down.hot && down.kind === 'cake' && down.moved && (down.slot.state === 'dough_closed' || down.slot.state === 'burst') && !dragCake) { dragCake = down.slot; dragCake.home = dragCake.g.position.clone(); }   // 닫힌 반죽은 철판으로, 터진 호떡은 쓰레기통으로   // 닫힌 반죽만 철판으로 끌 수 있다
    if (down.kind === 'spin') turn.rotation.y += e.movementX * 0.01;
  }
  if (mode === 'third' && dragging) { yaw -= e.movementX * 0.005; pitch = THREE.MathUtils.clamp(pitch + e.movementY * 0.004, 0.15, 1.2); }
});

const stallEntrance = stallPoint(0, 0, 1.7), stallBack = stallPoint(0, 0, -3.3);   // 앞쪽 입구 + 노점 뒤쪽
function nearStall() { return player.position.distanceTo(stallEntrance) < 2.4 || player.position.distanceTo(stallBack) < 2.4; }
function nearNpc() { let best = null, bd = 2.4; for (const n of NPC_LIST) { const d = player.position.distanceTo(n.position); if (d < bd) { bd = d; best = n; } } return best; }
function pointedSlot() {   // 마우스 아래 틀 (호떡 모드에선 호떡)
  ray.setFromCamera(mouse,camera);
  if (menu === 'hotteok') { const h = ray.intersectObjects(cakes.filter(c => c !== dragCake).map(c => c.g), true)[0]; return h ? cakes.find(c => { let o = h.object; while (o && o !== c.g) o = o.parent; return o; }) || null : null; }
  const hit = ray.intersectObjects(slots.map(s => s.hit),false)[0];
  return hit ? hit.object.userData.slot : null;
}
// ---------- 공통 UI: 퀘스트 상세 팝업 / 포기 확인 / 1인칭 NPC 대화 ----------
let ui = null, talk = null, detailId = null;   // ui: null | 'detail' | 'talk' (열려 있으면 이동·다른 조작 잠금)
const PORTRAIT = { kid: 'minsu', grandma: 'boksun', postman: 'postman', cafe: 'eunha', prankster: 'darami', popo: 'popo' };
const portrait = id => `assets/npc/${PORTRAIT[id]}.png`;   // NPC 초상화 (대화창·상세 팝업)
const UI_PRELOAD = [...Object.keys(PORTRAIT).map(portrait), ...['dialogue_panel_v2.webp', 'name_tag.png', 'button_cream.png', 'button_green.png', 'button_red.png', 'guide_bar.png', 'snow_l.png', 'snow_r.png', ...Object.values(KEY_IMG).map(k => `key_${k}.png`)].map(f => 'assets/ui/' + f)]
  .map(src => { const im = new Image(); im.src = src; im.decode?.().catch(() => {}); return im; });   // 대화창 이미지를 미리 받아 두어 처음 열 때 깨지거나 늦게 뜨지 않게
$('d-fish').src = 'assets/ui/bungeoppang.png';
const veil = $('veil'), detailEl = $('detail'), confirmEl = $('confirm'), talkEl = $('talk');
function openDetail(id) {
  if (ui) return;
  const q = NPC_QUESTS[id], ok = ready(q); ui = 'detail'; detailId = id;
  $('d-img').src = portrait(id); $('d-name').textContent = q.dName || q.name; $('d-line').textContent = q.dLine || q.line;
  $('d-req').textContent = `${needText(q)}를 만들어 ${q.bag ? '쇼핑백에 담아 ' : ''}전달해 주세요 (잘 구울수록 답례가 늘어요)`; $('d-n').textContent = q.hot ? `${q.n}개와 호떡 ${q.hot}개` : `${q.n}개`; $('d-fish').src = snackIcon(q);
  $('d-have').textContent = progText(q); $('d-state').textContent = ok ? '전달 가능' : '제작 중';
  $('d-title').textContent = q.name.split(' ').pop() + '의 부탁'; $('d-pay').textContent = q.reward.toLocaleString('ko-KR') + '원';
  veil.hidden = detailEl.hidden = false; confirmEl.hidden = true;
  const ln = $('d-line'); ln.style.fontSize = ''; for (let k = 0; k < 8 && ln.scrollHeight > ln.clientHeight + 1; k++) ln.style.fontSize = parseFloat(getComputedStyle(ln).fontSize) * 0.92 + 'px';   // 긴 대사는 잘리지 않게 글자를 조금씩 줄임
}
function closeDetail() { veil.hidden = true; detailEl.hidden = confirmEl.hidden = resetEl.hidden = true; ui = null; detailId = null; }   // 바깥 클릭으로 초기화 창을 닫을 때도
function giveUp() {   // 포기: 목록에서 제거 → NPC 머리 위 !가 바로 다시 뜸. 만든 붕어빵·돈은 그대로, 보상 없음
  const i = quests.indexOf(detailId); if (i < 0) return;
  quests.splice(i, 1); delete questCool[detailId]; delete NPC_QUESTS[detailId].flavor; delete NPC_QUESTS[detailId].bag; delete NPC_QUESTS[detailId].red; if (qState[detailId] === 'IN_PROGRESS') qState[detailId] = 'AVAILABLE'; closeDetail(); updateHUD(); say('주문을 포기했어요', 2);
}
function acceptQuest(id) {
  if (quests.length || !['AVAILABLE', 'DIALOGUE'].includes(qState[id])) return;   // 한 번에 한 명만, 같은 부탁을 두 번 받지 않게
  qState[id] = 'IN_PROGRESS'; quests.push(id);
  const f = NPC_QUESTS[id].flavor, r = SHOP_RECIPES.find(r => r.id === f);
  sfx.quest();
  if (NPC_QUESTS[id].bag && !bagOn) { updateHUD(); return; }   // 쇼핑백 안내는 퀘스트 창 카드에 표시
  say(r && !ownedRecipes.has(f) ?`양마을 상점에서 ${r.name}을 사서 ${FLAVOR_NAME[f]} 붕어빵을 구워 보세요!` : f === 'hotteok' ? '노점에서 Tab(또는 아래 버튼)으로 호떡 굽기로 바꿀 수 있어요' : `${NPC_QUESTS[id].name}의 주문을 받았어요!`, r && !ownedRecipes.has(f) || f === 'hotteok' ? 4 : 2.5); updateHUD();
}
function deliver(id) {
  const q = NPC_QUESTS[id], i = quests.indexOf(id);
  if (i < 0 || qState[id] !== 'IN_PROGRESS' || !ready(q)) return false;   // 중복 보상 방지
  const used = [], name = (q.red ? '팥붕어빵과 ' : '') + fishName(q) + (q.hot ? '과 호떡' : '');   // 주문한 맛만 골라서 건넨다
  for (const [f, cnt] of [[fl(q), mainN(q)], ['red', q.red || 0], ['hotteok', q.hot || 0]]) { let c = 0;   // 새 맛 + 섞은 팥붕어빵 + 호떡 (쇼핑백 먼저, 모자라면 진열대)
    for (const [SQ, SF] of [[bagQ, bagF], [tray, trayF]]) for (let k = SQ.length - 1; k >= 0 && c < cnt; k--) if (SF[k] === f) { used.push(SQ[k]); SQ.splice(k, 1); SF.splice(k, 1); if (SQ === tray) trayB.splice(k, 1); c++; } }
  delete q.flavor; delete q.bag; delete q.red;
  const avg = used.reduce((a, b) => a + b, 0) / used.length, pay = Math.round(q.reward * (0.4 + 0.8 * avg) / 10) * 10;   // 품질에 따라 답례 40%~120%
  money += pay; doneCount++; sfx.coin(); sfx.done();
  const word = avg > 0.85 ? '완벽해요! 🌟' : avg > 0.55 ? '맛있네요 😊' : avg > 0.25 ? '음… 조금 아쉬워요' : '이건 좀 실패작 같아요… 😢';
  say(`${q.name.split(' ').pop()}에게 ${name}을 건넸어요. ${word}  +${pay.toLocaleString('ko-KR')}원`, 3);
  quests.splice(i, 1); qState[id] = 'COMPLETED';
  NPC_LIST.find(o => o.userData.id === id)?.userData.setExpr?.('happy');   // 퀘스트 완료 → 기쁜 표정
  if (!unlockNext()) phase = 'ENDING';   // 다음 사람에게 '!' / 마지막이면 엔딩 (민수에게 '!')
  updateHUD(); return true;
}
function announceNext() {
  if (phase === 'ENDING') say('민수 머리 위에 !가 떴어요. 민수에게 가 보세요', 4);
  else { const id = MAIN_ORDER.find(i => qState[i] === 'AVAILABLE'); if (id) say(`${NPC_QUESTS[id].name} 머리 위에 !가 떴어요`, 3); }
}
function talkPages(lines, last) {   // 대사를 한 장씩 넘기고, 마지막 장에서 last(A, B)로 버튼을 정한다
  let i = 0; const A = $('t-a'), B = $('t-b');
  const show = () => {
    $('t-line').textContent = lines[i]; sfx.talk();
    if (i < lines.length - 1) { A.textContent = '다음'; A.disabled = false; A.onclick = () => { i++; show(); }; B.textContent = '닫기'; B.onclick = endTalk; }
    else last(A, B);
  };
  show();
}
function startTalk(n) {   // 1인칭 대화: NPC 앞에 카메라를 두고 플레이어는 숨김
  if (ui) return;
  const id = n.userData.id, q = NPC_QUESTS[id], acc = quests.includes(id);
  const ht = new THREE.Box3().setFromObject(n).max.y / 1.85;   // 키에 비례해서 카메라 거리·높이를 맞춤 (양은 작고 큰 양은 큼)
  let pos = null;   // NPC 정면에서 시작해, 나무·소품이 시야를 가리면 옆쪽 각도로 비켜서 카메라 위치를 고른다
  const head = new THREE.Vector3(n.position.x, 1.3, n.position.z), isNpc = o => { for (; o; o = o.parent) if (NPC_LIST.includes(o)) return true; return false; };
  for (const off of [0, 0.3, -0.3, 0.6, -0.6]) {   // 정면 또는 살짝 옆에서만 (바스트샷)
    const p = new THREE.Vector3(n.position.x + Math.sin(n.rotation.y + off) * 2.2 * ht, 1.05 * ht, n.position.z + Math.cos(n.rotation.y + off) * 2.2 * ht);
    ray.set(head, p.clone().sub(head).normalize()); ray.camera = camera; ray.far = 2.4 * ht;
    const blocked = ray.intersectObjects(scene.children, true).some(h => h.object.isMesh && !h.object.userData.isOutline && !isNpc(h.object));
    ray.far = Infinity; if (!blocked && COLLIDERS.every(c => Math.hypot(p.x - c.x, p.z - c.z) > c.r + 0.5)) { pos = p; break; }
  }
  talk = { pos: pos || new THREE.Vector3(n.position.x + Math.sin(n.rotation.y) * 2.2 * ht, 1.05 * ht, n.position.z + Math.cos(n.rotation.y) * 2.2 * ht), look: new THREE.Vector3(n.position.x, 1.15 * ht, n.position.z) };
  $('t-img').src = portrait(id);
  ui = 'talk'; player.visible = false; sfx.talk();
  $('t-name').textContent = q.dName || q.name; $('t-line').textContent = q.dLine || q.line;
  const A = $('t-a'), B = $('t-b'), ok = ready(q), st = STORY[id], s = qState[id];
  A.style.display = ''; B.onclick = endTalk; talkEl.hidden = false; talkAfter = null;
  const only = line => { $('t-line').textContent = line; A.style.display = 'none'; B.textContent = '닫기'; };   // 한 장짜리 인사
  const last = (label, after) => (A, B) => { talkAfter = after; A.textContent = label; A.disabled = false; A.onclick = endTalk; B.textContent = '닫기'; B.onclick = endTalk; };   // 마지막 장: 어느 버튼(또는 Esc)으로 닫아도 after 실행
  if (id === 'kid') {   // 민수: 진행 단계마다 다른 이야기
    if (phase === 'PROLOGUE') talkPages(PROLOGUE, (A, B) => { A.textContent = '같이 가자'; A.disabled = false; A.onclick = () => { endTalk(); startFollow(); }; B.textContent = '다음에'; B.onclick = endTalk; });
    else if (phase === 'FOLLOW_MINSU') only(FOLLOW_CHAT[chatI++ % FOLLOW_CHAT.length]);
    else if (phase === 'COOKING_TUTORIAL' && kidArrive) { kidArrive = false; talkPages(ARRIVE, last('알겠어', null)); }
    else if (phase === 'COOKING_TUTORIAL' && tutStep >= TUT_DONE) talkPages(st.thanks, last('천만에', finishTutorial));
    else if (phase === 'COOKING_TUTORIAL') only('포차 앞에서 E를 누르면 안으로 들어가요. 들어가면 제가 하나씩 알려 줄게요!');
    else if (phase === 'ENDING') talkPages(ENDING, last('같이 보자', startEnding));
    else { const nx = MAIN_ORDER.find(i => qState[i] === 'AVAILABLE' || qState[i] === 'IN_PROGRESS'); only(st.idle + (nx ? ` 참, ${NPC_QUESTS[nx].name}도 한번 찾아가 봐요!` : '')); }
    return;
  }
  if (s === 'AVAILABLE' && !acc) {   // 이야기 → 부탁(음식·개수) → 수락
    qState[id] = 'DIALOGUE';
    if (!('flavor' in q)) { q.flavor = q.only === 'hotteok' ? 'hotteok' : pickFlavor(); if (q.flavor === 'hotteok' && q.only !== 'hotteok') q.flavor = null;   // 이번 주문의 맛 (호떡만 주문하는 사람 외에는 붕어빵 쪽은 붕어빵으로)
      if (!q.flavor && q.n >= 2 && ownedRecipes.size) q.flavor = [...ownedRecipes][Math.random() * ownedRecipes.size | 0];   // 팥만 여러 개보다는 산 맛을 섞어서
      q.red = q.n >= 2 && q.flavor && q.flavor !== 'hotteok' ? q.n >> 1 : 0;   // 팥붕어빵 절반 + 새 맛 나머지 (예: 4개면 팥붕 2 + 피붕 2, 3개면 팥붕 1 + 피붕 2)
      q.bag = !ownedItems.has('bag') && money >= 500 && (!q.flavor || q.flavor === 'hotteok' || ownedRecipes.has(q.flavor)); }   // 쇼핑백을 살 돈이 있으면 쇼핑백에 담아 달라는 주문 (레시피도 사야 하는 주문과는 겹치지 않게)
    const fLine = q.flavor && q.only !== 'hotteok' ? `그런데… 이번엔 ${q.red ? `팥붕어빵 ${q.red}개랑 ${fishName(q)} ${mainN(q)}개로 섞어서 먹고 싶어요!` : `${fishName(q)}이 먹고 싶어요!`}${q.flavor === 'hotteok' ? ' 노점에서 호떡도 구울 수 있다던데요?' : ownedRecipes.has(q.flavor) ? '' : ' 광장 옆 양마을 상점에서 레시피북을 판다던데요?'}` : null;
    const bLine = q.bag ? '아, 이번엔 선물할 거라 쇼핑백에 예쁘게 담아 줄 수 있어요? 양마을 상점에서 쇼핑백을 판대요!' : null;
    talkPages([...st.intro, fLine, bLine].filter(Boolean), (A, B) => { A.textContent = '도와줄게'; B.textContent = '다음에'; A.disabled = false; A.onclick = () => { acceptQuest(id); endTalk(); }; B.onclick = endTalk; });
  } else if (s === 'IN_PROGRESS' && acc) {   // 전달 → 완료 대사 + 답례 → 다음 사람 '!'
    A.textContent = ok ? '건네주기' : `건네주기 (${progText(q)})`; B.textContent = '닫기'; A.disabled = !ok;
    A.onclick = () => { if (!deliver(id)) return endTalk(); talkPages(st.thanks, last('고마워요', announceNext)); };
  } else only(s === 'COMPLETED' ? st.idle : st.locked);   // 잠김: 인사만 / 완료: 마을 일상 대화
}
let talkAfter = null;   // 대화를 닫은 뒤 이어서 할 일 (다음 안내·튜토리얼 끝·엔딩)
function endTalk() {
  talk = null; ui = null; player.visible = true; talkEl.hidden = true;
  for (const id of MAIN_ORDER) if (qState[id] === 'DIALOGUE') qState[id] = 'AVAILABLE';   // 수락하지 않고 닫으면 다시 '!'
  const f = talkAfter; talkAfter = null; f?.();
}
// ---------- 민수: 우체통 앞 → 포차까지 길 따라 걷기 (플레이어가 뒤처지면 기다림) ----------
const KID_PATH = [[0.5, 18.6], [0.5, 3.6], [1.8, 2.3]].map(([x, z]) => new THREE.Vector3(x, 0, z)), KID_STALL = KID_PATH[KID_PATH.length - 1];
let kidWalk = null, kidMoving = false;
function kidGo(path, done) { kidWalk = { path, i: 0, done }; }
function startFollow() {
  if (phase !== 'PROLOGUE' || kidWalk) return;   // 두 번 시작하지 않게
  phase = 'FOLLOW_MINSU'; updateHUD(); say('민수를 따라 포차로 가요', 3);
  kidGo(KID_PATH, () => { kidArrived = true; });
}
function updateKid(dt) {
  kidMoving = false;
  const p = customer.position, face = (x, z) => { const a = Math.atan2(x - p.x, z - p.z); customer.rotation.y += Math.atan2(Math.sin(a - customer.rotation.y), Math.cos(a - customer.rotation.y)) * Math.min(1, dt * 6); };
  if (ui || mode !== 'third') return;
  if (!kidWalk) { if (phase === 'FOLLOW_MINSU' || phase === 'COOKING_TUTORIAL') face(player.position.x, player.position.z); return; }   // 포차 앞에서는 플레이어 쪽을 봄
  const to = kidWalk.path[kidWalk.i], end = kidWalk.path[kidWalk.path.length - 1];
  if (phase === 'FOLLOW_MINSU' && player.position.distanceTo(p) > 6 && player.position.distanceTo(end) > p.distanceTo(end)) { face(player.position.x, player.position.z); return; }   // 뒤처지면 돌아보며 기다림
  const dx = to.x - p.x, dz = to.z - p.z, d = Math.hypot(dx, dz);
  if (d < 0.05) { if (++kidWalk.i >= kidWalk.path.length) { const f = kidWalk.done; kidWalk = null; f?.(); } return; }
  const st = Math.min(d, 2.3 * dt); p.x += dx / d * st; p.z += dz / d * st; kidMoving = true; face(to.x, to.z);
}
function finishTutorial() {   // 튜토리얼 끝: 민수가 첫 붕어빵을 맛보고 답례 → 복순 할머니부터 메인 퀘스트
  if (phase !== 'COOKING_TUTORIAL') return;   // 답례 두 번 방지
  phase = 'MAIN_QUESTS';
  const k = trayF.lastIndexOf('red'); if (k >= 0) { tray.splice(k, 1); trayF.splice(k, 1); trayB.splice(k, 1); renderShelf(); }   // 민수가 첫 붕어빵을 한 입
  money += STORY.kid.reward; sfx.coin(); customer.userData.setExpr?.('happy');
  unlockNext(); updateHUD();
  say(`민수가 답례로 ${won(STORY.kid.reward)}을 줬어요. ${NPC_QUESTS[MAIN_ORDER[0]].name} 머리 위에 !가 떴어요`, 4);
  kidGo([KID_PATH[1], KID_PATH[0], CUST_POS], () => { customer.rotation.y = CUST_ROT; });   // 우체통 앞 원래 자리로
}
const CINE = { R: 16, y: 7.4, lookY: 1.6, N: 72, IN: 1.6, HOLD0: 3.0, ROT: 20, HOLD1: 2.6 };   // 엔딩 카메라: 궤도 반지름·높이, 정면 1.6초 다가가 잠깐 멈춤 → 20초 한 바퀴 → 2.6초 정지
function startEnding() {   // 엔딩: 다시 불이 켜진 포차와 마을을 천천히 둘러본 뒤 완료
  if (phase !== 'ENDING' || cine) return;
  for (const k in keys) keys[k] = false;
  // 궤도 반지름은 한 바퀴 내내 일정(확대·축소 없음). 궤도 바로 옆에 걸리는 물체(집 모서리 등)는 카메라가 지나갈 때만 잠깐 숨겨 관통이 보이지 않게 함
  const tgt = new THREE.Vector3(STALL.x, CINE.lookY, STALL.z), occ = [], rc = new THREE.Raycaster(), near = new Map(), R = CINE.R, k = (CINE.y - CINE.lookY) / R, full = R * Math.hypot(1, k);
  scene.traverse(o => { if (o.isMesh && !o.isInstancedMesh && o.visible && !o.userData.isOutline && !o.userData.contact) occ.push(o); });
  for (let i = 0; i < CINE.N; i++) {
    const a = i / CINE.N * Math.PI * 2; rc.set(tgt, new THREE.Vector3(Math.sin(a), k, Math.cos(a)).normalize()); rc.near = full - 4; rc.far = full + 0.8;   // 카메라 앞 4m·뒤 0.8m
    for (const h of rc.intersectObjects(occ, false)) if (!near.has(h.object)) near.set(h.object, h.point.clone());
  }
  cine = { t: 0, R, y: CINE.y, near, tgt, p0: camera.position.clone(), l0: camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(10).add(camera.position) }; ui = 'cine'; sfx.done();
  say('붕어빵 포차에 다시 불이 켜졌어요. 마을이 다시 따뜻해졌어요!', 7);
}
function endCine() {
  for (const o of cine.near.keys()) o.visible = true;
  cine = null; ui = null; phase = 'COMPLETED'; updateHUD();
  say('모든 이야기를 마쳤어요! 이제 마을 사람들과 즐겁게 지내요', 5);
}
$('d-close').onclick = closeDetail; $('d-giveup').onclick = () => { confirmEl.hidden = false; };
$('c-yes').onclick = giveUp; $('c-no').onclick = () => { confirmEl.hidden = true; };
// 처음부터 다시 시작: 저장을 지우고 새로고침 (돈·레시피·진행 상황 모두 기본값)
const resetEl = $('reset');
function openReset() { if (ui) return; ui = 'reset'; veil.hidden = false; detailEl.hidden = confirmEl.hidden = true; resetEl.hidden = false; for (const k in keys) keys[k] = false; }
function closeReset() { resetEl.hidden = veil.hidden = true; ui = null; }
$('r-yes').onclick = () => { saveReady = false; resetSave(); try { localStorage.removeItem('bungeo-started'); } catch (e) { } location.reload(); };
$('r-no').onclick = closeReset;
veil.addEventListener('mousedown', e => { if (e.target === veil && confirmEl.hidden) closeDetail(); });

// ---------- 레시피북 상점 팝업 (이미지는 assets/ui 그대로, 패널·버튼은 CSS border-image 9-slice) ----------
const SHOP_BG = '';                                          // 배경 이미지 (예: 'assets/bg/winter_street.png'). 비우면 게임 화면이 비침
const SHOP_FONT_URL = 'assets/fonts/NPSfont_extrabold.ttf';  // 상점 폰트 (둥글고 두꺼운 한글 폰트로 교체 가능)
const SHOP_RECIPES = [
  { id: 'pizza', name: '피자맛 레시피북', img: 'assets/ui/book_pizza.png', desc: '짭짤하고 든든한 레시피', price: 1200 },
  { id: 'cream', name: '슈크림맛 레시피북', img: 'assets/ui/book_cream.png', desc: '부드럽고 달콤한 레시피', price: 900 },
  { id: 'choco', name: '초코맛 레시피북', img: 'assets/ui/book_choco.png', desc: '진한 달콤함 레시피', price: 1000 },
];
const ownedRecipes = new Set();
const shopEl = $('shop'), won = n => n.toLocaleString('ko-KR') + '원';
new FontFace('ShopFont', `url("${SHOP_FONT_URL}")`).load().then(f => document.fonts.add(f)).catch(() => {});
if (SHOP_BG) shopEl.style.setProperty('--shop-bg', `url("${SHOP_BG}")`);
const fitShop = () => shopEl.style.setProperty('--s', Math.min(innerWidth / 1448, innerHeight / 1086) * 0.85);
addEventListener('resize', fitShop);
// 탭별 상품. sp = 상점 시안 이미지(assets/ui/shop_sheet.webp)에서 잘라 쓸 영역 [x, y, w, h], z = 확대, f = 색 필터
const SHOP_TABS = {
  cloth: [
    { id: 'earmuff', name: '귀마개', desc: '귀를 따뜻하게', price: 800, sp: [210, 420, 266, 220] },
    { id: 'scarf', name: '목도리', desc: '포근한 겨울 준비', price: 700, sp: [590, 420, 260, 224] },
    { id: 'mitten', name: '장갑', desc: '손끝까지 따뜻하게', price: 600, sp: [968, 426, 266, 210] },
  ],
  wrap: [   // 쇼핑백 그림은 assets/ui/shop_bag_sheet.png 시안에서 잘라 씀
    { id: 'bag', name: '쇼핑백', desc: '정성스런 포장용', price: 500, sp: [74, 116, 162, 150, 'bag'], z: 1.3 },
  ],
  recipe: SHOP_RECIPES,
};
const sheet = new Image(), bagSheet = new Image(), cutCache = {};
function cutout([x, y, w, h, src], tol = 38) {   // 시안 이미지에서 영역을 잘라, 가장자리와 이어진 배경색만 투명하게 만든다
  const key = [x, y, w, h, src].join(), img = src === 'bag' ? bagSheet : sheet; if (cutCache[key]) return cutCache[key];
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d');
  g.drawImage(img, x, y, w, h, 0, 0, w, h);
  const im = g.getImageData(0, 0, w, h), d = im.data, seen = new Uint8Array(w * h), st = [];
  for (let i = 0; i < w; i++) st.push(i, i, (h - 1) * w + i, (h - 1) * w + i);
  for (let j = 0; j < h; j++) st.push(j * w, j * w, j * w + w - 1, j * w + w - 1);
  while (st.length) {
    const sd = st.pop() * 4, p = st.pop(); if (seen[p]) continue;
    const q = p * 4; if (Math.abs(d[q] - d[sd]) + Math.abs(d[q + 1] - d[sd + 1]) + Math.abs(d[q + 2] - d[sd + 2]) > tol) continue;
    seen[p] = 1; d[q + 3] = 0; const px = p % w, s0 = sd / 4;
    if (px > 0) st.push(p - 1, s0); if (px < w - 1) st.push(p + 1, s0); if (p >= w) st.push(p - w, s0); if (p < w * (h - 1)) st.push(p + w, s0);
  }
  g.putImageData(im, 0, 0); return (cutCache[key] = cv.toDataURL());
}
sheet.onload = bagSheet.onload = () => { if (!shopEl.hidden) updateShop(); };
bagSheet.src = 'assets/ui/shop_bag_sheet.png';
sheet.src = 'assets/ui/shop_sheet.webp';
const ownedItems = new Set();   // 옷·포장지 구매 목록
const isOwned = (tab, id) => tab === 'recipe' ? ownedRecipes.has(id) : ownedItems.has(id);
let shopTab = 'recipe';
const shopCards = [0, 1, 2].map(i => {
  const c = document.createElement('div'); c.className = 'sh-card'; c.style.left = [162, 536, 910][i] + 'px';
  c.innerHTML = `<b class="sh-name"></b><div class="sh-art"></div>
    <span class="sh-desc"></span><span class="sh-price"></span><button class="sh-buy"></button>`;
  c.querySelector('.sh-buy').onclick = () => { buyItem(shopTab, SHOP_TABS[shopTab][i].id); };
  $('shop-stage').append(c); return c;
});
for (const t of document.querySelectorAll('.sh-tab')) t.onclick = () => { shopTab = t.dataset.tab; updateShop(); };
function updateShop() {
  for (const t of document.querySelectorAll('.sh-tab')) t.classList.toggle('on', t.dataset.tab === shopTab);
  const list = SHOP_TABS[shopTab], pos = list.length === 1 ? [536] : [162, 536, 910];   // 상품이 하나면 가운데
  shopCards.forEach((c, i) => { c.hidden = i >= list.length; if (!c.hidden) c.style.left = pos[i] + 'px'; });
  list.forEach((r, i) => {
    const c = shopCards[i], own = isOwned(shopTab, r.id), b = c.querySelector('.sh-buy');
    c.querySelector('.sh-name').innerHTML = `<i>❦</i>${r.name}<i>❦</i>`;
    const cut = r.sp ? `<img src="${(r.sp[4] === 'bag' ? bagSheet : sheet).complete ? cutout(r.sp) : ''}" alt="" style="width:${r.sp[2] * (r.z || 1)}px;height:${r.sp[3] * (r.z || 1)}px">` : '';
    c.querySelector('.sh-art').innerHTML = r.img ? `<img src="${r.img}" alt="">` : cut;
    const im = c.querySelector('.sh-art img'); if (r.img && cut) im.onerror = () => { c.querySelector('.sh-art').innerHTML = cut; };   // 그림 파일이 없으면 시안에서 잘라 씀
    c.querySelector('.sh-desc').textContent = r.desc;
    c.querySelector('.sh-price').innerHTML = `<i class="sh-coin"></i>${won(r.price)}`;
    c.classList.toggle('own', own);
    b.disabled = own; b.textContent = own ? '구매완료' : '구매';
  });
}
function buyItem(tab, id) {
  if (tab === 'recipe') return buyRecipe(id);
  const r = SHOP_TABS[tab].find(r => r.id === id);
  if (!r || ownedItems.has(id)) return;
  if (money < r.price) { sfx.no(); say('돈이 부족해요', 1.5); return; }
  money -= r.price; sfx.buy(); ownedItems.add(id); if (tab === 'cloth') player.userData.wear?.(id);   // 산 옷을 바로 입는다
  if (id === 'bag') {   // 쇼핑백: 카운터 오른쪽 소품을 치우고 그 자리에 쇼핑백을 둔다
    bagOn = true; for (const o of village.stallFront || []) if (o) o.visible = false;
    bagStall.visible = true; setTimeout(() => say('노점에서 진열대 붕어빵을 클릭하면 쇼핑백에 담겨요', 4), 2100);
  }
  updateHUD(); updateShop(); say(`${r.name}을(를) 샀어요!`, 2);
}
function buyRecipe(id) {
  const i = SHOP_RECIPES.findIndex(r => r.id === id), r = SHOP_RECIPES[i];
  if (!r || ownedRecipes.has(id)) return;
  if (money < r.price) { sfx.no(); say('돈이 부족해요', 1.5); return; }
  money -= r.price; sfx.buy(); ownedRecipes.add(id); addSauce(id);
  updateHUD(); updateShop(); say(`${r.name}을 샀어요!`, 2);
}
function persist() {
  if (!saveReady) return;
  const qf = {}; for (const id of quests) if (NPC_QUESTS[id].flavor !== undefined) qf[id] = NPC_QUESTS[id].flavor;
  const qb = quests.filter(id => NPC_QUESTS[id].bag);   // 쇼핑백에 담아 달라는 주문
  const qr = Object.fromEntries(quests.filter(id => NPC_QUESTS[id].red).map(id => [id, NPC_QUESTS[id].red]));   // 섞은 주문의 팥붕어빵 개수
  writeSave({ ...saved, money, tray, trayF, trayB, bagQ, bagF, quests, qf, qb, qr, story: storyStep, prog: phase, qs: Object.fromEntries(MAIN_ORDER.map(id => [id, qState[id] === 'DIALOGUE' ? 'AVAILABLE' : qState[id]])), done: doneCount, recipesOwned: [...ownedRecipes], items: [...ownedItems] });
}
(function restoreSave() {
  for (const id of saved.recipesOwned || []) if (SHOP_RECIPES.some(r => r.id === id) && !ownedRecipes.has(id)) { ownedRecipes.add(id); addSauce(id); }
  for (const id of saved.items || []) {
    ownedItems.add(id);
    if (SHOP_TABS.cloth.some(r => r.id === id)) player.userData.wear?.(id);
    if (id === 'bag') { bagOn = true; for (const o of village.stallFront || []) if (o) o.visible = false; bagStall.visible = true; }
  }
  if (bagOn && Array.isArray(saved.bagQ) && saved.bagF?.length === saved.bagQ.length) { bagQ.push(...saved.bagQ); bagF.push(...saved.bagF); }
  for (const id of saved.quests || []) if (!quests.length && (qState[id] === 'IN_PROGRESS' || (!saved.qs && qState[id] === 'AVAILABLE'))) { quests.push(id); qState[id] = 'IN_PROGRESS'; if (saved.qf && id in saved.qf) NPC_QUESTS[id].flavor = saved.qf[id]; NPC_QUESTS[id].bag = !!saved.qb?.includes(id); NPC_QUESTS[id].red = saved.qr?.[id] || 0; }   // 받은 부탁은 진행 중인 한 명만
  for (const id of MAIN_ORDER) if (qState[id] === 'IN_PROGRESS' && !quests.includes(id)) qState[id] = 'AVAILABLE';
  if (phase === 'FOLLOW_MINSU') kidGo(KID_PATH, () => { kidArrived = true; });   // 따라가던 중이면 처음 자리에서 다시 안내
  if (phase === 'COOKING_TUTORIAL') customer.position.copy(KID_STALL);   // 튜토리얼은 포차 앞에서 처음 단계부터
  saveReady = true; renderShelf(); updateHUD();
})();
function openShop() {
  if (ui) return; ui = 'shop'; fitShop();
  shopTab = 'recipe';   // 상점은 레시피 탭부터
  updateShop(); shopEl.hidden = false; }
function closeShop() { shopEl.hidden = true; ui = null; }
$('sh-close').onclick = closeShop;
const shopFront = () => new THREE.Vector3(hC.userData.front[0], 0, hC.userData.front[1]);
function nearShop() { return player.position.distanceTo(shopFront()) < 2.4; }
let shopHint = false;   // 상점 앞에 서 있는 동안 'E를 눌러 상점에 들어가요' 안내를 띄움
function updateShopHint() {
  const on = mode === 'third' && !ui && nearShop();
  if (on && !shopHint) say('E를 눌러 양마을 상점에 들어가요', 9999);
  else if (!on && shopHint && msgT > 0 && $('msg').textContent.includes('상점에 들어가요')) { msgT = 0; $('msg').style.display = 'none'; }
  shopHint = on;
}

function interact() {
  if (ui) return;
  const n = nearNpc();
  if (n && (quests.includes(n.userData.id) || questOpen(n.userData.id))) startTalk(n);
  else if (nearShop()) openShop();
  else if (nearStall()) enterFirst();
  else if (n) startTalk(n);   // 차례가 아닌 주민은 인사만
}

function clickSlot(s) {
  if (s.kind === 'hotteok' && s.state !== 'empty') {   // 호떡: 소 넣은 뒤 클릭=누르기, 굽는 중(뚜껑 열림) 클릭=뒤집기
    if (s.state === 'bean') { setSlotState(s, 'cooking'); sfx.flip(); say('꾹! 뚜껑을 닫아 한쪽 면을 구워요', 1.8); }
    else if (s.state === 'cooking' && s.open) { s.side = 1 - (s.side || 0); sfx.flip(); say('뒤집었어요! 다시 뚜껑을 닫아 반대쪽을 구워요', 1.8); }
    else if (s.state === 'batter') say('팥 통의 숟가락으로 설탕 소를 넣어요', 1.5);
    return;
  }
  if (s.state === 'empty') say('오른쪽 주전자를 끌어다 틀 위에서 반죽을 부어요', 1.5);
  else if (s.state === 'batter') say('팥 통에서 숟가락을 끌어다 반죽 위에 놓아요', 1.5);
  else if (s.state === 'bean') say('주전자로 반죽을 한 번 더 부어 덮어요', 1.5);
}
// 익은 붕어빵 연기: 하얀 연기가 폴폴, 너무 익으면 서서히 검게
const SMOKE = [];
for (let i = 0; i < 60; i++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: flakeTex, transparent: true, depthWrite: false, opacity: 0 })); sp.visible = false; sp.userData = { life: 0, max: 1 }; scene.add(sp); SMOKE.push(sp); }
function emitSmoke(s, dt) {
  const prog = Math.min(1, (s.d[s.side || 0] - 0.15) / 0.85);   // 처음엔 드문드문, 다 익어 갈수록 자주
  s.smokeT = (s.smokeT || 0) + dt; if (s.smokeT < 0.14 + (1 - prog) * 1.4) return; s.smokeT = 0;
  const p = SMOKE.find(q => !q.visible); if (!p) return;
  s.hit.getWorldPosition(p.position); p.position.x += (Math.random() - 0.5) * 0.3; p.position.z += (Math.random() - 0.5) * 0.2; p.position.y += 0.25;
  const dark = Math.min(1, Math.max(0, (s.d[s.side || 0] - 1.12) / 0.5)), c = 0.94 * (1 - dark) + 0.08 * dark; p.material.color.setRGB(c, c, c);
  p.userData.life = 0; p.userData.max = 1.6 + Math.random() * 0.6; p.scale.setScalar(0.12); p.visible = true;
}
// 완성 순간 반짝임: 별 모양 스프라이트 몇 개가 잠깐 반짝이고 사라진다 (굽기 시간·판정과 무관한 연출)
const starTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,240,1)'); gr.addColorStop(0.25, 'rgba(255,236,170,0.8)'); gr.addColorStop(1, 'rgba(255,220,140,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  x.fillStyle = '#fffbe8'; x.beginPath(); for (let i = 0; i < 8; i++) { const r = i % 2 ? 5 : 30, a = i * Math.PI / 4; x.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); } x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const SPARKS = [];
for (let i = 0; i < 16; i++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })); sp.visible = false; sp.userData = { life: 0, max: 1 }; scene.add(sp); SPARKS.push(sp); }
function sparkle(s, n = 3, k = 1) {
  for (let i = 0; i < n; i++) { const p = SPARKS.find(q => !q.visible); if (!p) return;   // 작게 3개만
    s.hit.getWorldPosition(p.position); p.position.x += (Math.random() - 0.5) * 0.3; p.position.z += (Math.random() - 0.5) * 0.2; p.position.y += 0.15 + Math.random() * 0.1;
    p.userData.life = -i * 0.08; p.userData.max = 0.7; p.userData.k = k; p.material.rotation = Math.random() * 3; p.visible = true; }
}
function updateBakeSmoke(dt) {
  for (const p of SPARKS) if (p.visible) {
    const u = p.userData; u.life += dt; if (u.life >= u.max) { p.visible = false; continue; } const t = Math.max(0, u.life) / u.max;
    const k = u.k ?? 1; p.material.opacity = k * Math.sin(t * Math.PI); p.scale.setScalar(k * (0.04 + 0.07 * Math.sin(t * Math.PI))); p.material.rotation += dt * 2; p.position.y += dt * 0.15;
  }
  for (const p of SMOKE) if (p.visible) {
    const u = p.userData; u.life += dt; const t = u.life / u.max; if (t >= 1) { p.visible = false; continue; }
    p.position.y += dt * (0.35 + 0.2 * t); p.position.x += Math.sin(u.life * 3 + p.id) * dt * 0.05; p.scale.setScalar(0.12 + 0.4 * t); p.material.opacity = 0.75 * (1 - t) * Math.min(1, t * 6);
  }
}
// 1인칭: 마우스에 따라 화면이 살짝 움직이고, 주전자·숟가락·구운 붕어빵이 마우스를 따라온다
function updateFirstPerson(dt) {
  updateBakeSmoke(dt);
  const k = 1 - Math.pow(0.002, dt);
  if (mode === 'first') { lookX += (-mouse.x * 0.35 - lookX) * k; lookY += (mouse.y * 0.2 - lookY) * k; }
  // 주전자
  let pouring = false, tx = KETTLE_HOME.x, ty = KETTLE_HOME.y, tz = KETTLE_HOME.z;
  if (mode === 'first' && kettleDrag) { const p = cursorOnPlane(0.2); if (p) { mold.worldToLocal(tmpV.copy(p)); tx = tmpV.x - 0.5; ty = 0.42; tz = tmpV.z; } }
  pitcher.position.x += (tx - pitcher.position.x) * k; pitcher.position.y += (ty - pitcher.position.y) * k; pitcher.position.z += (tz - pitcher.position.z) * k;
  pitcher.updateMatrixWorld(true);
  if (kettleDrag) {
    turn.worldToLocal(spoutTip.getWorldPosition(tmpV));
    let best = null, bd = 0.28; for (const s of slots) { const dd = Math.hypot(s.x - tmpV.x, s.z - tmpV.z); if (dd < bd) { bd = dd; best = s; } }
    if (best && best.open && (best.state === 'empty' || (best.state === 'bean' && best.kind !== 'hotteok'))) {   // 빈 틀엔 첫 반죽, 팥 올린 틀엔 덮는 반죽 (호떡은 한 번만)
      const second = best.state === 'bean';
      pouring = true; best.fill = Math.min(1, (best.fill || 0) + dt * 0.9);
      if (!best.pour) {
        if (!second) best.kind = menu; sfx.pour();   // 첫 반죽을 부을 때 지금 메뉴(붕어빵/호떡)로 정해진다
        const g = new THREE.Group(), pm = makePourMat(best.kind !== 'hotteok'), bm = new THREE.Mesh(best.kind === 'hotteok' ? hotDough : batterShape, pm); { const bw = best.kind === 'hotteok' ? 0.92 : 1; bm.scale.set(bw, second ? 1.15 : 1, bw); } g.add(bm); g.position.set(best.x, second ? 0.165 : 0.155, best.z); g.rotation.y = best.rot; fishTurn.add(g); best.pour = g; best.pourU = pm.userData.u;
        best.pourU.uC.value.set(-0.08, 0);   // 틀 몸통 가운데부터 퍼진다
      }
      best.pourU.uR.value = 0.03 + 0.5 * best.fill; best.pourU.uT.value = clock.elapsedTime;
      best.pour.scale.y = 0.35 + 0.65 * best.fill;   // 퍼지면서 높이도 서서히 차오름
      if (best.fill >= 1) setSlotState(best, second ? 'ready' : 'batter');
    }
  }
  if (pouring) {   // 주둥이에서 틀로 떨어지는 반죽 줄기
    spoutTip.getWorldPosition(tipW); const ty = turn.getWorldPosition(tmpV).y + 0.2, L = Math.max(0.02, tipW.y - ty), w = 1 + 0.25 * Math.sin(clock.elapsedTime * 30);
    stream.position.set(tipW.x, ty + L / 2, tipW.z); stream.scale.set(w, L, w); stream.visible = true;
  } else stream.visible = false;
  const tilt = pouring ? -0.85 : kettleDrag ? -0.2 : 0;
  pitcher.rotation.z += (tilt - pitcher.rotation.z) * k;
  for (const s of slots) { s.ang += ((s.open ? LID_OPEN : 0) - s.ang) * k; s.lid.quaternion.setFromAxisAngle(s.hAxis, s.ang); }   // 뚜껑 여닫기
  // 숟가락
  updateCakes(dt, k);
  if (spoonDrag) { const p = cursorOnPlane(0.3); if (p) { mold.worldToLocal(tmpV.copy(p)); activeSpoon.position.set(tmpV.x, tmpV.y + 0.12, tmpV.z); } }
  // 구운 붕어빵 들고 있기
  if (carrySlot && carrySlot.group) { const p = cursorOnPlane(0.3); if (p) { turn.worldToLocal(tmpV.copy(p)); carrySlot.group.position.x = tmpV.x; carrySlot.group.position.z = tmpV.z; } }
}
function takeOutCake(c) {   // 완성(또는 탄) 호떡 → 진열대 (붕어빵을 팔던 흐름 그대로)
  if (c?.state === 'burst') { removeCake(c); sfx.burnt(); say('터진 호떡은 버렸어요', 1.4); return; }
  if (!c || (c.state !== 'cooked' && c.state !== 'burned')) return;
  const q = c.state === 'burned' ? 0 : (quality(c.d[0]) + quality(c.d[1])) / 2 * (c.pressOk ? 1 : 0.85), f = 'hotteok';
  tray.push(q); trayF.push(f); trayB.push([c.d[0], c.d[1]]); tutOut.hot++;
  removeCake(c);
  const raw = (c.d[0] + c.d[1]) / 2 < 1.0;   // 덜 익은 쪽인지 탄 쪽인지
  if (q > 0.25 || raw) sfx.take(); else sfx.burnt();
  const word = q > 0.85 ? '👍 완벽!' : q > 0.55 ? '괜찮아요' : raw ? (q > 0.25 ? '조금 덜 익었어요' : '설익었어요…') : (q > 0.25 ? '조금 탔어요' : '숯덩이…');
  say(`${snackName(f)} 꺼냄 — ${word}`, 1.5); updateHUD();
}

function quality(d) { return Math.max(0, 1 - Math.abs(d - 1.0) / 0.7); }
const slotQ = s => s.kind === 'hotteok' ? (quality(s.d[0]) + quality(s.d[1])) / 2 : fishQ(s.d[0]);   // 붕어빵은 굽기 바 기준
function takeOut(s) {
  if (s.state !== 'cooking') return;
  const q = slotQ(s);
  const f = s.kind === 'hotteok' ? 'hotteok' : s.flavor || 'red';
  tray.push(q); trayF.push(f); trayB.push([s.d[0], s.d[1]]); if (f !== 'hotteok') tutOut.fish++;
  setSlotState(s, 'empty');
  if (q > 0.25) sfx.take(); else sfx.burnt();
  const word = q > 0.85 ? '👍 완벽!' : q > 0.55 ? '괜찮아요' : q > 0.25 ? '설익었거나 탔어요' : '숯덩이…';
  say(`${snackName(f)} 꺼냄 — ${word}`, 1.5); updateHUD();
}

// ---------- 루프 ----------
const clock = new THREE.Clock();
const camTarget = new THREE.Vector3();
const FP_POS = stallPoint(0, 2.75, -2.2), FP_LOOK = stallPoint(0, 1.0, -0.2);   // 더 넓고 내려다보는 시점(불판 + 아래 팥 그릇 + 오른쪽 주전자)
const sellerFloor = stallPoint(0, 0, -1.94);
const returnSpot = new THREE.Vector3();
const desired = new THREE.Vector3();
// 자동 저사양 모드: 켠 뒤 2~6초 동안 실제 프레임 속도를 재서 초당 40장이 안 되면 후처리(음영·번짐·가장자리 다듬기)를 끄고 해상도·그림자를 낮춤
const perf = { t0: performance.now(), last: performance.now(), n: 0, done: false };
function perfCheck() {
  const now = performance.now(), el = now - perf.t0, gap = now - perf.last; perf.last = now;
  if (perf.done || el < 2000 || document.hidden || gap > 500) return;   // 처음 2초(로딩)·탭이 가려진 동안·멈칫한 순간은 빼고 잼
  if (++perf.n && el < 6000) return;
  perf.done = true; const fps = perf.n / ((el - 2000) / 1000);
  if (fps >= 40 && !location.search.includes('lowgfx')) return;   // 주소 뒤에 ?lowgfx면 항상 저사양
  USE_BLOOM = false; renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.type = THREE.PCFShadowMap; sun.shadow.mapSize.set(512, 512); sun.shadow.map?.dispose(); sun.shadow.map = null;
  console.info(`저사양 모드 켜짐 (측정 ${fps.toFixed(1)}fps)`);
}

setHelp(); updateHUD();
function tick() {
  const dt = Math.min(clock.getDelta(), 0.05); perfCheck();
  let moving = false;

  skyGroup.position.copy(camera.position);
  for (const [g, k] of BG_PARALLAX) g.position.set(camera.position.x * k, 0, camera.position.z * k);   // 산·숲 약한 parallax
  updateSmoke(dt, clock.elapsedTime);
  // 눈
  const p = snowGeo.attributes.position;
  for (let i = 0; i < SN; i++) {
    p.array[i * 3 + 1] -= sv[i] * dt;
    p.array[i * 3] += Math.sin(clock.elapsedTime + i) * 0.15 * dt;
    if (p.array[i * 3 + 1] < 0) p.array[i * 3 + 1] = 25;
  }
  p.needsUpdate = true;

  if (talk) { camera.position.copy(talk.pos); camera.lookAt(talk.look); }
  else if (cine) {   // 엔딩: 포차를 중심으로 마을을 천천히 한 바퀴
    cine.t += dt; const { IN, HOLD0, ROT, HOLD1 } = CINE, t = cine.t;
    const u = Math.min(1, Math.max(0, (t - HOLD0) / ROT)), e = 0.5 - 0.5 * Math.cos(Math.PI * u);   // Ease In/Out (사인)
    const a = -e * Math.PI * 2;   // 위에서 볼 때 시계 방향
    const pos = new THREE.Vector3(STALL.x + Math.sin(a) * cine.R, cine.y, STALL.z + Math.cos(a) * cine.R), look = cine.tgt.clone(); ui = 'cine';   // 연출 내내 입력 잠금
    if (t < IN) { const b = THREE.MathUtils.smootherstep(t / IN, 0, 1); pos.lerpVectors(cine.p0, pos, b); look.lerpVectors(cine.l0, look, b); }   // 지금 카메라에서 포차 정면 구도로 부드럽게
    camera.position.copy(pos); camera.lookAt(look);
    for (const [o, pt] of cine.near) o.visible = pos.distanceTo(pt) > 4.5;
    if (t > HOLD0 + ROT + HOLD1) endCine();
  }
  else if (mode === 'third') {
    let mx = 0, mz = 0;
    if (keys['w'] || keys['arrowup']) mz -= 1; if (keys['s'] || keys['arrowdown']) mz += 1;
    if (keys['a'] || keys['arrowleft']) mx -= 1; if (keys['d'] || keys['arrowright']) mx += 1;
    if (ui) mx = mz = 0;
    const pv = player.userData.vel ||= { x: 0, z: 0 }; let tx = 0, tz = 0;   // 목표 속도 (5)
    if (mx || mz) {
      const len = Math.hypot(mx, mz); mx /= len; mz /= len;
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      const vx = mx * cos + mz * sin, vz = -mx * sin + mz * cos;
      tx = vx * 5; tz = vz * 5;
      player.rotation.y = Math.atan2(vx, vz);
    }
    const ek = 1 - Math.exp(-dt / 0.07); pv.x += (tx - pv.x) * ek; pv.z += (tz - pv.z) * ek;   // 출발·정지 약 0.2초에 걸쳐 부드럽게
    player.position.x += pv.x * dt; player.position.z += pv.z * dt;
    if (Math.hypot(pv.x, pv.z) > 0.25) moving = true;
    // 충돌(카운터, 맵 경계)
    const pp = player.position;
    const dxCart = pp.x - STALL.x, dzCart = pp.z - STALL.z;
    const gapX = 2.9 - Math.abs(dxCart), gapZ = 1.4 - Math.abs(dzCart);
    if (gapX > 0 && gapZ > 0) {
      if (gapX < gapZ) pp.x = STALL.x + (dxCart >= 0 ? 2.9 : -2.9);
      else pp.z = STALL.z + (dzCart >= 0 ? 1.4 : -1.4);
    }
    const r = Math.hypot(pp.x, pp.z); if (r > 34) { pp.x *= 34 / r; pp.z *= 34 / r; }
    for (const c of COLLIDERS) { const dx = pp.x - c.x, dz = pp.z - c.z, dd = Math.hypot(dx, dz); if (dd < c.r) { pp.x = c.x + dx / dd * c.r; pp.z = c.z + dz / dd * c.r; } }
    // 카메라 (줌: camDist가 목표값을 부드럽게 따라가고, 멀리 볼수록 안개도 늘려서 먼 곳이 하얗게 안 날아감)
    camDist += (camDistTarget - camDist) * (1 - Math.pow(0.002, dt));
    scene.fog.near = 45 + Math.max(0, camDist - 13) * 4.4; scene.fog.far = 300 + Math.max(0, camDist - 13) * 22;
    desired.set(pp.x + Math.sin(yaw) * Math.cos(pitch) * camDist, pp.y + 1 + Math.sin(pitch) * camDist, pp.z + Math.cos(yaw) * Math.cos(pitch) * camDist);
    camera.position.lerp(desired, 1 - Math.pow(0.0005, dt));
    camTarget.set(pp.x, 1.2, pp.z); camera.lookAt(camTarget);
    if (msgT === 0) $('msg').style.display = 'none';
  } else {
    camera.position.set(FP_POS.x - lookX * 0.3, FP_POS.y, FP_POS.z);
    camera.lookAt(FP_LOOK.x + lookX, FP_LOOK.y + lookY, FP_LOOK.z);
    hoverSlot = pointedSlot();
  }
  { const fov = mode === 'third' && !talk ? 35 : 60; if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); } }   // 3인칭 걷기만 좁은 시야각, 1인칭 굽기·대화는 60

  // 굽기: 뚜껑이 닫혀 있는 동안에만 익는다(안 덮으면 타지 않음). 다 익으면 하얀 연기, 더 익히면 서서히 검은 연기
  let anyBake = false;
  for (const s of slots) {
    const baking = menu === 'fish' && !s.open && (s.state === 'ready' || s.state === 'cooking');
    if (baking) { anyBake = true; const k = s.kind === 'hotteok' ? s.side || 0 : 0, was = s.d[k]; if (s.kind === 'hotteok') s.d[k] += dt / 4; else s.d[0] = s.d[1] = s.d[0] + dt / 6; if (s.kind === 'hotteok' && was < 1 && s.d[k] >= 1) sparkle(s); }   // 붕어빵은 아래 황금 시간 반짝임으로 대신   // 호떡은 아래 면만 익음 / 딱 알맞게 익은 순간 반짝
    if (s.state === 'ready' && s.group) { const c0 = cookColor(0), c = cookColor(s.d[0]); const m = s.group.children[0].material; c.set(c.r / c0.r, c.g / c0.g, c.b / c0.b); m.color.copy(batterMaterial.color).multiply(c); m.emissive.copy(batterMaterial.emissive).multiply(c); }   // 반죽 색에서 시작해 같은 비율로 구운 색으로
    if (s.state === 'cooking') {
      const hot = s.kind === 'hotteok', f = s.group, ud = f.userData; f.position.y = s.carry ? 0.6 : hot ? 0.2 : 0.18;   // 붕어빵 두 쪽 이음새는 틀 테두리 안에 들어가 가려지게 f.rotation.x = hot ? (s.side || 0) * Math.PI : 0; f.visible = hot || s.carry || s.ang > 0.35;   // 뚜껑을 닫으면 틀 안에 든 붕어빵은 안 보임 (뚜껑을 뚫고 튀어나오던 문제)
      setBake(ud.top, s.d[0]); setBake(ud.bot, s.d[1]);
    }
    if (baking && s.d[s.side || 0] > 0.15) emitSmoke(s, dt);
    if (mode === 'first' && menu === 'fish' && s.kind !== 'hotteok' && !s.carry && (s.state === 'ready' || s.state === 'cooking') && s.d[0] >= FISH_DONE && s.d[0] <= BAR_MAX * BAR_Z[1]) { const w = Math.sin(Math.PI * (s.d[0] - FISH_DONE) / (BAR_MAX * BAR_Z[1] - FISH_DONE)); if ((s.spT = (s.spT || 0) + dt) > 0.3 + (1 - w) * 0.6) { s.spT = 0; sparkle(s, 1, 0.25 + 0.75 * w); } }   // 노란 칸(황금 시간) 동안 반짝: 들어설 때 서서히 커지고, 가운데서 가장 밝고, 끝으로 갈수록 서서히 줄어듦
    if (s.bar) { const on = mode === 'first' && s.kind !== 'hotteok' && !s.carry && (s.state === 'ready' || s.state === 'cooking') && s.d[0] > 0; s.bar.visible = on; if (on) { s.bar.parent.getWorldQuaternion(_bq); s.bar.quaternion.copy(_bq.invert()).multiply(camera.quaternion); s.bar.userData.mk.position.x = BAR_W * (BAR_X[0] - 0.5 + (BAR_X[1] - BAR_X[0]) * barT(s.d[0])); } }
  }
  sfx.sizzle(mode === 'first' && (menu === 'fish' ? anyBake : cakes.some(c => onGrill(c) && c.state !== 'burned')) ? 1 : 0);
  if (mode === 'first') { ray.setFromCamera(mouse, camera); hoverTool = !down && ray.intersectObjects(menu === 'fish' ? [pitcherHit, trayHit, ...SAUCE_HITS, ...lids] : [pressHit, doughHit, sugarHit], false).length > 0; }
  setCursor(down || dragging ? 'closed' : (mode === 'first' && (hoverSlot || hoverTool)) ? 'point' : 'arrow');

  // 텍스트/주문
  updateShopHint();
  if (msgT > 0) { msgT -= dt; if (msgT <= 0) { msgT = 0; $('msg').style.display = 'none'; } }
  for (const k in questCool) if (questCool[k] > 0) questCool[k] -= dt;
  if (mode === 'third') warm.intensity = 14;
  updateFirstPerson(dt);
  { const carry = bagOn && bagQ.length > 0; bagHand.visible = carry && mode === 'third'; bagStall.visible = bagOn && !(carry && mode === 'third'); }   // 담으면 들고 나간다
  updateKid(dt); tutTick(); if (phase === 'COOKING_TUTORIAL') updateTut();
  if (kidArrived && phase === 'FOLLOW_MINSU' && mode === 'third' && !ui && player.position.distanceTo(customer.position) < 4) {   // 포차에 같이 도착 → 민수가 들어가는 법을 알려 줌
    kidArrived = false; phase = 'COOKING_TUTORIAL'; tutStep = 0; kidArrive = true; updateHUD(); startTalk(customer); }

  village.update(dt, clock.elapsedTime, player, moving);
  player.userData.update(dt, clock.elapsedTime, moving); updateWalkers(dt); for (const n of NPC_LIST) n.userData.update(dt, clock.elapsedTime, walking(n));
  camera.updateMatrixWorld(); updateBubble();   // 이번 프레임 카메라로 투영 → 시점을 돌려도 말풍선이 밀리지 않고 머리 위에 붙어 있음
  if (USE_BLOOM) { cavityPass.uniforms.tDepth.value = composer.readBuffer.depthTexture; cavityPass.uniforms.proj.value = renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360)); cavityPass.uniforms.res.value.set(renderer.domElement.width, renderer.domElement.height); composer.render(); } else renderer.render(scene, camera);
  requestAnimationFrame(tick);
}
tick();
sfx.autoStart(); addEventListener('pointerdown', () => sfx.init(), true);   // 타이틀 화면부터 배경음악 (exe는 바로, 브라우저는 타이틀을 처음 클릭할 때 시작)
ui = 'title';   // 처음엔 타이틀 화면: '게임 시작'을 눌러야 움직이고 안내가 뜬다
const startGame = () => { $('title').hidden = true; ui = null; try { localStorage.setItem('bungeo-started', '1'); } catch (e) { } if (phase !== 'COOKING_TUTORIAL') say('WASD로 이동해서 NPC 앞에서 E를 눌러 말을 걸어보자', 6); };   // 튜토리얼 중엔 위 민수 안내창만
$('ti-start').onclick = () => { const T = $('title'); if (T.classList.contains('out')) return; sfx.click(); $('ti-start').classList.add('press'); setTimeout(() => T.classList.add('out'), 140); setTimeout(() => { startGame(); T.classList.remove('out'); }, 860); };   // 눌림 → 페이드아웃 → 게임
try { if (localStorage.getItem('bungeo-started')) startGame(); } catch (e) { }   // 타이틀은 완전 초기화(Esc) 뒤 첫 시작에만. 새로고침·창을 다시 열어도 바로 게임
