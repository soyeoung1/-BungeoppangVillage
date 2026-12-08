// 마을 소품: Kenney Holiday Kit(CC0) 모델을 불러와 토온 셰이딩 + 외곽선으로 마을 톤에 맞춰 배치한다.
// 배치는 마을배치도.html 기준. 모델 로드에 실패하면 코드로 만든 간단한 물체로 대체해서 게임이 멈추지 않는다.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

// 건물(cabin-*)은 main.js의 cabinHouse에서 따로 조립한다. 여기서는 울타리(cabin-fence)만 사용.
export const KIT_NAMES = [
  'tree', 'tree-snow-a', 'tree-snow-b', 'tree-snow-c', 'tree-decorated', 'tree-decorated-snow',
  'snowman', 'snowman-hat', 'snow-pile', 'snow-flat', 'snow-flat-large', 'snow-bunker', 'snowflake-a', 'snowflake-b', 'snowflake-c',
  'present-a-cube', 'present-a-rectangle', 'present-a-round', 'present-b-cube', 'present-b-rectangle', 'present-b-round',
  'candy-cane-green', 'candy-cane-red', 'gingerbread-man', 'gingerbread-woman', 'nutcracker', 'reindeer', 'wreath', 'wreath-decorated',
  'sock-green', 'sock-green-cane', 'sock-red', 'sock-red-cane', 'lights-colored', 'lights-green', 'lights-red', 'festivus-pole',
  'hanukkah-dreidel', 'hanukkah-menorah', 'hanukkah-menorah-candles', 'kwanzaa-kikombe', 'kwanzaa-kinara', 'kwanzaa-kinara-alternative',
  'sled', 'sled-long', 'rocks-small', 'rocks-medium', 'rocks-large',
  'lantern', 'lantern-hanging', 'bench', 'bench-short', 'cabin-fence', 'floor-stone', 'floor-wood', 'floor-wood-snow',
  'train-locomotive', 'train-tender', 'train-wagon', 'train-wagon-short', 'train-wagon-flat', 'train-wagon-flat-short', 'train-wagon-logs',
  'trainset-rail-straight', 'trainset-rail-bend', 'trainset-rail-corner', 'trainset-rail-detailed-straight', 'trainset-rail-detailed-bend', 'trainset-rail-detailed-corner',
];

// Kenney Platformer Kit / Tower Defense Kit (CC0): 눈 단(지형 턱)·전나무·바위·표지판·울타리·통. 키트별 colormap 1장 → 재질 1개 공유
export const KENNEY = {
  'pf:block-snow-large': 'platformer/block-snow-large', 'pf:block-snow-low-large': 'platformer/block-snow-low-large',
  'pf:tree-pine-snow': 'platformer/tree-pine-snow', 'pf:tree-pine-snow-small': 'platformer/tree-pine-snow-small',
  'pf:sign': 'platformer/sign', 'pf:fence-straight': 'platformer/fence-straight', 'pf:rocks': 'platformer/rocks', 'pf:barrel': 'platformer/barrel', 'pf:crate': 'platformer/crate',
  'td:snow-detail-rocks-large': 'tower/snow-detail-rocks-large', 'td:snow-detail-tree-large': 'tower/snow-detail-tree-large',
};

