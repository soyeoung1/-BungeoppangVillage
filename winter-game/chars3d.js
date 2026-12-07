// 에셋스토어 캐릭터(FBX): RPG 히어로(겨울옷), 유령 2종(흰 몸통, 파랑/빨강 모자), 양 여러 종(털·옷·피부·표정·크기·산타모자 변형)
// 모두 툰 재질로 바꿔 마을 분위기에 맞추고, 키를 맞춰서 발이 y=0에 오도록 정렬한다.
import { FBXLoader } from './vendor/addons/loaders/FBXLoader.js';
import { clone as skClone } from './vendor/addons/utils/SkeletonUtils.js';

export async function loadChars({ THREE, toonGrad }) {
  const L = new FBXLoader(), TL = new THREE.TextureLoader(), TINT = new THREE.Color(0xe4ecff);
  const base = 'assets/characters/';
  const [hero, heroIdle, heroWalk, ghost, sheep, sheepIdle] = await Promise.all([
    L.loadAsync(base + 'hero/ModularCharacterPolyart.fbx'), L.loadAsync(base + 'hero/Idle.fbx'), L.loadAsync(base + 'hero/Walk.fbx'),
    L.loadAsync(base + 'ghost/LittleGhost_LP.fbx'), L.loadAsync(base + 'sheep/CozySheep.fbx'), L.loadAsync(base + 'sheep/Idle.fbx'),
  ]);
  const tex = u => { const t = TL.load(base + u); t.colorSpace = THREE.SRGBColorSpace; return t; };
  const toon = (map, color) => new THREE.MeshToonMaterial({ map: map || null, color: map ? TINT : color, gradientMap: toonGrad });
  const basic = (c, o = {}) => new THREE.MeshBasicMaterial({ color: c, ...o });
  const dup = o => { const c = skClone(o); c.animations = o.animations; return c; };

  // 월드(미터) 좌표 wp에 child(월드 축 기준으로 만든 물체)를 host에 붙여서 host(뼈/메시)와 함께 움직이게 한다
  function attach(host, child, wp) {
    host.updateWorldMatrix(true, false);
    child.quaternion.copy(host.getWorldQuaternion(new THREE.Quaternion()).invert());
    const sc = host.getWorldScale(new THREE.Vector3()); child.scale.set(1 / sc.x, 1 / sc.y, 1 / sc.z);
    child.position.copy(host.worldToLocal(wp.clone())); host.add(child);
  }
  const mesh = (geo, mt, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mt); m.position.set(x, y, z); m.userData.noOutline = true; m.castShadow = true; return m; };

  // root: FBX 루트, parts: 남길 메시 이름(null이면 전부). 키를 height에 맞추고 발을 y=0에 둔다.
  function finish(root, parts, height, opts = {}) {
    const kill = [];
    root.traverse(o => { if (o.isMesh) { o.userData.noOutline = true; o.castShadow = true; o.frustumCulled = false; if (parts && !parts.includes(o.name)) kill.push(o); } });
    kill.forEach(o => o.parent.remove(o));
    const wrap = new THREE.Group(), pivot = new THREE.Group(); pivot.add(root); wrap.add(pivot);
    if (opts.zUp) root.rotation.x = -Math.PI / 2;
    wrap.updateMatrixWorld(true);
    const box = new THREE.Box3(); root.traverse(o => { if (o.isMesh) box.union(new THREE.Box3().setFromObject(o)); });
    const s = height / (box.max.y - box.min.y); pivot.scale.setScalar(s);
    pivot.position.set(-(box.min.x + box.max.x) / 2 * s, -box.min.y * s, -(box.min.z + box.max.z) / 2 * s);
    wrap.updateMatrixWorld(true);
    opts.after?.(wrap, root);
    let mixer = null, aIdle = null, aWalk = null;
    if (opts.clips) {   // 서 있기 + 걷기 두 동작을 섞어서 쓴다
      mixer = new THREE.AnimationMixer(root); aIdle = mixer.clipAction(opts.clips.idle); aWalk = mixer.clipAction(opts.clips.walk); aIdle.play(); aWalk.play(); aWalk.setEffectiveWeight(0);
    } else if (opts.clip) { mixer = new THREE.AnimationMixer(root); mixer.clipAction(opts.clip).play(); }
    let ph = Math.random() * 6, wk = 0;
    wrap.userData.update = (dt, t, moving) => {
      if (mixer) mixer.update(dt);
      if (aWalk) { wk += ((moving ? 1 : 0) - wk) * Math.min(1, dt * 8); aWalk.setEffectiveWeight(wk); aIdle.setEffectiveWeight(1 - wk); return; }
      ph += dt * (moving ? 11 : 2.2);
      pivot.position.y = -box.min.y * s + (moving ? Math.abs(Math.sin(ph)) * 0.09 : Math.sin(ph) * 0.012);
      pivot.rotation.z = moving ? Math.sin(ph) * 0.07 : 0;
    };
    return wrap;
  }

  // ---------- 히어로: 모델은 Z-up, cm 단위. 칼/방패는 별도 파일이라 아예 없음. 겨울옷(털모자·목도리) 추가
  const heroTex = tex('hero/Albedo.png');
  hero.traverse(o => { if (o.isMesh) o.material = toon(heroTex); });
  // 팔레트(10x10 색 칸) 텍스처에서 칸 단위로 색을 바꾼다: 몸통·어깨·칼라=검정 패딩, 바지=회색 트레이닝, 머리카락=흑갈색
  const himg = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = base + 'hero/Albedo.png'; });
  const recolor = (map) => {
    const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d'); x.drawImage(himg, 0, 0, 512, 512);
    for (const [k, col] of Object.entries(map)) { const [cx, cy] = k.split(',').map(Number); x.fillStyle = col; x.fillRect(cx * 51.2, cy * 51.2, 52, 52); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  const BLK = '#6b4528', GRY = '#4a3a2c';
  const bodyTex = recolor({ '4,7': BLK, '5,1': BLK, '4,6': '#5a3a22', '8,4': BLK, '5,5': BLK, '4,1': BLK, '5,6': BLK, '6,2': BLK, '0,6': BLK, '7,7': BLK, '6,6': GRY, '4,3': '#5a4a3c', '1,3': '#3a2616' });
  const hairCells = new Set(); hero.traverse(o => { if (o.isMesh && o.name === 'Hair01') { const uv = o.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) hairCells.add(Math.min(9, uv.getX(i) * 10 | 0) + ',' + Math.min(9, (1 - uv.getY(i)) * 10 | 0)); } });
  const hairMap = {}; [...hairCells].forEach((k, i) => hairMap[k] = i % 2 ? '#4a2f1c' : '#5c3a24');   // 한국인 흑갈색
  const hairTex = recolor(hairMap);
  // 눈썹(주황)도 머리색에 맞춰 흑갈색으로
  const sampler = document.createElement('canvas'); sampler.width = sampler.height = 512; const sx = sampler.getContext('2d', { willReadFrequently: true }); sx.drawImage(himg, 0, 0, 512, 512);
  const eyeMap = {}; hero.traverse(o => { if (o.isMesh && o.name === 'Eye01') { const uv = o.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) { const cx = Math.min(9, uv.getX(i) * 10 | 0), cy = Math.min(9, (1 - uv.getY(i)) * 10 | 0), d = sx.getImageData(cx * 51.2 + 4, cy * 51.2 + 4, 1, 1).data; if (d[0] > 100) eyeMap[cx + ',' + cy] = '#2b1d17'; } } });
  const eyeTex = recolor(eyeMap);
  hero.traverse(o => { if (o.isMesh && o.name === 'Body05') o.material = toon(bodyTex); else if (o.isMesh && o.name === 'Hair01') o.material = toon(hairTex); else if (o.isMesh && o.name === 'Eye01') o.material = toon(eyeTex); });
  const heroParts = ['Head01_Male', 'Hair01', 'Eye01', 'Mouth01', 'Body05'];   // 망토(Cloak)는 패딩과 안 어울려서 뺌
  const heroClips = { idle: heroIdle.animations[0], walk: heroWalk.animations[0] };
  // 롱 패딩: 몸통을 감싸 엉덩이까지 내려오는 퀼팅(가로 누빔) 덩어리 + 팔마다 소매
  function puffer(wrap, root) {
    const body = root.getObjectByName('Body05'); body.updateWorldMatrix(true, false);
    const uv = body.geometry.attributes.uv, pos = body.geometry.attributes.position, v = new THREE.Vector3(), boxes = {};
    for (let i = 0; i < uv.count; i++) { const k = Math.min(9, uv.getX(i) * 10 | 0) + ',' + Math.min(9, (1 - uv.getY(i)) * 10 | 0); if (k === '4,7' || k === '6,6') (boxes[k] ||= new THREE.Box3()).expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(body.matrixWorld)); }
    const tb = boxes['4,7'], pb = boxes['6,6'], ts = tb.getSize(new THREE.Vector3()), tc = tb.getCenter(new THREE.Vector3());
    const yTop = tb.max.y + ts.y * 0.02, yBot = pb.min.y + (pb.max.y - pb.min.y) * 0.45, n = 5, bh = (yTop - yBot) / n;
    const rx = ts.x / 2 * 1.2, rz = Math.max(ts.z / 2 * 1.25, rx * 0.8), blk = toon(null, 0x6b4528), g = new THREE.Group();
    for (let i = 0; i < n; i++) { const e = mesh(new THREE.SphereGeometry(1, 20, 10), blk, 0, (i + 0.5) * bh, 0); e.scale.set(rx * (i === n - 1 ? 0.86 : 1), bh * 0.78, rz * (i === n - 1 ? 0.86 : 1)); g.add(e); }
    const bone = n => { let f = null; root.traverse(o => { if (o.isBone && o.name === n && !f) f = o; }); return f; };
    const hostSpine = bone('spine_01') || body;
    // 크림색 털 장식(밑단·목깃) + 붉은 눈꽃 목도리(등 뒤로 길게 늘어짐)
    const cream = toon(null, 0xf3ead8), red = toon(null, 0xc23a34), top = yTop - yBot;
    const hem = mesh(new THREE.TorusGeometry(1, 0.1, 8, 28), cream, 0, 0.03, 0); hem.rotation.x = Math.PI / 2; hem.scale.set(rx * 1.02, rz * 1.02, rx * 1.2); g.add(hem);
    const col = mesh(new THREE.TorusGeometry(1, 0.2, 8, 24), cream, 0, top - 0.02, 0); col.rotation.x = Math.PI / 2; col.scale.set(rx * 0.62, rz * 0.62, rx * 0.4); g.add(col);
    const scf = mesh(new THREE.TorusGeometry(1, 0.17, 8, 24), red, 0, top + 0.05, 0); scf.rotation.x = Math.PI / 2; scf.scale.set(rx * 0.5, rz * 0.5, rx * 0.4); g.add(scf);
    const tail = mesh(new THREE.BoxGeometry(rx * 0.55, top * 0.8, 0.05), red, 0, top * 0.55, -rz * 0.98); g.add(tail);
    for (const [fy, fs] of [[0.62, 0.05], [0.4, 0.04], [0.2, 0.05]]) g.add(mesh(new THREE.SphereGeometry(fs, 8, 6), cream, 0, top * fy, -rz * 0.98 - 0.03));
    attach(hostSpine, g, new THREE.Vector3(tc.x, yBot, tc.z));
    const bp = n => { const b = bone(n); return b ? b.getWorldPosition(new THREE.Vector3()) : null; };
    for (const sd of ['l', 'r']) {   // 소매: 어깨~팔꿈치, 팔꿈치~손목을 도톰한 캡슐로
      for (const [a, b, bn] of [['upperarm_' + sd, 'lowerarm_' + sd, 'upperarm_' + sd], ['lowerarm_' + sd, 'hand_' + sd, 'lowerarm_' + sd]]) {
        const p0 = bp(a), p1 = bp(b), host = bone(bn); if (!p0 || !p1 || !host) continue;
        const dir = p1.clone().sub(p0), len = dir.length(), cap = mesh(new THREE.CapsuleGeometry(ts.x * 0.21, len * 0.62, 4, 10), blk);
        cap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()); cap.position.copy(dir.clone().multiplyScalar(0.48));
        const sg = new THREE.Group(); sg.add(cap); attach(host, sg, p0);
      }
    }
  }

  // ---------- 유령: 몸통 텍스처에서 어두운 부분(눈·입)만 남기고 나머지는 하얗게
  const gimg = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = base + 'ghost/tex/New Skins/S1/Kid Ghost_blinn1_BaseColor.png'; });
  const gc = document.createElement('canvas'); gc.width = gimg.width; gc.height = gimg.height; const gx = gc.getContext('2d'); gx.drawImage(gimg, 0, 0);
  const gd = gx.getImageData(0, 0, gc.width, gc.height), sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < gd.data.length; i += 4) {
    const lum = (gd.data[i] * 0.3 + gd.data[i + 1] * 0.59 + gd.data[i + 2] * 0.11) / 255, t = sm(0.12, 0.38, lum);
    gd.data[i] += (244 - gd.data[i]) * t; gd.data[i + 1] += (247 - gd.data[i + 1]) * t; gd.data[i + 2] += (255 - gd.data[i + 2]) * t;
  }
  gx.putImageData(gd, 0, 0);
  const ghostTex = new THREE.CanvasTexture(gc); ghostTex.colorSpace = THREE.SRGBColorSpace;
  const ghostBase = o => { o.traverse(m => { if (m.isMesh) m.material = m.name.includes('Hat') ? [toon(null, 0xffffff), toon(null, 0xffffff)] : toon(ghostTex); }); return o; };
  const hat = (o, c1, c2) => o.traverse(m => { if (m.name.includes('Witch_Hat')) { m.material[0].color.set(c1); m.material[1].color.set(c2); } });
  const ghostMk = c1 => () => { const o = ghostBase(dup(ghost)); hat(o, c1, 0xf3d36b); return finish(o, ['Kid_ghost_v1Ghost_Kid_S1', 'Kid_ghost_v1Witch_Hat'], 1.7, { clip: ghost.animations[0] }); };

  // ---------- 양: 눈 하이라이트(Sphere, Sphere001) 제거. 변형 = 털/옷/목도리/피부색 + 표정(울음·화남) + 크기 + 산타모자
  sheep.traverse(o => { if (o.isMesh) { const c = o.material.color ? o.material.color.clone() : new THREE.Color(0xffffff); o.material = toon(null, c); } });
  const SHEEP_PARTS = ['base_body', 'ears', 'sweater', 'fur', 'Scarf', 'Horns', 'face'];
  function faceInfo(root) {   // 얼굴 메시(눈·입) 꼭짓점을 월드 좌표로 읽어 눈 위치·크기를 구한다
    const f = root.getObjectByName('face'); f.updateWorldMatrix(true, false);
    const pos = f.geometry.attributes.position, v = new THREE.Vector3(), pts = [];
    for (let i = 0; i < pos.count; i++) pts.push(v.fromBufferAttribute(pos, i).applyMatrix4(f.matrixWorld).clone());
    const b = new THREE.Box3().setFromPoints(pts), mid = (b.min.x + b.max.x) / 2, yCut = b.min.y + (b.max.y - b.min.y) * 0.5;
    const eye = side => { const p = pts.filter(q => q.y > yCut && (side < 0 ? q.x < mid : q.x >= mid)), eb = new THREE.Box3().setFromPoints(p), sz = eb.getSize(new THREE.Vector3()); return { c: eb.getCenter(new THREE.Vector3()), s: Math.max(sz.x, sz.y) }; };
    return { L: eye(-1), R: eye(1), z: b.max.z };
  }
  function sheepDecor(wrap, root, c) {
    let headBone = null; root.traverse(o => { if (o.isBone && /head/i.test(o.name) && !headBone) headBone = o; }); headBone = headBone || root;
    if (c.expr) {
      const fi = faceInfo(root), g = new THREE.Group();
      for (const [e, sd] of [[fi.L, -1], [fi.R, 1]]) {
        if (c.expr === 'cry') {   // 눈물 두 줄기
          const t1 = mesh(new THREE.SphereGeometry(e.s * 0.2, 10, 8), basic(0x6cc8ff, { transparent: true, opacity: 0.9 }), e.c.x + sd * e.s * 0.1, e.c.y - e.s * 0.75, fi.z + e.s * 0.04); t1.scale.set(0.7, 1.6, 0.5); g.add(t1);
          const t2 = mesh(new THREE.SphereGeometry(e.s * 0.16, 10, 8), basic(0x6cc8ff, { transparent: true, opacity: 0.9 }), e.c.x + sd * e.s * 0.14, e.c.y - e.s * 1.35, fi.z + e.s * 0.04); t2.scale.set(0.7, 1.4, 0.5); g.add(t2);
        } else if (c.expr === 'angry') {   // 안쪽이 아래로 처진 눈썹
          const br = mesh(new THREE.BoxGeometry(e.s * 0.95, e.s * 0.2, e.s * 0.12), basic(0x1a1210), e.c.x, e.c.y + e.s * 0.62, fi.z + e.s * 0.05); br.rotation.z = sd * 0.45; g.add(br);
        }
      }
      // 월드 좌표로 만든 그룹을 머리뼈에 붙인다 (원점 = 월드 원점)
      attach(headBone, g, new THREE.Vector3(0, 0, 0));
    }
    if (c.santa) {   // 산타모자
      const fb = new THREE.Box3().setFromObject(root.getObjectByName('fur')), fs = fb.getSize(new THREE.Vector3()), fc = fb.getCenter(new THREE.Vector3());
      const r = Math.max(fs.x, fs.z) * 0.42, h = r * 1.9, g = new THREE.Group();
      const cone = mesh(new THREE.ConeGeometry(r, h, 18), toon(null, 0xd8302f), Math.sin(0.28) * h * 0.25, h / 2, 0); cone.rotation.z = -0.28; g.add(cone);
      const ring = mesh(new THREE.TorusGeometry(r * 0.98, r * 0.17, 8, 24), toon(null, 0xf6f8ff)); ring.rotation.x = Math.PI / 2; g.add(ring);
      g.add(mesh(new THREE.SphereGeometry(r * 0.22, 10, 8), toon(null, 0xf6f8ff), Math.sin(0.28) * h * 0.95, h * 0.93, 0));
      attach(headBone, g, new THREE.Vector3(fc.x, fb.max.y - r * 0.55, fc.z));
    }
  }
  const sheepWith = (c = {}) => () => {
    const o = dup(sheep);
    o.traverse(m => {
      if (!m.isMesh) return; m.material = m.material.clone();
      if (m.name === 'fur' && c.fur != null) m.material.color.set(c.fur); else if (m.name === 'sweater' && c.sweater != null) m.material.color.set(c.sweater);
      else if (m.name === 'Scarf' && c.scarf != null) m.material.color.set(c.scarf); else if ((m.name === 'base_body' || m.name === 'ears') && c.skin != null) m.material.color.set(c.skin);
    });
    return finish(o, SHEEP_PARTS, c.h || 1.3, { clip: sheepIdle.animations[0], after: (w, r) => sheepDecor(w, r, c) });
  };

  // ---------- 코드로 만든 마을 주민 4종 (북극곰·토끼·다람쥐·눈사람): 구/타원체 조합 + 대기 모션(숨쉬기·좌우 흔들)
  const SP = new THREE.SphereGeometry(1, 20, 14), CAP = new THREE.CapsuleGeometry(1, 1, 6, 12);
  const ell = (c, r, x, y, z, sx = 1, sy = 1, sz = 1, g = SP) => { const m = mesh(g, typeof c === 'number' ? toon(null, c) : c, x, y, z); m.scale.set(r * sx, r * sy, r * sz); return m; };
  const eyes = (g, y, z, dx, r = 0.04) => { for (const s of [-1, 1]) g.add(ell(0x1c1620, r, s * dx, y, z)); };
  function critter(build) {
    const wrap = new THREE.Group(), body = new THREE.Group(); wrap.add(body); build(body);
    body.traverse(o => { if (o.isMesh) { o.userData.noOutline = true; o.castShadow = true; } });
    let ph = Math.random() * 6;
    wrap.userData.update = (dt, t, moving) => { ph += dt * (moving ? 9 : 2); body.scale.y = 1 + Math.sin(ph) * 0.012; body.rotation.z = Math.sin(ph * 0.5) * 0.02; body.position.y = moving ? Math.abs(Math.sin(ph)) * 0.07 : 0; };
    return wrap;
  }
  const polarBear = () => critter(g => {   // 북극곰: 흰 털, 크림색 주둥이, 둥근 귀
    const w = 0xf2f5fa; g.add(ell(w, 0.55, 0, 0.62, 0, 1, 1.05, 0.85));
    for (const s of [-1, 1]) { g.add(ell(w, 0.16, s * 0.3, 0.2, 0.14, 1, 1.2, 1.3)); g.add(ell(w, 0.14, s * 0.56, 0.7, 0.1, 1, 2, 1)); }
    g.add(ell(w, 0.4, 0, 1.28, 0.08)); for (const s of [-1, 1]) g.add(ell(w, 0.12, s * 0.28, 1.6, 0.0));
    g.add(ell(0xe6dccb, 0.17, 0, 1.2, 0.38, 1.2, 0.9, 0.9)); g.add(ell(0x1c1620, 0.05, 0, 1.26, 0.52, 1.3, 0.9, 1)); eyes(g, 1.36, 0.43, 0.15);
    g.add(ell(0x7a9fd8, 0.4, 0, 0.92, 0.0, 1.0, 0.18, 0.95));   // 푸른 목도리
  });
  const rabbit = () => critter(g => {   // 토끼: 흰 몸, 긴 귀(안쪽 분홍), 솜뭉치 꼬리
    const w = 0xfaf4f2, pk = 0xf3b7c2; g.add(ell(w, 0.4, 0, 0.5, 0, 1, 1.15, 0.9)); g.add(ell(w, 0.32, 0, 1.02, 0.05));
    for (const s of [-1, 1]) { g.add(ell(w, 0.09, s * 0.14, 1.52, 0, 1, 3.2, 0.7)); g.add(ell(pk, 0.05, s * 0.14, 1.52, 0.04, 1, 2.8, 0.5)); g.add(ell(w, 0.12, s * 0.2, 0.13, 0.2, 1, 0.8, 1.6)); }
    eyes(g, 1.08, 0.34, 0.12, 0.045); g.add(ell(pk, 0.04, 0, 1.0, 0.31)); g.add(ell(w, 0.12, 0, 0.34, -0.38));
    g.add(ell(0xd8453a, 0.3, 0, 0.8, 0.02, 1, 0.16, 0.9));
  });
  const squirrel = () => critter(g => {   // 다람쥐: 갈색 털, 크림 배, 큰 꼬리, 초록 앞치마
    const br = 0xa8622e, cr = 0xf0dcb8; g.add(ell(br, 0.34, 0, 0.5, 0, 1, 1.2, 0.9)); g.add(ell(cr, 0.24, 0, 0.5, 0.17, 1, 1.15, 0.6));
    g.add(ell(br, 0.28, 0, 0.98, 0.04)); for (const s of [-1, 1]) g.add(ell(br, 0.08, s * 0.2, 1.22, 0, 1, 1.4, 0.8));
    eyes(g, 1.02, 0.28, 0.1, 0.04); g.add(ell(0x2a1a12, 0.04, 0, 0.94, 0.28)); g.add(ell(cr, 0.12, 0, 0.9, 0.22, 1.2, 0.8, 0.8));
    g.add(ell(br, 0.28, 0, 0.8, -0.38, 0.9, 2.3, 0.8)); g.add(ell(cr, 0.13, 0, 1.1, -0.36, 0.8, 1.3, 0.7));   // 큰 꼬리
    const ap = mesh(new THREE.BoxGeometry(0.4, 0.48, 0.05), toon(null, 0x3f8a4a), 0, 0.46, 0.3); g.add(ap);
    g.add(ell(0xf0e8d0, 0.07, 0, 0.5, 0.34, 1.5, 1.2, 0.5));   // 앞치마 주머니
  });
  const snowman = () => critter(g => {   // 눈사람 포포: 눈덩이 3단 + 당근 코 + 숯 눈 + 나뭇가지 팔 + 모자
    const w = 0xf6f9ff; g.add(ell(w, 0.5, 0, 0.5, 0)); g.add(ell(w, 0.36, 0, 1.15, 0)); g.add(ell(w, 0.28, 0, 1.6, 0));
    eyes(g, 1.66, 0.24, 0.1, 0.035); const nose = ell(0xf08a24, 0.05, 0, 1.58, 0.36, 1, 1, 3.4); g.add(nose);
    for (let i = 0; i < 3; i++) g.add(ell(0x1c1620, 0.035, 0, 0.9 + i * 0.22, 0.34 - i * 0.01));
    for (const s of [-1, 1]) { const arm = mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.7, 6), toon(null, 0x6b4528), s * 0.55, 1.1, 0); arm.rotation.z = s * 1.0; g.add(arm); }
    g.add(ell(0x2f5ea8, 0.3, 0, 1.36, 0, 1, 0.18, 1)); g.add(mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.3, 14), toon(null, 0x2a2438), 0, 1.98, 0)); g.add(mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.04, 16), toon(null, 0x2a2438), 0, 1.84, 0));
  });

  return {
    polarBear, rabbit, squirrel, snowman,
    heroM: sheepWith({ fur: 0xf6ead2, sweater: 0xc23a3a, scarf: 0xf2eee6, h: 1.4 }),   // 주인공도 양 (붉은 스웨터)
    heroHuman: () => finish(dup(hero), heroParts, 1.55, { zUp: true, clips: heroClips, after: puffer }),
    ghostBlue: ghostMk(0x3a6fd8), ghostRed: ghostMk(0xd8433a),
    sheep: sheepWith(),
    sheepA: sheepWith({ fur: 0xf2eee6, sweater: 0x3a5fa8, scarf: 0xe8c64a }),                                   // 흰 털 + 파란 스웨터
    sheepB: sheepWith({ fur: 0xb08a62, sweater: 0x3d7a4a, scarf: 0xc8453a, expr: 'angry' }),                     // 갈색 털 + 초록 스웨터, 화남
    sheepCry: sheepWith({ fur: 0xf0d3cf, sweater: 0xe8b84a, scarf: 0x7a4aa8, skin: 0xf3efe6, expr: 'cry' }),     // 흰 피부 + 분홍 털, 우는 표정
    sheepSanta: sheepWith({ fur: 0x8a8f9c, sweater: 0xc23a3a, scarf: 0xf2eee6, santa: true }),                   // 산타모자
    sheepPurple: sheepWith({ fur: 0xe8dcf5, sweater: 0x7a4aa8, scarf: 0xf3e6a0, skin: 0xf3efe6 }),               // 흰 피부 + 보라 스웨터
    sheepBig: sheepWith({ fur: 0xf6ead2, sweater: 0x8a5a3a, scarf: 0x2f6f4a, h: 2.5, expr: 'angry' }),           // 큰 양
  };
}
