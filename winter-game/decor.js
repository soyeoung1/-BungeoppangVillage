// 마을 꾸미기: 눈사람·가로등·벤치·선물·눈뭉치·눈더미·발자국·반짝임까지. (배치 좌표는 마을배치도.html 기준)
// 눈뭉치/눈더미 위치는 v.snowballs / v.drifts 배열로 빼 두었다 → 나중에 줍기/던지기 기능을 붙일 수 있다.
export async function buildDecor(v, ctx) {
  const { THREE, scene, mat, rng, R, PLAZA, HOUSES, COLLIDERS, ROADPTS, PATHS, catmull, ribbonGeo, glow, glowTex } = ctx;
  const { prop, has, free, dPath, kit, hash } = v;
  const upd = v.updaters = [];
  const rnd = a => a[Math.floor(rng() * a.length)];
  const faceTo = (x, z, tx, tz) => Math.atan2(tx - x, tz - z);
  const toWorld = (h, lx, lz) => [h.x + lx * Math.cos(h.phi) + lz * Math.sin(h.phi), h.z - lx * Math.sin(h.phi) + lz * Math.cos(h.phi)];
  const SNOWBALLS = v.snowballs = [], DRIFTS = v.drifts = [];
  const snowMat = mat(0xf4f8ff), snowSoft = mat(0xeef4ff), driftMat = mat(0xf8ecdc);   // driftMat: 바닥 눈 텍스처 평균색 → 눈더미가 바닥과 이어져 보임
  { // 눈뭉치·눈더미 색 = 바닥 눈 텍스처 평균색 × 바닥 재질 색 (바닥과 같은 톤)
    const gs = ctx.groundSnow, tone = () => {
      const im = gs?.map?.image; if (!im?.width) return false;
      const c = document.createElement('canvas'); c.width = c.height = 8; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 8, 8);
      const d = g.getImageData(0, 0, 8, 8).data; let r = 0, gg = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
      const n = d.length / 4 * 255, col = new THREE.Color().setRGB(r / n, gg / n, b / n, THREE.SRGBColorSpace).multiply(gs.color);
      for (const m of [snowMat, snowSoft, driftMat]) m.color.copy(col);
      for (const k of ['snow-pile', 'snow-flat', 'snow-flat-large', 'snow-bunker']) kit[k]?.traverse(o => { if (o.isMesh) { const m = o.material; m.map = m.emissiveMap = null; m.color.copy(col); m.emissive.setRGB(0, 0, 0); m.needsUpdate = true; } });   // 키트 눈더미도 바닥 눈과 같은 색 (복제본은 재질 공유)
      return true;
    };
    if (gs && !tone()) { let k = 0; const t = setInterval(() => { if (tone() || ++k > 50) clearInterval(t); }, 200); }
  }
  const onRoad = (x, z) => Math.hypot(x - PLAZA.x, z - PLAZA.z) < 9.6 || dPath(x, z) < 1.9;   // 길·광장 위에는 눈을 쌓지 않는다

  // ───────── ④ 눈뭉치 · 눈더미 ─────────
  const ballGeo = new THREE.SphereGeometry(1, 12, 9);
  const nearShopFront = (x, z) => Math.hypot(x - 10, z - 5.5) < 3.5;   // 상점 앞(광장 동쪽)은 눈덩이를 치워 둔다
  const nearRoadEdge = (x, z) => Math.hypot(x - PLAZA.x, z - PLAZA.z) < (ctx.PLAZA_R || 9.6) + 3.5 || dPath(x, z) < 3.5;   // 광장·길과 그 가장자리
  function snowball(x, z, r) {
    if (onRoad(x, z) || nearShopFront(x, z) || nearRoadEdge(x, z)) return;   // rng는 호출 쪽에서 이미 소비 → 다른 배치는 그대로
    const m = new THREE.Mesh(ballGeo, snowMat); m.scale.setScalar(r); m.position.set(x, r * 0.8, z);
    m.castShadow = m.receiveShadow = true; m.userData.noOutline = true; scene.add(m); SNOWBALLS.push({ x, z, r });
  }
  const snowballs = (x, z, n = 3, spread = 0.8) => { for (let i = 0; i < n; i++) snowball(x + R(-spread, spread), z + R(-spread, spread), R(0.12, 0.3) * (rng() < 0.2 ? 1.4 : 1)); };
  function drift(x, z, len = 2, rot = R(0, 6), hgt = 0.65) {                // 둥근 구체 여러 개를 겹쳐 부드러운 눈더미
    const n = 3 + Math.floor(rng() * 3);
    if (onRoad(x, z) || onRoad(x + Math.cos(rot) * len / 2, z + Math.sin(rot) * len / 2) || onRoad(x - Math.cos(rot) * len / 2, z - Math.sin(rot) * len / 2)) return;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1) - 0.5, r = R(0.45, 0.85) * (len > 3 ? 1.25 : 1);
      const m = new THREE.Mesh(ballGeo, driftMat); m.scale.set(r * 1.25, r * hgt * R(0.8, 1.2), r);
      m.position.set(x + Math.cos(rot) * t * len + R(-0.15, 0.15), 0, z + Math.sin(rot) * t * len + R(-0.15, 0.15)); m.rotation.y = R(0, 6);
      m.receiveShadow = true; m.userData.noOutline = true; scene.add(m);
    }
    DRIFTS.push({ x, z });
  }
  const mound = (x, z, r, h) => { const m = new THREE.Mesh(ballGeo, snowSoft); m.scale.set(r, h, r); m.position.set(x, -h * 0.25, z); m.receiveShadow = true; m.userData.noOutline = true; scene.add(m); };

  // ───────── 코드로 만든 소품 (대응 모델이 없는 것) ─────────
  function woodPile(x, z, rot = 0) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot; scene.add(g);
    const log = mat(0x8a5a30), end = mat(0xd9b27a);
    [[4, 0.13], [3, 0.37], [2, 0.6]].forEach(([n, y]) => { for (let i = 0; i < n; i++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 1.2, 9), [log, end, end]); l.rotation.x = Math.PI / 2; l.position.set((i - (n - 1) / 2) * 0.27, y, 0); l.castShadow = true; g.add(l); } });
    const sn = new THREE.Mesh(ballGeo, snowSoft); sn.scale.set(0.7, 0.1, 0.62); sn.position.y = 0.75; sn.userData.noOutline = true; g.add(sn);
    g.userData.bridgeProp = true; COLLIDERS.push({ x, z, r: 0.7 }); return g;
  }
  function mailbox(x, z, rot) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot; scene.add(g);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.1, 0.14), mat(0x6b4526)); post.position.y = 0.55; g.add(post);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.6, 14, 1, false, 0, Math.PI), mat(0xd9453d)); body.rotation.set(0, 0, Math.PI / 2); body.rotation.order = 'YXZ'; body.rotation.y = Math.PI / 2; body.position.y = 1.2;
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.3, 0.6), mat(0xd9453d)); box.position.y = 1.1;
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.3, 0.2), mat(0xffd23f)); flag.position.set(0.31, 1.3, 0);
    const snow = new THREE.Mesh(ballGeo, snowMat); snow.scale.set(0.34, 0.07, 0.36); snow.position.y = 1.27; snow.userData.noOutline = true;
    g.add(box, flag, snow); g.traverse(o => { if (o.isMesh) o.userData.noOutline = true; }); g.userData.bridgeProp = true; COLLIDERS.push({ x, z, r: 0.3 }); return g;
  }
  function fenceLine(x1, z1, x2, z2) {
    const len = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.round(len / 1.1)), a = Math.atan2(z2 - z1, x2 - x1);
    for (let i = 0, m = Math.ceil(len / 0.4); i <= m; i++) COLLIDERS.push({ x: x1 + (x2 - x1) * i / m, z: z1 + (z2 - z1) * i / m, r: 0.28 });   // 울타리를 따라 촘촘히 막음
    if (has('cabin-fence')) {   // Kenney Holiday 키트 울타리 (모델 길이 1.1)
      const S = 1.8, nn = Math.max(1, Math.round(len / (1.1 * S)));   // 크기 줄임 (높이 약 0.7)
      for (let i = 0; i < nn; i++) {
        const t = (i + 0.5) / nn, g = new THREE.Group(), m = kit['cabin-fence'].clone(true);
        g.add(m);   // 키트 모델은 village.js에서 이미 가운데 정렬됨. 외곽선 없음
        g.scale.set(len / nn / 1.1, S, S); g.position.set(x1 + (x2 - x1) * t, 0, z1 + (z2 - z1) * t); g.rotation.y = -a; scene.add(g);
      }
      return;
    }
    const nn = Math.max(1, Math.round(len / 2.5));                                   // snow_fence(GLB, 길이 2.5)
    for (let i = 0; i < nn; i++) { const t = (i + 0.5) / nn, f = ctx.wp('snow_fence'); f.scale.setScalar(len / nn / 2.5); f.position.set(x1 + (x2 - x1) * t, 0, z1 + (z2 - z1) * t); f.rotation.y = -a; scene.add(f); }
  }
  const hang = (name, x, y, z, s, amp = 0.1, drop = 0) => {                 // 줄에 매달린 장식: 윗부분을 축으로 살랑살랑
    if (!has(name)) return null;
    const pv = new THREE.Group(); pv.position.set(x, y, z); scene.add(pv);
    const m = kit[name].clone(true); m.scale.setScalar(s); m.position.y = drop * s; pv.add(m); v.addKitOutline(m);
    const ph = R(0, 6); upd.push((dt, t) => { pv.rotation.z = Math.sin(t * 1.3 + ph) * amp; pv.rotation.x = Math.cos(t * 1.1 + ph) * amp * 0.6; }); return pv;
  };
  // 발광 소재(랜턴/전구): 텍스처 색에 비례해 스스로 빛남 → 블룸으로 번짐
  const glowKit = (name, color, base) => { if (!has(name)) return; kit[name].traverse(o => { if (o.isMesh) { o.material.emissive = new THREE.Color(color); o.material.emissiveIntensity = base; o.userData.glowMat = true; } }); };
  glowKit('floor-wood-snow', 0xffffff, 0.45); glowKit('floor-wood', 0xffffff, 0.4); glowKit('lantern', 0xffd27a, 1.5); glowKit('lantern-hanging', 0xffd27a, 1.4);
  for (const n of ['lights-colored', 'lights-green', 'lights-red']) glowKit(n, 0xffffff, 0.9);

  // ───────── ③ 가로등: 광장 둘레 8개 + 다리 4개 ─────────
  const lampSpots = [];
  [40, 70, 110, 146, 182, 218, 322, 357].forEach((deg, i) => { const a = deg * Math.PI / 180; lampSpots.push([Math.cos(a) * 13.7, Math.sin(a) * 13.7 + 1, i % 2 === 0]); });   // 집과 집 사이 (문 앞을 막지 않게)
  [[-2.2, 19], [2.2, 15], [-2.2, 27.5], [2.2, 27.5]].forEach(([x, z]) => lampSpots.push([x, z, false]));   // 입구 길 등불: 글로우만 (실시간 조명 최소화)
  // 바닥 빛 웅덩이: 실시간 조명 없이 가장자리가 완전히 사라지는 원형 무늬 (가산 혼합, 눈·돌바닥 바로 위)
  const poolTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), d = g.createImageData(128, 128);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) { const r = Math.min(1, Math.hypot(x - 63.5, y - 63.5) / 63.5), a = Math.exp(-3 * r * r) * (1 - r * r), i = (y * 128 + x) * 4; d.data[i] = d.data[i + 1] = d.data[i + 2] = 255; d.data[i + 3] = a * 255; }
    g.putImageData(d, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const pools = [];
  const lightPool = (x, z, r, op = 0.25) => { const geo = new THREE.PlaneGeometry(r * 2, r * 2, 16, 16); geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: poolTex, color: 0xffb060, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, fog: true }));
    m.position.set(x, 0, z); m.renderOrder = 2; m.userData.noOutline = true; m.userData.lightPool = true; m.castShadow = m.receiveShadow = false; scene.add(m); pools.push(m); return m; };
  // 첫 프레임에 (모든 지형·눈 언덕이 놓인 뒤) 꼭짓점마다 아래 바닥 높이를 재서 무늬를 지면에 붙임 → 언덕에 파묻히거나 뜨지 않음
  upd.push(function fitPools() { upd.splice(upd.indexOf(fitPools), 1); scene.updateMatrixWorld(true);
    const ground = []; scene.traverse(o => { if (o.isMesh && !o.isSkinnedMesh && !o.userData.lightPool && !o.userData.isOutline && o.material?.blending !== THREE.AdditiveBlending && o.material?.visible !== false) { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); const b = new THREE.Box3().copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld); if (b.min.y < 0.3) ground.push(o); } });
    const rc = new THREE.Raycaster(), v = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
    for (const m of pools) { const pa = m.geometry.attributes.position;
      for (let i = 0; i < pa.count; i++) { v.set(m.position.x + pa.getX(i), 0.4, m.position.z + pa.getZ(i)); rc.set(v, down); const h = rc.intersectObjects(ground, false)[0]; pa.setY(i, (h ? Math.max(h.point.y, 0) : 0) + 0.03); }
      pa.needsUpdate = true; m.geometry.computeBoundingSphere(); } });
  const lamps = [];
  for (const [x, z] of lampSpots) { const p = lightPool(x, z, 4.5, 0.38); p.material.color.set(0xff9440); }   // 모든 가로등 아래: 따뜻하고 진한 주황 웅덩이
  for (const [x, z, lit] of lampSpots) {
    const lg = ctx.wp('banner_lamp'); lg.scale.setScalar(0.75); lg.position.set(x, 0, z); lg.rotation.y = faceTo(x, z, 0, 1) + Math.PI / 2; scene.add(lg); COLLIDERS.push({ x, z, r: 0.25 });   // banner_lamp GLB
    const top = 2.9; const gl = glow(scene, x, top, z, 2.1, 0.42);
    let pl = null; if (lit) { pl = new THREE.PointLight(0xffc766, 9, 11, 2); pl.position.set(x, top, z); scene.add(pl); }
    lamps.push({ gl, pl, ph: R(0, 6) });
  }
  upd.push((dt, t) => { for (const l of lamps) { const f = 0.93 + 0.07 * Math.sin(t * 3.1 + l.ph) + 0.03 * Math.sin(t * 7.3 + l.ph * 2); l.gl.material.opacity = 0.4 * f; if (l.pl) l.pl.intensity = 9 * f; } });

  // ───────── ③ 눈사람: 광장 옆 1 + 눈사람 놀이터 3 (크기·표정(모자 유무)·방향 다르게) ─────────
  [[-6.2, 6.8, 'snowman', 2.5], [6.4, 7.2, 'snowman-hat', 2.4]].forEach(([x, z, k, s]) => {
    prop(k, x, z, { s, collide: 0.42, rot: faceTo(x, z, 0, 8) + R(-0.5, 0.5) });
    snowballs(x + R(-1.2, 1.2), z + R(1.0, 2.0), 2 + Math.floor(rng() * 3), 0.7); drift(x, z - 0.6, 2.4);
  });

  // ───────── 벤치 3(광장, 상점 앞 (6.5, 4)은 뺌) ─────────
  [[-6.5, -1], [6.5, -1], [-6.5, 4]].forEach(([x, z]) => { prop('bench', x, z, { s: 1.8, rot: faceTo(x, z, 0, 1), fixed: true, collide: 0.45 }); drift(x, z - 0.9, 2.2); });

  // ───────── 광장 트리: 중앙은 붕어빵 노점이므로 광장 오른쪽 앞(입구에서 보이는 자리)으로 ─────────
  {
    const S = 4.0, cx = 6.6, cz = -4.6;   // 노점 오른쪽 뒤 (참고 이미지 배치)
    if (has('tree-decorated-snow')) prop('tree-decorated-snow', cx, cz, { s: S, fixed: true, rot: 0.3, collide: 0.3, sway: 0.006 }); else v.fallbackTree(cx, cz, 3.5);
    const H = 2.29 * S, bulbs = [], pal = [0xffc94a, 0xe8453c, 0xffc94a, 0xffe2b0];
    const bg = new THREE.SphereGeometry(0.11, 8, 6);
    for (let i = 0; i < 46; i++) {
      const t = i / 46, y = 1.1 + t * (H - 2.4), rad = (1 - t) * 2.3 * (S / 4.4) + 0.2, a = t * Math.PI * 15;
      const c = new THREE.Color(pal[i % 4]).multiplyScalar(2.2), m = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ color: c }));
      m.position.set(cx + Math.cos(a) * rad, y, cz + Math.sin(a) * rad); m.userData.noOutline = true; scene.add(m); bulbs.push({ m, ph: R(0, 6) });
    }
    const sh = new THREE.Shape(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.28 : 0.65, a = i * Math.PI / 5 + Math.PI / 2; i ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(Math.cos(a) * r, Math.sin(a) * r); } sh.closePath();
    const star = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.18, bevelEnabled: false }), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd54a).multiplyScalar(2.6) }));
    star.position.set(cx, H + 0.35, cz - 0.09); star.userData.noOutline = true; scene.add(star);
    glow(scene, cx, H + 0.4, cz, 4, 0.7); glow(scene, cx, H * 0.45, cz, 7, 0.12);
    const pl = new THREE.PointLight(0xffe0a0, 4, 12, 2); pl.position.set(cx, H * 0.4, cz + 3.2); scene.add(pl);
    upd.push((dt, t) => { for (const b of bulbs) b.m.scale.setScalar(0.75 + 0.5 * Math.max(0, Math.sin(t * 2.0 + b.ph)));   // 반짝반짝
      star.rotation.y = Math.sin(t * 0.7) * 0.6; pl.intensity = 4 * (0.94 + 0.06 * Math.sin(t * 2.7)); });
    
  }

  // ───────── 전망 언덕 노점 주변: 전구줄·양말·화환·장식을 달아 따뜻하게 ─────────
  {
    for (const s of [-1, 1]) { if (has('lantern-hanging')) R(0, 1); glow(scene, s * 2.42, 2.45, (ctx.STALL.z + 1.35), 1.6, 0.4); }   // 양쪽 빨간 등 빛 (예전 매단 등불이 쓰던 난수는 그대로 소비 → 다른 배치 유지)
    for (const n of ['snowflake-a', 'snowflake-b', 'snowflake-c', 'snowflake-b']) if (has(n)) R(0, 1);
    // 카운터 위
    const cy = 1.08;
    prop('nutcracker', -2.2, (ctx.STALL.z - 0.3), { s: 0.85, y: cy, fixed: true, rot: 0.1 });
    v.stallFront = [];   // 쇼핑백을 사면 치우는 카운터 한쪽(+x, 노점 안에서 보면 왼쪽) 소품
    v.stallFront.push(prop('candy-cane-red', 2.6, (ctx.STALL.z + 1), { s: 1.5, y: cy, rot: 0.6 })); prop('candy-cane-green', -2.6, (ctx.STALL.z + 0.9), { s: 1.5, y: cy, rot: -0.4 });
    // 바닥
    for (let i = 0; i < 18; i++) rng();   // 노점 앞 선물 6개 삭제: prop 1개가 쓰던 rng 3번씩만 소비해 다른 배치는 그대로
    woodPile(-3.7, (ctx.STALL.z - 1.3), 0.1); woodPile(3.8, (ctx.STALL.z - 1.4), -0.2);
    prop('candy-cane-red', -2.8, (ctx.STALL.z + 2.7), { s: 2.2 }); prop('candy-cane-green', 2.9, (ctx.STALL.z + 2.8), { s: 2.2 });
    snowballs(-4.4, (ctx.STALL.z + 1), 3); snowballs(4.5, (ctx.STALL.z + 0.6), 3); drift(-4.4, (ctx.STALL.z - 1), 3.5); drift(4.5, (ctx.STALL.z - 1.2), 3.5); drift(0, (ctx.STALL.z - 2.4), 7, 0, 0.3);
    // 순록 + 썰매
    prop('reindeer', -4.0, (ctx.STALL.z + 4.5), { s: 1.7, collide: 0.5, rot: faceTo(-4.0, (ctx.STALL.z + 4.5), 0, 1) + 0.3 });
    prop('sled-long', -6.6, (ctx.STALL.z + 2.4), { s: 2.0, rot: 0.5, collide: 0.5 }); prop('present-b-cube', -6.6, (ctx.STALL.z + 2.5), { s: 1.5, y: 0.5 }); prop('present-a-round', -6.35, (ctx.STALL.z + 2.1), { s: 1.4, y: 0.5 });
  }

  // ───────── Holiday 소품으로 풍성하게: 상점 앞 · 빈 틈 · 언덕 계단 · 입구 ─────────
  {
    const shop = HOUSES.find(h => h.w === 7.6);                    // 레시피북 상점 (main.js recipeShop)
    if (shop) {
      const at = (n, lx, lz, o = {}) => { const [x, z] = toWorld(shop, lx, lz); return prop(n, x, z, { fixed: true, rot: shop.phi, ...o }); }, fz = shop.d / 2;
      for (const s of [-1, 1]) at('nutcracker', s * 1.75, fz + 1.95, { s: 2.0, collide: 0.25 });                // 계단 양옆 호두까기 인형 문지기
      at('wreath-decorated', 0, fz + 0.22, { s: 1.3, y: 1.8, out: false });                                      // 문 위 화환
      at('gingerbread-man', -2.4, fz + 0.28, { s: 1.3, y: 1.06 }); at('gingerbread-woman', 2.4, fz + 0.28, { s: 1.3, y: 1.06 });   // 진열창의 진저브레드
      [['present-a-cube', -3.3, 1.7, 2.0], ['present-b-round', -2.8, 2.3, 1.8], ['present-a-rectangle', -3.6, 2.4, 1.7]].forEach(([n, lx, lz, s]) => at(n, lx, fz + lz, { s, rot: shop.phi + R(-0.5, 0.5) }));
      at('candy-cane-red', 3.3, fz + 1.9, { s: 2.4 }); at('candy-cane-green', 2.8, fz + 2.3, { s: 2.0 });
    }
    const ok = (x, z) => v.free(x, z, 1.6, 5.5);
    // 울타리 (참고 이미지처럼): 집 앞마당 한쪽에 ㄱ자 눈 쌓인 나무 울타리 (집마다 좌우 번갈아) + 광장 남쪽 입구 양옆
    HOUSES.filter(h => h !== shop).forEach((h, i) => {
      const s = i % 2 ? 1 : -1, xs = s * (h.w / 2 + 0.4), zf = h.d / 2 + 2.4;
      const p = (lx, lz) => toWorld(h, lx, lz), a = p(xs, h.d / 2 + 0.2), b = p(xs, zf), c = p(s * 2.6, zf);
      fenceLine(a[0], a[1], b[0], b[1]); fenceLine(b[0], b[1], c[0], c[1]);
    });
    for (const sx of [-1, 1]) fenceLine(sx * 3.2, 12.5, sx * 6.4, 12.0);
    // 광장 동남쪽 틈: 작은 장식 트리 + 선물 + 등불
    if (ok(12.6, 13.4)) { prop('tree-decorated-snow', 12.6, 13.4, { s: 2.3, fixed: true, collide: 0.3, sway: 0.006 }); prop('present-b-cube', 11.4, 12.6, { s: 1.8 }); prop('present-a-round', 13.6, 12.3, { s: 1.6 }); prop('lantern', 11.6, 14.4, { s: 2.0 }); glow(scene, 11.6, 0.9, 14.4, 1.1, 0.35); }
    // 광장 서남쪽 틈: 눈싸움 진지 + 눈사람 + 눈뭉치
    if (ok(-12.6, 13.6)) { prop('snow-bunker', -12.6, 13.6, { s: 2.6, rot: faceTo(-12.6, 13.6, 0, 1), collide: 0.6 }); prop('snowman', -14.6, 11.4, { s: 2.2, collide: 0.4, rot: faceTo(-14.6, 11.4, 0, 1) }); snowballs(-11.2, 12.4, 4, 0.8); }
    // 언덕 계단 양옆 등불 + 썰매(언덕 서쪽 아래)
    for (const x of [-1.8, 1.8]) { prop('lantern', x, -16.1, { s: 2.2, fixed: true }); glow(scene, x, 1.0, -16.1, 1.2, 0.38); }
    if (ok(-6.4, -15.6)) { prop('sled-long', -6.4, -15.6, { s: 1.8, rot: 0.4, collide: 0.5 }); prop('present-a-cube', -6.5, -15.5, { s: 1.4, y: 0.5 }); }
    // 입구 문: 사탕지팡이 한 쌍 + 화환
    prop('candy-cane-red', -3.6, 31.6, { s: 3.2, fixed: true, rot: 0.3 }); prop('candy-cane-green', 3.6, 31.6, { s: 3.2, fixed: true, rot: -0.3 });
    prop('wreath', -2.3, 31.2, { s: 1.4, y: 0.9, fixed: true, rot: 0, out: false }); prop('wreath', 2.3, 31.2, { s: 1.4, y: 0.9, fixed: true, rot: 0, out: false });
  }

  // ───────── 개울 다리 (0,24) + 스폰(0,29) 첫인상: 양옆 작은 나무·눈더미·등불 ─────────
  {
    // 입구 길 양옆 울타리: 곧은 길(x=0)과 평행한 직선 목재 울타리 (기둥 일정 간격 + 가로대 2개 + 기둥 위·아래 눈). 양 끝(입구·광장 쪽)은 열어 둠
    const EP = PATHS.find(P => P.wd >= 3);
    if (EP) {
      const Z1 = 12.6, Z2 = 31, N = Math.round((Z2 - Z1) / 1.7), GAP = (Z2 - Z1) / N, xs = [-1, 1].map(sd => sd * (EP.wd / 2 + 0.5));
      const parts = [   // [모양, 재질, 개수, 배치(i,k) → [x,y,z,sx,sy,sz]]
        [new THREE.BoxGeometry(1, 1, 1), mat(0xc0763c), (N + 1) * 2, (i, x) => [x, 0.47, Z1 + i * GAP, 0.17, 0.94, 0.17]],                          // 기둥
        [new THREE.BoxGeometry(1, 1, 1), mat(0xdc9554), N * 4, (i, x, r) => [x, r ? 0.68 : 0.36, Z1 + (i + 0.5) * GAP, 0.07, 0.12, GAP - 0.12]],    // 가로대 2개
        [new THREE.BoxGeometry(1, 1, 1), snowMat, N * 4, (i, x, r) => [x, (r ? 0.68 : 0.36) + 0.075, Z1 + (i + 0.5) * GAP, 0.09, 0.035, GAP - 0.2]],  // 가로대 위 얇은 눈
        [ballGeo, snowMat, (N + 1) * 2, (i, x) => [x, 0.95, Z1 + i * GAP, 0.13, 0.075, 0.13]],                                                       // 기둥 위 둥근 눈
        [ballGeo, driftMat, (N + 1) * 2, (i, x) => [x, 0.0, Z1 + i * GAP, 0.26, 0.09, 0.24]],                                                         // 기둥 아래 쌓인 눈
      ], dm = new THREE.Object3D();
      for (const [g, m, cnt, at] of parts) {
        const im = new THREE.InstancedMesh(g, m, cnt); let k = 0;
        for (const x of xs) for (let i = 0; i <= N; i++) for (const r of cnt > (N + 1) * 2 ? [0, 1] : [0]) {
          if (cnt > (N + 1) * 2 && i === N) continue;
          const [px, py, pz, sx, sy, sz] = at(i, x, r); dm.position.set(px, py, pz); dm.scale.set(sx, sy, sz); dm.updateMatrix(); im.setMatrixAt(k++, dm.matrix);
        }
        im.count = k; im.castShadow = m !== driftMat; im.receiveShadow = true; im.userData.noOutline = true; scene.add(im);
      }
      for (const x of xs) for (let i = 0, m = Math.ceil((Z2 - Z1) / 0.4); i <= m; i++) COLLIDERS.push({ x, z: Z1 + (Z2 - Z1) * i / m, r: 0.28 });   // 울타리를 따라 촘촘히 막음 (전과 같은 방식)
    }
    // 한 쌍씩 작은 전나무 + 눈더미 (통과 가능한 작은 소품)
    [[-6.4, 30.6, 'tree-snow-a'], [6.6, 30.0, 'tree-snow-c'], [-6.2, 26.9, 'tree-snow-b'], [6.4, 27.5, 'tree-snow-a'], [-4.6, 21, 'tree-snow-c'], [4.7, 21.5, 'tree-snow-b'], [-4.2, 17, 'tree-snow-a'], [4.6, 18.5, 'tree-snow-c']]
      .forEach(([x, z, k]) => { prop(k, x, z, { s: R(1.2, 1.6) * 2, sway: 0.02 }); drift(x, z + 0.6, 2.6); });
    R(0, 1); R(0, 1); R(0, 1); R(0, 1); R(0, 1); R(0, 1); snowballs(2.6, 29.2, 3);   // 눈더미에 묻혀 보이던 선물 상자 2개 뺌 (난수 순서는 그대로) snowballs(-2.9, 24.4, 2);
    for (const x of [-3.2, 3.2]) prop('snow-pile', x, 25.0 + (x > 0 ? 0.8 : -0.4), { s: 2.4 });
  }


  // ───────── 가까운 배경층: 마을 둘레의 낮은 눈 언덕 · 바위 · 눈 쌓인 돌담 · 울타리 (이동 경계 r=34를 자연스럽게 가림) ─────────
  {
    const N = 26;
    for (let i = 0; i < N; i++) { const a = (i + R(-0.3, 0.3)) / N * Math.PI * 2, r = R(39, 45); mound(Math.cos(a) * r, Math.sin(a) * r, R(8, 14), R(2.6, 4.4)); }
    // 돌담: 박스 + 눈 얹은 덮개를 인스턴싱 (일부 구간은 나무 울타리로)
    const boxG = new THREE.BoxGeometry(2.1, 1, 0.6), capG = new THREE.SphereGeometry(1, 10, 6), WN = 120, wallM = [], capM = [], fenceM = [], tmp = new THREE.Matrix4();
    for (let i = 0; i < WN; i++) {
      const a = i / WN * Math.PI * 2, r = 35.6 + R(-0.25, 0.25), x = Math.cos(a) * r, z = Math.sin(a) * r, rot = -a + Math.PI / 2, h = R(0.55, 1.0);
      if (Math.abs(Math.sin(i * 0.37) + Math.cos(i * 0.11)) > 1.35) { fenceM.push(v.xf(x, z, 1.9, rot)); continue; }          // 울타리 구간
      wallM.push(new THREE.Matrix4().compose(new THREE.Vector3(x, h / 2, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rot, 0)), new THREE.Vector3(1, h, 1)));
      capM.push(new THREE.Matrix4().compose(new THREE.Vector3(x, h + 0.02, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rot, 0)), new THREE.Vector3(1.25, 0.26, 0.5)));
    }
    const wi = new THREE.InstancedMesh(boxG, mat(0x8d8a99), wallM.length), ci = new THREE.InstancedMesh(capG, snowSoft, capM.length);
    wallM.forEach((m, i) => wi.setMatrixAt(i, m)); capM.forEach((m, i) => ci.setMatrixAt(i, m)); wi.userData.noOutline = ci.userData.noOutline = true; wi.frustumCulled = ci.frustumCulled = false; scene.add(wi, ci);
    if (fenceM.length) v.instanced('cabin-fence', fenceM, true);
    const rocks = []; for (let i = 0; i < 26; i++) { const a = R(0, 6.28), r = R(36.5, 46); rocks.push(v.xf(Math.cos(a) * r, Math.sin(a) * r, R(1.6, 3.4), R(0, 6))); }
    v.instanced('rocks-large', rocks.filter((_, i) => i % 3 === 0), true); v.instanced('rocks-medium', rocks.filter((_, i) => i % 3 === 1), true); v.instanced('rocks-small', rocks.filter((_, i) => i % 3 === 2), true);
  }

  // ───────── 가까운 배경층: 마을 둘레의 낮은 눈 언덕 · 바위 · 눈 쌓인 돌담 · 울타리 (이동 경계 r=34를 자연스럽게 가림) ─────────
  {
    const N = 26;
    for (let i = 0; i < N; i++) { const a = (i + R(-0.3, 0.3)) / N * Math.PI * 2, r = R(39, 45); mound(Math.cos(a) * r, Math.sin(a) * r, R(8, 14), R(2.6, 4.4)); }
    // 돌담: 박스 + 눈 얹은 덮개를 인스턴싱 (일부 구간은 나무 울타리로)
    const boxG = new THREE.BoxGeometry(2.1, 1, 0.6), capG = new THREE.SphereGeometry(1, 10, 6), WN = 120, wallM = [], capM = [], fenceM = [], tmp = new THREE.Matrix4();
    for (let i = 0; i < WN; i++) {
      const a = i / WN * Math.PI * 2, r = 35.6 + R(-0.25, 0.25), x = Math.cos(a) * r, z = Math.sin(a) * r, rot = -a + Math.PI / 2, h = R(0.55, 1.0);
      if (Math.abs(Math.sin(i * 0.37) + Math.cos(i * 0.11)) > 1.35) { fenceM.push(v.xf(x, z, 1.9, rot)); continue; }          // 울타리 구간
      wallM.push(new THREE.Matrix4().compose(new THREE.Vector3(x, h / 2, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rot, 0)), new THREE.Vector3(1, h, 1)));
      capM.push(new THREE.Matrix4().compose(new THREE.Vector3(x, h + 0.02, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rot, 0)), new THREE.Vector3(1.25, 0.26, 0.5)));
    }
    const wi = new THREE.InstancedMesh(boxG, mat(0x8d8a99), wallM.length), ci = new THREE.InstancedMesh(capG, snowSoft, capM.length);
    wallM.forEach((m, i) => wi.setMatrixAt(i, m)); capM.forEach((m, i) => ci.setMatrixAt(i, m)); wi.userData.noOutline = ci.userData.noOutline = true; wi.frustumCulled = ci.frustumCulled = false; scene.add(wi, ci);
    if (fenceM.length) v.instanced('cabin-fence', fenceM, true);
    const rocks = []; for (let i = 0; i < 26; i++) { const a = R(0, 6.28), r = R(36.5, 46); rocks.push(v.xf(Math.cos(a) * r, Math.sin(a) * r, R(1.6, 3.4), R(0, 6))); }
    v.instanced('rocks-large', rocks.filter((_, i) => i % 3 === 0), true); v.instanced('rocks-medium', rocks.filter((_, i) => i % 3 === 1), true); v.instanced('rocks-small', rocks.filter((_, i) => i % 3 === 2), true);
  }

  // ───────── 광장 가장자리: 눈 에셋을 들쭉날쭉 크기·간격으로 두르고, 돌바닥이 눈에 파묻히듯 사라지게 ─────────
  {
    const PR = ctx.PLAZA_R || 9.6;
    for (let a = R(0, 0.2); a < Math.PI * 2; a += R(0.07, 0.19)) {
      const r = PR + R(-0.5, 1.5), x = PLAZA.x + Math.cos(a) * r, z = PLAZA.z + Math.sin(a) * r, k = rng();
      if (Math.hypot(x, z) > 32) continue;
      const shopFront = nearShopFront(x, z);   // 상점 앞(광장 동쪽)은 눈덩이를 치워 둔다 (rng 순서는 그대로 두려고 숨기기만)
      const hide = o => { if (o && shopFront) o.visible = false; };
      const drop = o => { if (o) scene.remove(o); };   // 만들어서 rng를 소비한 뒤 바로 치움 (충돌 없음)
      if (k < 0.5) drop(prop(rnd(['snow-flat', 'snow-flat-large']), x, z, { s: R(1.2, 2.4), y: 0.055, out: false }));   // 돌바닥 위 얼룩 눈판
      else if (k < 0.68) hide(prop('snow-pile', x, z, { s: R(1.6, 3.2), y: 0.02 }));
      else if (k < 0.82) drop(prop('floor-stone', x - Math.cos(a) * 0.5, z - Math.sin(a) * 0.5, { s: R(0.55, 0.95), y: 0.05, out: false }));
      else if (k < 0.9) drop(prop(rnd(['rocks-small']), x, z, { s: R(0.7, 1.1) }));
      if (rng() < 0.45) snowballs(x + R(-0.5, 0.5), z + R(-0.5, 0.5), 1 + Math.floor(rng() * 4), 0.7);
    }
    // 다닌 흔적: 광장에서 집/다리 방향으로 징검돌 + 드문드문 발자국 (길을 그리지 않음)
    const fgeo = new THREE.PlaneGeometry(0.2, 0.34); fgeo.rotateX(-Math.PI / 2);
    const fmat = new THREE.MeshBasicMaterial({ color: 0x18203c, transparent: true, opacity: 0.2, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    for (const P of PATHS) {
      let acc = 0, side = 1, pairAcc = 0;
      for (let i = 1; i < P.pts.length; i++) {
        const a = P.pts[i - 1], b = P.pts[i], seg = Math.hypot(b[0] - a[0], b[1] - a[1]); acc += seg; pairAcc += seg;
        const tx = (b[0] - a[0]) / (seg || 1), tz = (b[1] - a[1]) / (seg || 1), ry = Math.atan2(tx, tz);
        if (Math.hypot(b[0] - PLAZA.x, b[1] - PLAZA.z) < ctx.PLAZA_R + 0.6 || HOUSES.some(h => Math.hypot(b[0] - h.x, b[1] - h.z) < 5.5)) continue;
                if (pairAcc > 2.4 && rng() < 0.8) {
          pairAcc = 0; side = -side;
          for (const o of [0, 0.55]) { const f = new THREE.Mesh(fgeo, fmat); f.position.set(b[0] + (-tz * 0.16 * side) + tx * o, 0.06, b[1] + (tx * 0.16 * side) + tz * o); f.rotation.y = ry; f.userData.noOutline = true; scene.add(f); side = -side; }
        }
      }
    }
  }

  // ───────── 집 앞: 선물 · 작은 전나무 · 화환 · 문 앞 돌판 · 사이드 눈더미 ─────────
  for (const h of HOUSES) {
    const rot = h.phi;
    let [x, z] = toWorld(h, -2.4, h.d / 2 + 1.0); prop(rnd(['present-a-cube', 'present-b-rectangle', 'present-a-round']), x, z, { s: 2.0, rot });
    [x, z] = toWorld(h, 2.55, h.d / 2 + 0.9); prop(rnd(['present-b-cube', 'present-a-rectangle']), x, z, { s: 1.9, rot }); prop('present-b-round', x + 0.85, z + 0.45, { s: 1.5 });
    [x, z] = toWorld(h, h.w / 2 - 0.3, h.d / 2 + 1.6); prop(rnd(['tree-snow-a', 'tree-snow-c']), x, z, { s: 3.0, sway: 0.02 }); drift(x, z + 0.4, 1.6);
    [x, z] = toWorld(h, -h.w / 2 + 0.3, h.d / 2 + 1.6); prop(rnd(['tree-snow-b', 'tree-snow-a']), x, z, { s: 2.7, sway: 0.02 }); drift(x, z + 0.4, 1.6);
    [x, z] = toWorld(h, 0, h.d / 2 + 2.15); prop('floor-stone', x, z, { s: 1.9, rot, fixed: true, y: 0.045, out: false });
    [x, z] = toWorld(h, 0.0, h.d / 2 + 0.14); { const w = prop('wreath-decorated', x, z, { s: 1.25, y: h.base + 2.05, rot, fixed: true, out: false }); }
    [x, z] = toWorld(h, 1.7, h.d / 2 + 1.2); prop(rnd(['candy-cane-red', 'candy-cane-green']), x, z, { s: 2.0, rot: rot + 0.4 });
    for (const [lx, lz, len, a] of [[-(h.w / 2 + 0.9), 0, h.d, Math.PI / 2], [h.w / 2 + 0.9, 0, h.d, Math.PI / 2], [0, -(h.d / 2 + 0.9), h.w, 0]]) { [x, z] = toWorld(h, lx, lz); drift(x, z, len, a + h.phi * -1); }
  }
  // 우편함 / 장작 / 선물 (마을배치도 소품 위치)
  mailbox(-0.85, 18.9, 0.2); woodPile(3.4, 13, 0.4);

  // ───────── ④ 길가 장식: 8m 간격으로 선물·작은 전나무·사탕지팡이·눈뭉치를 흩뿌려 빈 곳이 없게 ─────────
  {
    const placed = [];
    const ok = (x, z) => free(x, z, 1.5, 4.2) && placed.every(p => Math.hypot(p[0] - x, p[1] - z) > 2.6) && Math.hypot(x, z) < 33;
    for (const P of PATHS) {
      let acc = R(2, 6);
      for (let i = 1; i < P.pts.length; i++) {
        const a = P.pts[i - 1], b = P.pts[i], seg = Math.hypot(b[0] - a[0], b[1] - a[1]); acc += seg;
        if (acc < 8) continue; acc = 0;
        const tx = (b[0] - a[0]) / (seg || 1), tz = (b[1] - a[1]) / (seg || 1), side = rng() < 0.5 ? 1 : -1, off = P.wd / 2 + R(1.4, 2.4);
        const x = b[0] - tz * side * off, z = b[1] + tx * side * off;
        if (!ok(x, z)) continue; placed.push([x, z]);
        const k = rng();
        if (k < 0.3) { prop(rnd(['present-a-cube', 'present-b-cube', 'present-a-rectangle']), x, z, { s: 2.0 }); prop(rnd(['present-b-round', 'present-a-round']), x + 0.85, z + 0.3, { s: 1.7 }); snowballs(x, z + 0.8, 2, 0.5); }
        else if (k < 0.62) { prop(rnd(['tree-snow-a', 'tree-snow-b', 'tree-snow-c']), x, z, { s: R(1.3, 1.9) * 2, sway: 0.02 }); drift(x, z + 0.5, 1.8); }
        else if (k < 0.8) { for (let j = 0; j < 3; j++) prop(rnd(['candy-cane-red', 'candy-cane-green']), x + j * 0.35, z + R(-0.2, 0.2), { s: R(1.8, 2.3) }); snowballs(x, z + 0.7, 3, 0.6); }
        else { snowballs(x, z, 4 + Math.floor(rng() * 2), 0.9); drift(x + 0.6, z, 2.2); if (rng() < 0.5) prop('snow-pile', x - 0.8, z + 0.5, { s: 2.2 }); }
      }
    }
    // 숲 가장자리 바위와 눈 쌓인 바닥
    for (let i = 0; i < 14; i++) { const a = R(0, 6.28), r = R(30, 34), x = Math.cos(a) * r, z = Math.sin(a) * r; if (free(x, z, 3, 7)) prop(rnd(['rocks-small', 'rocks-medium', 'rocks-large']), x, z, { s: R(1.0, 1.7), collide: 0.9 }); }
    for (let i = 0; i < 16; i++) { const a = R(0, 6.28), r = R(14, 32), x = Math.cos(a) * r, z = Math.sin(a) * r; if (free(x, z, 2.4, 6)) prop(rnd(['snow-flat', 'snow-flat-large']), x, z, { s: R(1.8, 3), y: 0.005, out: false }); }
    // 나무 밑동 눈더미
    for (const t of (v.trees?.near || [])) if (rng() < 0.7) drift(t.x, t.z + 0.3, t.s * 0.5);
  }

  // ───────── ⑥ 효과: 눈더미 위 반짝이, 발자국 ─────────
  {
    const sp = [], tex = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'); const g = x.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(200,225,255,0.8)'); g.addColorStop(1, 'rgba(200,225,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); })();
    for (let i = 0; i < 40; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0, blending: THREE.AdditiveBlending, color: new THREE.Color(0xcfe6ff).multiplyScalar(1.4) })); scene.add(s);
      sp.push({ s, t: R(0, 4), dur: R(1.4, 3), place() { const d = DRIFTS[Math.floor(rng() * DRIFTS.length)]; if (!d) return; s.position.set(d.x + R(-1, 1), R(0.18, 0.5), d.z + R(-1, 1)); const k = R(0.18, 0.4); s.scale.set(k, k, 1); } });
    }
    sp.forEach(q => q.place());
    upd.push((dt) => { for (const q of sp) { q.t += dt; if (q.t > q.dur) { q.t = 0; q.dur = R(1.4, 3.2); q.place(); } const f = q.t / q.dur; q.s.material.opacity = Math.pow(Math.max(0, Math.sin(Math.PI * f)), 6) * 0.9; } });

    // 발자국: 길 위(광장/길)에서만 남고 14초에 걸쳐 서서히 사라진다
    const N = 40, FP = [], fg = new THREE.PlaneGeometry(0.3, 0.3); fg.rotateX(-Math.PI / 2);   // 동그란 발자국, 가장자리는 흐리게
    const fa = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(0.45, '#ddd'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
    for (let i = 0; i < N; i++) { const m = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ color: 0x18203c, alphaMap: fa, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 })); m.visible = false; m.userData.noOutline = true; scene.add(m); FP.push({ m, age: 99 }); }
    let idx = 0, lx = 1e9, lz = 1e9, flip = 1;
    upd.push((dt, t, player, moving) => {
      for (const f of FP) { f.age += dt; if (f.age < 14) f.m.material.opacity = 0.36 * (1 - f.age / 14); else if (f.m.visible) f.m.visible = false; }
      if (!moving) return;
      const p = player.position;
      if (Math.hypot(p.x - lx, p.z - lz) > 0.62 && onRoad(p.x, p.z)) {
        lx = p.x; lz = p.z; flip = -flip; const f = FP[idx++ % N], ry = player.rotation.y;
        f.m.position.set(p.x + Math.cos(ry) * 0.14 * flip, 0.06, p.z - Math.sin(ry) * 0.14 * flip); f.m.rotation.y = ry; f.age = 0; f.m.visible = true;
      }
    });
  }
  return v;
}