export async function buildVillage(ctx) {
  const { THREE, scene, mat, toonGrad, rng, R, PLAZA, HOUSES, COLLIDERS, ROADPTS, PATHS, glow } = ctx, STREAMPTS = ctx.STREAMPTS || [];
  const loadingEl = document.getElementById('loading');

  // ───────── ① 불러오기: 한 번만 읽고 clone/인스턴싱으로 재사용 ─────────
  const kit = {}, failed = [];
  const loader = new GLTFLoader();
  const TINT = new THREE.Color(0xfff0e4);                                   // 마을의 푸른 밤 톤에 맞춘 약한 색 보정
  const kitMat = {};                                                        // Kenney 키트: 키트당 재질 1개
  const SMOOTH = /^(snowman|snow-pile|snow-flat|snow-bunker|pf:rocks|td:snow-detail-rocks)/, MUTED = /^(cabin-fence|bench)/;
  function prepare(root, name) {
    root.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(root), c = bb.getCenter(new THREE.Vector3());
    const wrap = new THREE.Group(); wrap.add(root);
    root.position.x -= c.x; root.position.z -= c.z; if (!name.includes('hanging')) root.position.y -= bb.min.y;
    wrap.traverse(o => {
      if (!o.isMesh) return;
      const old = o.material, map = old.map;
      if (map) { map.magFilter = THREE.NearestFilter; map.minFilter = THREE.NearestFilter; map.generateMipmaps = false; map.needsUpdate = true; }
      const col = old.color ? old.color.clone().multiply(TINT) : TINT.clone();     // 텍스처 없는 모델은 재질 색 그대로
      const kk = name.slice(0, 3);
      if (SMOOTH.test(name)) o.geometry = toCreasedNormals(o.geometry, Math.PI / 4);   // 둥근 면은 부드럽게, 45° 넘는 모서리는 유지
      if (map && (kk === 'pf:' || kk === 'td:')) { o.material = kitMat[kk] ||= new THREE.MeshToonMaterial({ map, gradientMap: toonGrad, color: TINT, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.1 }); o.castShadow = o.receiveShadow = true; o.userData.noOutline = true; return; }
      o.material = new THREE.MeshToonMaterial(map ? { map, gradientMap: toonGrad, color: TINT, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.1 } : { gradientMap: toonGrad, color: col, emissive: col, emissiveIntensity: 0.08 });
      if (MUTED.test(name)) o.material.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114))), 0.45);'); };   // 주황 나무색 채도 낮춤
      o.castShadow = true; o.receiveShadow = true; o.userData.noOutline = true;
    });
    return wrap;
  }
  let done = 0;
  const ALL = [...KIT_NAMES.map(n => [n, `assets/holiday/${n}.glb`]), ...Object.entries(KENNEY).map(([n, f]) => [n, `assets/kenney/${f}.glb`])];
  await Promise.all(ALL.map(async ([n, url]) => {
    try { kit[n] = prepare((await loader.loadAsync(url)).scene, n); }
    catch (e) { failed.push(n); }
    if (loadingEl) loadingEl.textContent = `마을 불러오는 중... ${Math.round(++done / ALL.length * 100)}%`;
  }));
  if (failed.length) console.warn('[village] 로드 실패 → 코드 물체로 대체:', failed.join(', '));
  if (loadingEl) loadingEl.style.display = 'none';
  const has = n => !!kit[n];

  // 외곽선: 같은 모델을 살짝 키운 뒤 뒤집어 그린다 (플랫 셰이딩 모델은 법선 확장 방식이 갈라져서 '확대' 방식 사용)
  // 두께는 코드로 만든 건물(main.js addOutlines)과 같은 월드 0.015로 통일: 모델 중심에서 바깥으로 0.015/배율 만큼 밀어냄 (크기·배율과 무관하게 같은 굵기)
  const OUT_T = 0.015, outCache = new Map();
  const kitOutlineMat = geo => {
    if (outCache.has(geo.uuid)) return outCache.get(geo.uuid);
    if (!geo.boundingBox) geo.computeBoundingBox();
    const c = geo.boundingBox.getCenter(new THREE.Vector3()), m = new THREE.MeshBasicMaterial({ color: 0x6a4a48, side: THREE.BackSide });
    m.onBeforeCompile = sh => {
      sh.uniforms.uC = { value: c }; sh.uniforms.uT = { value: OUT_T };
      sh.vertexShader = 'uniform vec3 uC; uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        `#ifdef USE_INSTANCING
        float sc = length((modelMatrix * instanceMatrix)[0].xyz);
        #else
        float sc = length(modelMatrix[0].xyz);
        #endif
        vec3 dd = position - uC; vec3 transformed = position + (length(dd) > 1e-5 ? normalize(dd) : vec3(0.0)) * (uT / sc);`);
    };
    m.customProgramCacheKey = () => 'kitOutline2';
    outCache.set(geo.uuid, m); return m;
  };
  function addKitOutline(root) {
    const list = []; root.traverse(o => { if (o.isMesh && !o.userData.isOutline) list.push(o); });
    for (const m of list) { const o = new THREE.Mesh(m.geometry, kitOutlineMat(m.geometry)); o.userData.isOutline = o.userData.noOutline = true; m.add(o); }
  }

  // 모델 한 개 놓기 (크기 ±15%, 회전, 살짝 기울임 랜덤)
  const sway = [];
  const GROUND_R = [[/^present/, 0.22], [/^candy-cane/, 0.1], [/^sled/, 0.3], [/^(gingerbread|nutcracker|reindeer)/, 0.18]];
  function prop(name, x, z, o = {}) {
    if (!has(name)) return null;
    const g = kit[name].clone(true), s = (o.s ?? 1) * (o.fixed ? 1 : R(0.88, 1.14)), tilt = o.fixed ? 0 : R(-0.035, 0.035);
    g.scale.setScalar(s); g.position.set(x, o.y ?? 0, z); g.rotation.set(tilt, o.rot ?? R(0, Math.PI * 2), tilt * 0.7);
    const NO_OUTLINE = /^(tree|bench|snowman|snow-|reindeer|lantern|candy-cane)/;   // 나무·벤치·눈사람·눈더미는 외곽선 없이 배경과 어우러지게
    scene.add(g); if (o.out !== false && !NO_OUTLINE.test(name)) addKitOutline(g);
    const gr = o.collide == null && !o.y && GROUND_R.find(([re]) => re.test(name));   // 바닥에 놓인 소품은 기본 충돌 → 캐릭터가 파고들지 않음
    if (o.collide || gr) COLLIDERS.push({ x, z, r: (o.collide || gr[1]) * s });
    if (o.sway) sway.push({ g, ph: R(0, 6), amp: o.sway });
    return g;
  }
  // 인스턴싱: 같은 모델 수백 개를 draw call 몇 번으로
  function instanced(name, list, out = false) {
    if (!has(name)) return null;
    const src = kit[name]; src.updateMatrixWorld(true); const inv = src.matrixWorld.clone().invert(), grp = new THREE.Group(), tmp = new THREE.Matrix4();
    src.traverse(m => {
      if (!m.isMesh || m.userData.isOutline) return;
      const rel = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld), im = new THREE.InstancedMesh(m.geometry, m.material, list.length);
      list.forEach((t, i) => im.setMatrixAt(i, tmp.multiplyMatrices(t, rel)));
      im.instanceMatrix.needsUpdate = true; im.userData.noOutline = true; im.castShadow = false; im.frustumCulled = false; grp.add(im);
      if (out) { const om = new THREE.InstancedMesh(m.geometry, kitOutlineMat(m.geometry), list.length); om.instanceMatrix = im.instanceMatrix; om.userData.noOutline = true; om.frustumCulled = false; grp.add(om); }
    });
    scene.add(grp); return grp;
  }
  const xf = (x, z, s, rot = 0, y = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rot, 0)), new THREE.Vector3(s, s, s));

  // 코드로 만든 대체 물체 (모델이 없을 때)
  const fallbackTree = (x, z, s) => { const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(s * 1.2); scene.add(g);
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 0.8, 8), mat(0x6b4a2b)); t.position.y = 0.4; g.add(t);
    for (let i = 0; i < 3; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(1.0 - i * 0.25, 1.3, 9), mat(0x2f6b4a)); c.position.y = 1.3 + i * 0.8; g.add(c);
      const sn = new THREE.Mesh(new THREE.ConeGeometry(0.85 - i * 0.22, 0.9, 9), mat(0xf4f8ff)); sn.position.y = 1.55 + i * 0.8; g.add(sn); } g.traverse(o => { if (o.isMesh) o.userData.noOutline = true; }); return g; };

  // 공통 판정
  const KEEP = [[0, 1, 10.5], [ctx.STALL.x, ctx.STALL.z, 8], [0, 29.5, 6.5], [0, 24, 5.5], [3.4, 13, 1], [-3, 19, 1]];
  const dPath = (x, z) => { let d = 1e9; for (const p of ROADPTS) { const e = Math.hypot(x - p[0], z - p[1]); if (e < d) d = e; } return d; };
  const dStream = (x, z) => { let d = 1e9; for (const p of STREAMPTS) { const e = Math.hypot(x - p[0], z - p[1]); if (e < d) d = e; } return d; };
  const nearHouse = (x, z, r) => HOUSES.some(h => Math.hypot(h.x - x, h.z - z) < r);
  const inKeep = (x, z) => KEEP.some(k => Math.hypot(x - k[0], z - k[1]) < k[2]);
  const TERR = [];                                                          // 눈 단(지형 턱) 자리: 나무가 파묻히지 않게 피함
  const onTerr = (x, z, m = 1.2) => TERR.some(t => Math.hypot(x - t.x, z - t.z) < t.r + m);
  const free = (x, z, pathD = 3.4, houseD = 6.5) => dPath(x, z) > pathD && dStream(x, z) > 3.2 && !nearHouse(x, z, houseD) && !inKeep(x, z) && !onTerr(x, z);
  const xfs = (x, y, z, sx, sy, sz, rot = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rot, 0)), new THREE.Vector3(sx, sy, sz));

  // ───────── ① 눈 단: Platformer block-snow(흰 눈 윗면 + 갈색 흙 옆면)로 마을 둘레를 낮은 턱으로 감싼다 (걷는 곳은 평지 그대로) ─────────
  {
    const big = [], low = [], top = {}, onTop = (k, m) => (top[k] ||= []).push(m);
    // 네모 눈 단은 그리지 않음: 자리(TERR)만 남겨 다른 소품 배치(rng)가 그대로 유지되게 하고, 그 자리에 큰 나무만 바닥에 세움
    const add = (x, z, w) => { TERR.push({ x, z, r: w * 0.5 }); };
    const bigTree = (k, x, z, s) => { onTop(k, xf(x, z, s, rng() * 6, 0)); COLLIDERS.push({ x, z, r: 0.45 * s / 2.6 }); };
    for (let i = 0, N = 30; i < N; i++) {                          // 바깥 둘레 (입구(남쪽)만 비움)
      const a = i / N * Math.PI * 2 + 0.05; if (Math.abs(Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2))) < 0.36) continue;
      const r = 25.5 + R(-0.8, 1.2), x = Math.cos(a) * r, z = Math.sin(a) * r, w = R(5.2, 6.0); R(1.0, 1.5); add(x, z, w);
      const k = rng();
      if (k < 0.5) { const tx = x + R(-1.2, 1.2) * 0.3, tz = z + R(-1.2, 1.2) * 0.3, s = R(2.3, 3.1); if (k < 0.3) bigTree('pf:tree-pine-snow', tx, tz, s * 1.5); else rng(); }
      else if (k < 0.65) { R(-1, 1); R(-1, 1); R(2.2, 3); rng(); }
      else if (k < 0.8) { const tx = x + R(-1, 1) * 0.3, tz = z + R(-1, 1) * 0.3, s = R(3.5, 4.5); bigTree('td:snow-detail-tree-large', tx, tz, s); }
    }
    for (const [x, z] of [[-2.7, -20], [2.7, -20], [-2.7, -25.2], [2.7, -25.2]]) add(x, z, 5.4);   // 북쪽 언덕 자리 (단은 없앰)
    for (const [k, list] of Object.entries(top)) instanced(k, list);
    // 광장 뒤 정면: 표지판 · 울타리 · 큰 전나무 (바닥에)
    prop('pf:sign', 2.4, -20.6, { s: 3, rot: 0.25, fixed: true });
    for (const x of [-4.6, -2.8, 2.8, 4.6]) prop('pf:fence-straight', x, -17.75, { s: 1.8, rot: 0, fixed: true, out: false });
    prop('pf:tree-pine-snow', -4.6, -23.0, { s: 4.2, sway: 0.008, collide: 0.2 }); prop('pf:tree-pine-snow', 4.5, -25.8, { s: 3.8, sway: 0.008, collide: 0.2 });
    prop('pf:tree-pine-snow', 0.2, -27.6, { s: 4.6, sway: 0.008, collide: 0.2 }); prop('td:snow-detail-rocks-large', -4.2, -19.6, { s: 2.2 });
    // 단 아랫자락 바위 (Platformer rocks)
    for (const [x, z] of [[-7.4, -18.6], [7.0, -19.4], [-21.5, 9.5], [20.8, 11.2], [-9.5, 21.2], [9.8, 21.8]]) prop('pf:rocks', x, z, { s: R(2.2, 3.0), collide: 0.3 });
    // 노점 양옆 나무통 (Platformer barrel)
    for (const sx of [-1, 1]) prop('pf:barrel', sx * 3.0, ctx.STALL.z - 0.9, { s: 2.0, collide: 0.3, fixed: true });
    prop('pf:crate', -3.1, ctx.STALL.z - 2.0, { s: 1.6, rot: 0.3, fixed: true });
  }
  const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

  // ───────── ② 나무: tree() 원뿔 나무 → Kenney 나무 (눈 얹힌 종류를 섞어서) ─────────
  const TREE_KINDS = ['tree-snow-a', 'tree-snow-b', 'tree-snow-c', 'tree-snow-a', 'tree-snow-b', 'tree'];
  const trees = { near: [], mid: [] };
  // 숲은 "덩어리"로: 큰 나무 5~8그루씩 뭉친 군락 몇 군데 + 드문 외톨이 나무 (전체 수는 이전의 1/3 이하)
  const clumps = [];
  for (let i = 0, a0 = rng() * 6; i < 400 && clumps.length < 4; i++) {
    const a = a0 + clumps.length * (Math.PI * 2 / 4) + R(-0.25, 0.25), r = R(23, 31), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (free(x, z, 4.5, 8)) clumps.push([x, z]);
  }
  for (const [cx, cz] of clumps) for (let k = 0, n = 4 + Math.floor(rng() * 3), tries = 0; k < n && tries < 40; tries++) {
    const x = cx + R(-3.4, 3.4), z = cz + R(-3.4, 3.4), r = Math.hypot(x, z); if (r > 33.5 || !free(x, z)) continue; k++;
    (r < 26 ? trees.near : trees.mid).push({ x, z, s: R(1.15, 1.8) * 3.6, r, kind: TREE_KINDS[Math.floor(rng() * TREE_KINDS.length)] });
  }
  for (let i = 0, n = 0; i < 600 && n < 3; i++) {                  // 외톨이 큰 나무
    const a = rng() * Math.PI * 2, r = R(15, 32), x = Math.cos(a) * r, z = Math.sin(a) * r; if (!free(x, z, 3.6, 7)) continue; n++;
    trees.near.push({ x, z, s: R(1.1, 1.6) * 3.6, r, kind: TREE_KINDS[Math.floor(rng() * TREE_KINDS.length)] });
  }
  for (const t of trees.near) {                                    // 가까운 나무: 개별 모델 (충돌 + 바람에 흔들림)
    if (has(t.kind)) prop(t.kind, t.x, t.z, { s: t.s, collide: 0.28, sway: 0.016 }); else fallbackTree(t.x, t.z, t.s * 0.5);
    if (!has(t.kind)) COLLIDERS.push({ x: t.x, z: t.z, r: 0.6 });
  }
  const byKind = {}; for (const t of trees.mid) (byKind[t.kind] ||= []).push(t);
  for (const [k, list] of Object.entries(byKind)) {                // 숲 덩어리 바깥쪽: 인스턴싱 (+외곽선)
    if (has(k)) { instanced(k, list.map(t => xf(t.x, t.z, t.s, rng() * 6)), true); for (const t of list) COLLIDERS.push({ x: t.x, z: t.z, r: 0.28 * t.s }); }
    else list.forEach(t => { fallbackTree(t.x, t.z, t.s * 0.5); COLLIDERS.push({ x: t.x, z: t.z, r: 0.6 }); });
  }
  // 먼 침엽수 군락은 3D 나무 대신 배경 PNG(winter_forest.png)로 대체

  // ───────── 갱신 루프 ─────────
  const state = { prop, instanced, xf, kit, has, free, dPath, nearHouse, inKeep, hash, addKitOutline, fallbackTree, KEEP, failed };
  function update(dt, t, player, moving) {
    for (const s of sway) { s.g.rotation.z = Math.sin(t * 0.8 + s.ph) * s.amp; s.g.rotation.x = Math.cos(t * 0.65 + s.ph * 1.3) * s.amp * 0.6; }
    for (const f of (state.updaters || [])) f(dt, t, player, moving);
  }
  state.update = update; state.sway = sway; state.trees = trees;
  if (ctx.extra) await ctx.extra(state, ctx);
  return state;
}
