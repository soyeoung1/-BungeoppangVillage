// 캐릭터: 에셋스토어 양(CozySheep FBX) 하나를 재사용해 주인공·마을 주민을 만들고, 눈사람 포포만 도형으로 만든다.
// 주민은 DESIGN 파라미터(크기·체형·머리·팔·뿔·얼굴·표정·옷·소품)만 다르게 넘겨 차별화한다. 공통 지오메트리·재질은 캐시해서 재사용.
import { FBXLoader } from './vendor/addons/loaders/FBXLoader.js';
import { clone as skClone } from './vendor/addons/utils/SkeletonUtils.js';
import { mergeVertices } from './vendor/addons/utils/BufferGeometryUtils.js';

export async function loadChars({ THREE, toonGrad }) {
  const L = new FBXLoader(), base = 'assets/characters/';
  const [sheep, sheepIdle] = await Promise.all([L.loadAsync(base + 'sheep/CozySheep.fbx'), L.loadAsync(base + 'sheep/Idle.fbx')]);
  // 캐릭터용 toonGrad 복사본: 값은 마을과 같고 가장 어두운 단계만 밝게, 단계가 뚜렷한 툰 음영 (마을 쪽 값은 그대로)
  const gd = toonGrad.image.data.slice(); gd[0] = 175;
  const grad = new THREE.DataTexture(gd, toonGrad.image.width, 1, THREE.RedFormat); grad.minFilter = grad.magFilter = THREE.NearestFilter; grad.needsUpdate = true;
  const MATS = new Map(), GEOS = new Map();
  // 모든 캐릭터 툰 재질 공통: 마을 TINT(village.js)를 곱한 색 + 순백은 크림색, 자체광·림 라이트 없음
  const TINT = new THREE.Color(0xfff0e4), CREAM = new THREE.Color(0xfff4e6);
  const warm = m => {
    if (!m.userData.tinted) { const c = m.color; if (c.r > 0.95 && c.g > 0.95 && c.b > 0.95) c.copy(CREAM); c.multiply(TINT); m.userData.tinted = true; }   // 색이 바뀔 때만 한 번 보정
    m.emissive.setRGB(0, 0, 0); m.emissiveIntensity = 0; m.gradientMap = grad; return m;
  };
  const soft = c => { const k = 's' + c; if (!MATS.has(k)) MATS.set(k, warm(new THREE.MeshToonMaterial({ color: c }))); return MATS.get(k); };
  const flat = (c, o) => { const k = 'b' + c + (o ? 'o' : ''); if (!MATS.has(k)) MATS.set(k, new THREE.MeshBasicMaterial(o ? { color: c, transparent: true, opacity: o } : { color: c })); return MATS.get(k); };
  const geo = (k, f) => { if (!GEOS.has(k)) GEOS.set(k, f()); return GEOS.get(k); };
  const SP = geo('sp', () => new THREE.SphereGeometry(1, 16, 12));
  const arcG = (arc, t) => geo('arc' + arc + t, () => new THREE.TorusGeometry(1, t, 5, 14, arc));   // 반지름 1 호(눈썹·입·반달눈·주름)
  const BOX = geo('box', () => new THREE.BoxGeometry(1, 1, 1)), CYL = geo('cyl', () => new THREE.CylinderGeometry(1, 1, 1, 16));
  const mesh = (g, mt, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(g, mt); m.position.set(x, y, z); m.userData.noOutline = true; m.castShadow = true; m.receiveShadow = false; return m; };
  const ell = (c, r, x, y, z, sx = 1, sy = 1, sz = 1, mt) => { const m = mesh(SP, mt || soft(c), x, y, z); m.scale.set(r * sx, r * sy, r * sz); return m; };
  const arc = (c, r, x, y, z, rot, arcLen = Math.PI, t = 0.16, mt) => { const m = mesh(arcG(arcLen, t), mt || flat(c), x, y, z); m.scale.set(r, r, r); m.rotation.z = rot; return m; };
  const dup = o => { const c = skClone(o); c.animations = o.animations; return c; };

  // ---------- 점토 장난감 질감 (주인공 + 다리 구간 소품): 무광 Standard + 카메라 기준 주광 + 가로등 빛·반사광 + 눈 되비침 + 바닥 같은 푸른 보랏빛 그늘 + AO
  const CLAY = { key: 0.42, lamp: 0.4, lampR: 5.5, rim: 0.5, bounce: 0.18, shade: 0.55, ao: 0.55, low: 0.7, hero: 0.85, props: 0.85, edge: 0.65, edgeT: 0.026,
    cEdge: 0.18, cEdgeT: 0.012, cAo: 0.78, cLow: 0.56, cRim: 0.55, cRimP: 5.0 };   // 캐릭터 전용: 아주 옅은 외곽선 · 진한 AO · 아래쪽 더 어둡게 · 가로등 쪽 얇은 림   // 주광 · 가로등 빛 세기/거리 · 가로등 반사광 · 아래 푸른 반사 · 그늘 바닥 밝기 · AO 세기 · 아래쪽 밝기(대비) · 주인공/소품 밝기 · 외곽선 진하기
  // 부드러운 무광 재질 (공통 설정): 주인공 + NPC (SOFT.npc)
  const SOFT = { npc: true, key: 0.66, wrap: 0.55, ao: 0.62, furFuzz: 0.28, furWarm: 0.1, sheen: 0.22, skinWarm: 0.1 };   // 주광 세기(입체감) · 감싸는 빛 정도 · AO 세기 · 털 가장자리 솜털 빛 · 털 속 따뜻한 빛 · 옷 천 광택 · 피부 따뜻함
  const PART = { fur: 'fur', sweater: 'fabric', Scarf: 'fabric', base_body: 'skin', ears: 'skin' };   // 메시 이름 → 재질 종류
  const CU = { uLamps: { value: Array.from({ length: 16 }, () => new THREE.Vector3()) }, uLampN: { value: 0 } };
  const f3 = v => v.toFixed(3);
  const CLAYM = new Map();
  // src: 원래 재질, o: { bright, base, h, color, map } (base/h: 위→아래 음영 기준 높이 uniform)
  const clayMat = (src, o = {}) => {
    const key = o.key || src;
    if (!CLAYM.has(key)) {
      const m = new THREE.MeshStandardMaterial({ map: o.map === undefined ? src.map : o.map, roughness: o.soft ? 1 : 0.85, metalness: 0 });   // 부드러운 재질은 반사광 없이 완전 무광
      m.color = o.color ?? src.color;   // 원래 재질과 색을 공유 (게임 중 바뀌는 색도 그대로 반영)
      const U = { uBaseY: o.base || { value: 0 }, uH: o.h || { value: 3 } };
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, CU, U);
        sh.vertexShader = 'attribute float aAO;\nuniform float uBaseY, uH;\nvarying float vAO, vHY;\nvarying vec3 vWN, vWP;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
          vec4 cP = vec4(transformed, 1.0); vec3 cN = objectNormal;
          #ifdef USE_INSTANCING
          cP = instanceMatrix * cP; cN = mat3(instanceMatrix) * cN;
          #endif
          vWP = (modelMatrix * cP).xyz; vHY = clamp((vWP.y - uBaseY) / uH, 0.0, 1.0); vWN = normalize(mat3(modelMatrix) * cN); vAO = aAO;`);
        sh.fragmentShader = 'uniform vec3 uLamps[16];\nuniform int uLampN;\nvarying float vAO, vHY;\nvarying vec3 vWN, vWP;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', `
          { vec3 n = normalize(normal), alb = diffuseColor.rgb, wn = normalize(vWN), V = normalize(cameraPosition - vWP);
            float key = ${o.soft ? `pow(clamp((dot(n, normalize(vec3(-0.45, 0.55, 0.7))) + ${f3(SOFT.wrap)}) / ${f3(1 + SOFT.wrap)}, 0.0, 1.0), 1.5)` : 'max(dot(n, normalize(vec3(-0.45, 0.55, 0.7))), 0.0)'};   // 부드러운 재질: 빛이 표면을 감싸 명암이 천천히 이어짐
            vec3 c = outgoingLight + alb * vec3(1.0, 0.85, 0.66) * key * ${f3(o.soft ? SOFT.key : CLAY.key)};
            float lw = 0.0, rimA = 0.0;
            for (int i = 0; i < 16; i++) { if (i >= uLampN) break; vec3 d = uLamps[i] - vWP; float l = length(d), a = clamp(1.0 - l / ${f3(CLAY.lampR)}, 0.0, 1.0); a *= a; float nd = dot(wn, d / l);
              lw += a * clamp(nd * 0.6 + 0.4, 0.0, 1.0); rimA += a * max(nd, 0.0); }
            c += alb * vec3(1.0, 0.62, 0.3) * lw * ${f3(CLAY.lamp)};                                   // 가로등 가까이: 따뜻한 주황빛
            c = max(c, alb * vec3(0.55, 0.52, 0.72) * ${f3(CLAY.shade)});                              // 그늘 바닥: 바닥과 같은 푸른 보랏빛
            float lit = clamp(mix(${f3(o.char ? CLAY.cLow : CLAY.low)}, 1.0, smoothstep(0.05, 0.95, vHY)) * (1.0 - ${f3(o.soft ? SOFT.ao : o.char ? CLAY.cAo : CLAY.ao)} * ${o.soft ? 'smoothstep(0.0, 0.85, vAO)' : 'vAO'}), 0.0, 1.0);
            c *= mix(${o.soft ? 'vec3(0.78, 0.68, 0.8)' : 'vec3(0.7, 0.64, 0.84)'}, vec3(1.0), lit);   // 부드러운 재질: 틈새 그늘을 덜 검고 따뜻하게
            c += alb * vec3(0.6, 0.66, 1.0) * clamp(-wn.y, 0.0, 1.0) * ${f3(CLAY.bounce)};${o.char ? `
            float facing = clamp(key * 0.9 + lw, 0.0, 1.0);
            c *= mix(vec3(0.74, 0.74, 0.96), vec3(1.0), smoothstep(0.0, 0.65, facing));            // 빛 반대쪽: 차가운 보라/푸른 그늘
            c += alb * vec3(0.32, 0.38, 0.62) * clamp(wn.y * 0.5 + 0.5, 0.0, 1.0) * 0.07;          // 위쪽: 겨울 밤하늘 반사
            c += alb * vec3(1.0, 0.6, 0.3) * lw * clamp(0.5 - wn.y * 0.5, 0.0, 1.0) * 0.12;        // 아래쪽: 가로등 빛이 눈바닥에 튄 따뜻한 반사` : ''}
${o.soft ? `            float nv = clamp(dot(wn, V), 0.0, 1.0);
            ${o.part === 'fur' ? `c += alb * vec3(1.0, 0.9, 0.8) * pow(1.0 - nv, 2.0) * ${f3(SOFT.furFuzz)};   // 털 가장자리: 솜털에 빛이 번지는 포근한 느낌
            c += alb * vec3(1.0, 0.7, 0.5) * (1.0 - vAO) * ${f3(SOFT.furWarm)};` : ''}${o.part === 'fabric' ? `c += alb * vec3(1.0, 0.92, 0.9) * pow(1.0 - nv, 3.0) * ${f3(SOFT.sheen)};   // 니트 천: 가장자리에 은은한 보풀 광택
            c = mix(c, vec3(dot(c, vec3(0.333))), 0.06);` : ''}${o.part === 'skin' ? `c += alb * vec3(1.0, 0.55, 0.4) * (1.0 - nv) * ${f3(SOFT.skinWarm)};   // 피부: 가장자리 살짝 붉게 (빛이 비치는 느낌)` : ''}
` : ''}            c += vec3(1.0, 0.55, 0.22) * pow(1.0 - clamp(dot(wn, V), 0.0, 1.0), ${f3(o.char ? CLAY.cRimP : 2.5)}) * min(rimA, 1.0) * ${f3(o.char ? CLAY.cRim : CLAY.rim)};   // 가로등 쪽 가장자리만
            outgoingLight = c * ${f3(o.bright ?? CLAY.props)}; }
          #include <opaque_fragment>`);
      };
      m.customProgramCacheKey = () => 'clay' + (o.bright ?? CLAY.props) + (o.char ? 'c' : '') + (o.soft ? 's' + (o.part || '') : ''); m.userData.clay = true;
      CLAYM.set(key, m);
    }
    return CLAYM.get(key);
  };
  // 부드러운 외곽선: 뒷면 껍질을 두께 t만큼 부풀리고, 바깥 가장자리로 갈수록 투명하게(번지듯) 사라짐. scaled: t를 월드 두께로
  const edgeMat = (t, scaled, op = CLAY.edge) => {
    const m = new THREE.MeshBasicMaterial({ color: 0x6a4a58, side: THREE.BackSide, transparent: true, opacity: op, depthWrite: false });
    m.onBeforeCompile = sh => {
      sh.uniforms.uT = { value: t };
      sh.vertexShader = 'uniform float uT;\nvarying vec3 vEN, vEV;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += normalize(normal) * ' + (scaled ? 'uT / length(modelMatrix[0].xyz);' : 'uT;'))
        .replace('#include <project_vertex>', '#include <project_vertex>\n vEN = normalize(normalMatrix * normal); vEV = -mvPosition.xyz;');
      sh.fragmentShader = 'varying vec3 vEN, vEV;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', 'diffuseColor.a *= smoothstep(0.0, 0.6, abs(dot(normalize(vEN), normalize(vEV))));\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey = () => 'softEdge' + (scaled ? 's' : '');
    return m;
  };
  // 정점 AO 굽기: 법선 반구 안 가까이에 다른 정점이 많을수록 가려짐 → 털 덩어리 사이·턱 밑·겨드랑이·다리 사이
  function bakeAO(meshes) {
    const pts = [], nrm = [], tmp = new THREE.Vector3(), nm = new THREE.Matrix3();
    for (const m of meshes) { m.updateMatrixWorld(true); nm.getNormalMatrix(m.matrixWorld); const p = m.geometry.attributes.position, n = m.geometry.attributes.normal;
      for (let i = 0; i < p.count; i++) { pts.push(tmp.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).clone()); nrm.push(tmp.fromBufferAttribute(n, i).applyMatrix3(nm).normalize().clone()); } }
    const box = new THREE.Box3().setFromPoints(pts), R = (box.max.y - box.min.y) * 0.16, d = new THREE.Vector3();
    let k = 0;
    for (const m of meshes) {
      const cnt = m.geometry.attributes.position.count, ao = new Float32Array(cnt);
      for (let i = 0; i < cnt; i++, k++) {
        let occ = 0;
        for (let j = 0; j < pts.length; j += 2) { d.subVectors(pts[j], pts[k]); const l = d.length(); if (l < 1e-4 || l > R) continue; const f = d.dot(nrm[k]) / l; if (f > 0.15) occ += f * (1 - l / R); }
        ao[i] = Math.min(1, occ / 14);
      }
      m.geometry.setAttribute('aAO', new THREE.BufferAttribute(ao, 1));
    }
  }
  const CLAY_GEO = ['fur', 'base_body', 'sweater', 'ears', 'Scarf', 'Horns'];
  function toClay(wrap, root, height = 1.4, soft = false) {
    const parts = []; root.traverse(o => { if (o.isMesh && CLAY_GEO.includes(o.name)) { o.geometry = o.geometry.clone(); parts.push(o); } });   // NPC와 공유하지 않게 복제
    bakeAO(parts);
    const U = { base: { value: 0 }, h: { value: height } }, wp = new THREE.Vector3();
    wrap.traverse(o => { if (o.isMesh && o.material?.isMeshToonMaterial) o.material = clayMat(o.material, { ...U, bright: CLAY.hero, char: true, soft, part: soft && PART[o.name] }); });
    root.getObjectByName('base_body').onBeforeRender = () => { U.base.value = wrap.getWorldPosition(wp).y; };   // 발 높이 (위→아래 음영 기준)
  }

  // 월드 좌표 wp에 child(월드 축 기준)를 host에 붙여서 함께 움직이게 한다
  function attach(host, child, wp) {
    host.updateWorldMatrix(true, false);
    child.quaternion.copy(host.getWorldQuaternion(new THREE.Quaternion()).invert());
    const sc = host.getWorldScale(new THREE.Vector3()); child.scale.set(1 / sc.x, 1 / sc.y, 1 / sc.z);
    child.position.copy(host.worldToLocal(wp.clone())); host.add(child);
  }

  // 얇은 따뜻한 갈색 외곽선 (마을 외곽선과 같은 색 0x6a4a48 · 월드 두께 0.015). 스킨 메시는 같은 뼈에 묶어 애니메이션을 따라감
  function charOutline(root, soft) {   // soft: 점토 재질용 얇고 은은한 외곽선
    root.updateMatrixWorld(true);
    const list = []; root.traverse(o => { if (o.isMesh && !o.userData.isOutline && o.name !== 'face' && !o.userData.faceFx && (o.material?.isMeshToonMaterial || o.material?.userData.clay)) list.push(o); });   // 얼굴 표정(눈·코·입)에는 외곽선 없음
    for (const m of list) {
      const ws = m.getWorldScale(new THREE.Vector3()), t = (soft ? CLAY.cEdgeT : 0.015) / (((Math.abs(ws.x) + Math.abs(ws.y) + Math.abs(ws.z)) / 3) || 1);
      if (soft) { const mat = edgeMat(t, false, CLAY.cEdge); let o; if (m.isSkinnedMesh) { o = new THREE.SkinnedMesh(m.geometry, mat); o.bind(m.skeleton, m.bindMatrix); o.position.copy(m.position); o.quaternion.copy(m.quaternion); o.scale.copy(m.scale); m.parent.add(o); } else { o = new THREE.Mesh(m.geometry, mat); m.add(o); } o.userData.isOutline = o.userData.noOutline = true; o.castShadow = o.receiveShadow = false; o.frustumCulled = false; continue; }
      const mat = new THREE.MeshBasicMaterial({ color: 0x6a4a48, side: THREE.BackSide });
      mat.onBeforeCompile = sh => { sh.uniforms.uT = { value: t }; sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += normalize(normal) * uT;'); };
      mat.customProgramCacheKey = () => 'charOutline';
      let o;
      if (m.isSkinnedMesh) { o = new THREE.SkinnedMesh(m.geometry, mat); o.bind(m.skeleton, m.bindMatrix); o.position.copy(m.position); o.quaternion.copy(m.quaternion); o.scale.copy(m.scale); m.parent.add(o); }
      else { o = new THREE.Mesh(m.geometry, mat); m.add(o); }
      o.userData.isOutline = o.userData.noOutline = true; o.castShadow = o.receiveShadow = false; o.frustumCulled = false;
    }
  }

  // root: FBX 루트. 키를 height에, 발을 y=0에 맞춘다. wide = 몸통 가로 비율, bones = {뼈 이름: 배율} (매 프레임 애니메이션 뒤에 곱함)
  function finish(root, parts, height, opts = {}) {
    const kill = [];
    root.traverse(o => { if (o.isMesh) { o.userData.noOutline = true; o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false; if (parts && !parts.includes(o.name)) kill.push(o); } });
    kill.forEach(o => o.parent.remove(o));
    const wrap = new THREE.Group(), pivot = new THREE.Group(); pivot.add(root); wrap.add(pivot);
    wrap.updateMatrixWorld(true);
    const box = new THREE.Box3(); root.traverse(o => { if (o.isMesh && o.visible) box.union(new THREE.Box3().setFromObject(o)); });
    const s = height / (box.max.y - box.min.y), w = opts.wide || 1; pivot.scale.set(s * w, s, s * w);
    pivot.position.set(-(box.min.x + box.max.x) / 2 * s * w, -box.min.y * s, -(box.min.z + box.max.z) / 2 * s * w);
    wrap.updateMatrixWorld(true);
    const boneMul = [];
    for (const [n, k] of Object.entries(opts.bones || {})) { let b = null; root.traverse(o => { if (o.isBone && o.name === n && !b) b = o; }); if (b) boneMul.push([b, k]); }
    opts.after?.(wrap, root); charOutline(wrap, opts.clay);
    const mixer = new THREE.AnimationMixer(root); mixer.clipAction(opts.clip).play();
    // 걷기: 다리(허벅지) 앞뒤 25°, 팔은 반대쪽 다리와 같은 방향 35°. 축은 캐릭터 좌우축(월드) → 뼈의 부모 공간으로 바꿔 회전
    const LEG = 30 * Math.PI / 180, ARM = 35 * Math.PI / 180, AX = new THREE.Vector3(1, 0, 0), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), dq = new THREE.Quaternion(), ax = new THREE.Vector3();
    const tracked = n => opts.clip.tracks.some(tr => tr.name === n + '.quaternion');
    const swing = [['thigh_stretchl', LEG, 1], ['thigh_stretchr', LEG, -1], ['arm_stretchl', ARM, -1], ['arm_stretchr', ARM, 1]]
      .map(([n, a, sg]) => { const b = boneOf(root, n); return b && { b, a, sg, rest: b.quaternion.clone(), track: tracked(n) }; }).filter(Boolean);
    const FOOT_LIFT = 0.1;   // 돌바닥(0.03~0.045)·가로등 빛 웅덩이(0.07) 위로 발이 다 보이게 띄움
    const STEP = 2 * Math.PI / (2.6 * height), wp = new THREE.Vector3(), lastP = new THREE.Vector3(); let hasLast = false;   // 걸음 박자를 실제 이동 거리에 맞춤 (한 주기 = 두 걸음 ≈ 키의 2.6배, 주인공 약 1.4주기/초) → 미끄러지는 느낌 줄임
    let ph = 0, ip = Math.random() * 6, mv = 0;   // mv: 걷기 정도 0~1
    const fv = new THREE.Vector3(), feetB = []; let restLow = null;   // 발 근처 꼭짓점만 골라 두고 매 프레임 실제 가장 낮은 높이를 잰다 (뼈가 여러 벌이라 뼈로는 못 잼)
    wrap.updateMatrixWorld(true);
    root.traverse(o => { if (!o.isSkinnedMesh || o.userData.isOutline) return; const P = o.geometry.attributes.position, idx = [];
      for (let i = 0; i < P.count; i++) { o.applyBoneTransform(i, fv.fromBufferAttribute(P, i)).applyMatrix4(o.matrixWorld); if (fv.y < height * 0.08) idx.push(i); }
      if (idx.length) { const st = Math.ceil(idx.length / 24); feetB.push([o, idx.filter((_, k) => k % st === 0)]); } });   // 메시마다 24개 정도만
    const lowFoot = () => { root.updateMatrixWorld(true); let m = Infinity; for (const [o, idx] of feetB) { const P = o.geometry.attributes.position; for (const i of idx) { o.applyBoneTransform(i, fv.fromBufferAttribute(P, i)).applyMatrix4(o.matrixWorld); if (fv.y < m) m = fv.y; } } return m - wp.y; };   // 캐릭터 바닥 기준
    wrap.userData.update = (dt, t, moving) => {
      mixer.update(dt); for (const [b, k] of boneMul) b.scale.multiplyScalar(k);   // 클립이 매 프레임 scale을 덮어쓰므로 곱해도 누적되지 않음
      mv += ((moving ? 1 : 0) - mv) * Math.min(1, dt * 20);                      // 약 0.15초 만에 걷기/서기 전환
      wrap.getWorldPosition(wp); const dist = hasLast ? Math.hypot(wp.x - lastP.x, wp.z - lastP.z) : 0; lastP.copy(wp); hasLast = true;
      ph += moving ? Math.min(dist < 1e-4 ? dt * 7 : dist * STEP, 0.5) : dt * 7 * mv; ip += dt * 2.2;   // 제자리 걸음이면 기본 박자
      pivot.position.y = -box.min.y * s + FOOT_LIFT + mv * 0.045 * Math.cos(ph) ** 2 + (1 - mv) * Math.sin(ip) * 0.012;   // 다리가 모일 때 가장 높고 발 디딜 때 낮음 (통통 튀는 걸음)
      pivot.rotation.z = mv * 0.06 * Math.sin(ph);                               // 디딘 발 쪽으로 몸이 살짝 기우뚱
      if (!swing.length) return;
      ax.copy(AX).applyQuaternion(wrap.getWorldQuaternion(q2));
      for (const w of swing) {                                                   // mixer가 덮어쓴 뒤에 적용 (트랙 없는 뼈는 기본 자세에서 다시 시작 → 누적 없음)
        if (!w.track) w.b.quaternion.copy(w.rest);
        const ang = w.sg * w.a * Math.sin(ph) * mv; if (Math.abs(ang) < 1e-4) continue;
        w.b.parent.getWorldQuaternion(q1).invert(); dq.setFromAxisAngle(ax.clone().applyQuaternion(q1), ang); w.b.quaternion.premultiply(dq);
      }
      if (!feetB.length) return;   // 다리를 앞뒤로 돌리면 발끝이 아래로 기울어 바닥에 묻힘 → 서 있을 때 발 높이 아래로는 안 내려가게 몸을 올림
      if (mv < 0.01) { if (restLow === null) restLow = lowFoot() - Math.sin(ip) * 0.012; return; }   // 서 있을 때 발 높이는 한 번만 잼
      const low = lowFoot(); if (restLow !== null && low < restLow) pivot.position.y += restLow - low;
    };
    wrap.userData.setExpr = name => { const x = wrap.userData.expr; if (!x) return; for (const k in x) x[k].visible = k === name; };
    return wrap;
  }

  // ---------- 양 베이스: 각진 털·몸을 부드럽게(꼭짓점 병합 + 법선 재계산), 무광 재질
  sheep.traverse(o => {
    if (!o.isMesh) return;
    const c = o.material.color ? o.material.color.clone() : new THREE.Color(0xffffff);
    o.material = warm(new THREE.MeshToonMaterial({ color: c }));
    if (['fur', 'base_body', 'sweater', 'ears', 'Scarf'].includes(o.name)) {
      const g = o.geometry.clone(); g.deleteAttribute('normal'); if (g.attributes.uv) g.deleteAttribute('uv');
      const m = mergeVertices(g, 1e-2); m.computeVertexNormals(); o.geometry = m;
    }
  });
  const SHEEP_PARTS = ['base_body', 'ears', 'sweater', 'fur', 'Scarf', 'Horns', 'face'];
  const headOf = root => { let h = null; root.traverse(o => { if (o.isBone && /head/i.test(o.name) && !h) h = o; }); return h || root; };
  const boneOf = (root, n) => { let h = null; root.traverse(o => { if (o.isBone && o.name === n && !h) h = o; }); return h; };
  const bbox = (root, n) => new THREE.Box3().setFromObject(root.getObjectByName(n));
  function faceInfo(root) {   // 얼굴 메시(눈·입) 꼭짓점을 월드 좌표로 읽어 눈·입 위치와 크기를 구한다
    const f = root.getObjectByName('face'); f.updateWorldMatrix(true, false);
    const pos = f.geometry.attributes.position, v = new THREE.Vector3(), pts = [];
    for (let i = 0; i < pos.count; i++) pts.push(v.fromBufferAttribute(pos, i).applyMatrix4(f.matrixWorld).clone());
    const b = new THREE.Box3().setFromPoints(pts), mid = (b.min.x + b.max.x) / 2, yCut = b.min.y + (b.max.y - b.min.y) * 0.5;
    const eye = side => { const p = pts.filter(q => q.y > yCut && (side < 0 ? q.x < mid : q.x >= mid)), eb = new THREE.Box3().setFromPoints(p), sz = eb.getSize(new THREE.Vector3()); return { c: eb.getCenter(new THREE.Vector3()), s: Math.max(sz.x, sz.y) }; };
    const mb = new THREE.Box3().setFromPoints(pts.filter(q => q.y <= yCut));
    return { L: eye(-1), R: eye(1), m: mb.getCenter(new THREE.Vector3()), z: b.max.z };
  }
  // 뿔: 원래 뿔 메시를 좌우 반쪽씩 뿌리를 기준으로 크기(sL/sR)·처짐(droop) 변형 (지오메트리는 캐릭터마다 복제)
  function reshapeHorns(root, h) {
    const m = root.getObjectByName('Horns'); if (!m) return;
    m.geometry = m.geometry.clone(); m.updateWorldMatrix(true, false);
    const W = m.matrixWorld, inv = W.clone().invert(), pos = m.geometry.attributes.position, v = new THREE.Vector3(), pts = [];
    for (let i = 0; i < pos.count; i++) pts.push(v.fromBufferAttribute(pos, i).applyMatrix4(W).clone());
    const hb = new THREE.Box3().setFromPoints(pts), cx = (hb.min.x + hb.max.x) / 2;
    for (const sd of [-1, 1]) {
      const idx = pts.map((p, i) => (p.x - cx) * sd >= 0 ? i : -1).filter(i => i >= 0), sb = new THREE.Box3().setFromPoints(idx.map(i => pts[i]));
      const root0 = new THREE.Vector3(sd < 0 ? sb.max.x : sb.min.x, sb.min.y, (sb.min.z + sb.max.z) / 2);   // 머리 쪽 아래 = 뿔 뿌리
      const k = (sd < 0 ? h.sL : h.sR) ?? h.s ?? 1, rot = new THREE.Matrix4().makeRotationZ(-sd * (h.droop || 0)), sc = new THREE.Matrix4().makeScale(k, k * (h.flat || 1), k);
      const M = new THREE.Matrix4().makeTranslation(root0.x, root0.y, root0.z).multiply(rot).multiply(sc).multiply(new THREE.Matrix4().makeTranslation(-root0.x, -root0.y, -root0.z));
      for (const i of idx) { v.copy(pts[i]).applyMatrix4(M).applyMatrix4(inv); pos.setXYZ(i, v.x, v.y, v.z); }
    }
    pos.needsUpdate = true; m.geometry.computeVertexNormals();
  }
  // 얼굴: 눈·입은 에셋 원래 얼굴 메시를 그대로 쓰고, 볼터치·눈썹·주름·안경·수염·눈물만 도형으로 얹는다. 표정 neutral(눈물 등) / happy(볼 발그레)
  function buildFace(wrap, root, F, head) {
    const fi = faceInfo(root), e = fi.L.s, z = fi.z + e * 0.04;
    const all = new THREE.Group(), neu = new THREE.Group(), hap = new THREE.Group(); all.add(neu, hap);
    for (const [E, sd] of [[fi.L, -1], [fi.R, 1]]) hap.add(ell(0, e * 0.26, E.c.x + sd * e * 0.4, E.c.y - e * 0.62, z - e * 0.02, 1.4, 0.8, 0.3, flat(0xff8f8f, 0.8)));   // 기쁠 때 발그레
    for (const [E, sd] of [[fi.L, -1], [fi.R, 1]]) {   // 표정과 상관없는 얼굴 요소
      if (F.cheek) all.add(ell(0, e * 0.22, E.c.x + sd * e * 0.38, E.c.y - e * (F.cheekDrop || 0.6), z - e * 0.03, 1.4, 0.8, 0.3, flat(0xf2a0a0, 0.7)));
      if (F.brow) { const b = F.brow, br = mesh(BOX, flat(0x3a2516), E.c.x, E.c.y + e * (0.5 + (b.up || 0) * (sd < 0 ? 1 : b.asym ?? 1)), z + e * 0.06); br.scale.set(e * 0.85, e * (b.thick || 0.14), e * 0.1); br.rotation.z = sd * (b.tilt || 0) + (sd < 0 ? b.rotL || 0 : b.rotR || 0); all.add(br); }
      if (F.wrinkle) all.add(arc(0x8a6a58, e * 0.22, E.c.x + sd * e * 0.55, E.c.y + e * 0.05, z - e * 0.02, sd < 0 ? Math.PI * 0.75 : -Math.PI * 0.25 + Math.PI, Math.PI * 0.5, 0.12));
      if (F.glasses) { const g = arc(0x6b4a2e, e * 0.55, E.c.x, E.c.y, z + e * 0.12, 0, Math.PI * 2, 0.1); all.add(g); }
      if (F.mustache) { const ms = ell(0x4a2e1c, e * 0.22, fi.m.x + sd * e * 0.3, fi.m.y - e * 0.02, z + e * 0.04, 1.5, 0.55, 0.5); ms.rotation.z = sd * 0.25; /* 코 아래 양옆으로 늘어진 콧수염 */ all.add(ms); }
      if (F.tears) for (const [dy, r] of [[0.75, 0.2], [1.35, 0.16]]) neu.add(ell(0, e * r, E.c.x + sd * e * 0.12, E.c.y - e * dy, z, 0.7, 1.6, 0.5, flat(0x6cc8ff, 0.9)));
    }
    if (F.glasses) { const br = mesh(BOX, flat(0x6b4a2e), (fi.L.c.x + fi.R.c.x) / 2, fi.L.c.y + e * 0.1, z + e * 0.12); br.scale.set(Math.abs(fi.R.c.x - fi.L.c.x) - e * 1.1, e * 0.08, e * 0.06); all.add(br); }
    hap.visible = false; attach(head, all, new THREE.Vector3());
    wrap.userData.expr = { neutral: neu, happy: hap };
  }
  // 소품: 모자·안경·지팡이·가방·앞치마 등 간단한 도형 조합
  function props(wrap, root, P, head) {
    const fb = bbox(root, 'fur'), fs = fb.getSize(new THREE.Vector3()), fc = fb.getCenter(new THREE.Vector3()), r = Math.max(fs.x, fs.z) * 0.42;
    const sw = bbox(root, 'sweater'), ss = sw.getSize(new THREE.Vector3()), sc = sw.getCenter(new THREE.Vector3()), spine = boneOf(root, 'spine_02x') || root;
    const onHead = (g, tilt = 0, y = 0.55) => { g.rotation.z = tilt; attach(head, g, new THREE.Vector3(fc.x, fb.max.y - r * y, fc.z)); };
    for (const p of P) {
      const g = new THREE.Group();
      if (p.t === 'cap') {          // 우체부 모자: 원통 + 앞 챙 + 배지
        const c = mesh(CYL, soft(p.c)); c.scale.set(r * 0.95, r * 0.55, r * 0.95); c.position.y = r * 0.25; g.add(c);
        const v = mesh(CYL, soft(0x1a1f33), 0, 0, r * 0.75); v.scale.set(r * 0.6, r * 0.06, r * 0.45); g.add(v);
        g.add(ell(0, r * 0.14, 0, r * 0.3, r * 0.95, 1, 1, 0.4, soft(0xe8c34a))); onHead(g, 0, 0.35);
      } else if (p.t === 'beret') { // 베레모: 납작한 구 + 꼭지
        g.add(ell(p.c, r * 1.05, 0, r * 0.15, 0, 1, 0.38, 1)); g.add(ell(p.c, r * 0.12, 0, r * 0.55, 0, 1, 1.4, 1)); onHead(g, 0.3, 0.45);
      } else if (p.t === 'beanie') { // 삐뚤어진 비니
        g.add(ell(p.c, r * 0.68, 0, r * 0.15, 0, 1, 0.75, 1)); const rim = mesh(geo('rim', () => new THREE.TorusGeometry(1, 0.22, 8, 20)), soft(p.c2), 0, 0, 0); rim.scale.setScalar(r * 0.66); rim.rotation.x = Math.PI / 2; g.add(rim);
        g.add(ell(p.c2, r * 0.18, 0, r * 0.72, 0)); onHead(g, -0.4, 0.1); g.position.x += r * 0.3;
      } else if (p.t === 'apron') { // 앞치마: 몸통 앞 판 + 주머니 + 목끈
        const a = mesh(BOX, soft(p.c)); a.scale.set(ss.x * 0.62, ss.y * 0.95, ss.z * 0.06); g.add(a); g.add(ell(0, ss.x * 0.12, 0, -ss.y * 0.15, ss.z * 0.05, 1.4, 0.8, 0.3, soft(0xa87a52)));
        attach(spine, g, new THREE.Vector3(sc.x, sc.y - ss.y * 0.15, sw.max.z - ss.z * 0.05));
      } else if (p.t === 'buttons') { // 카디건 단추
        for (let i = 0; i < 3; i++) g.add(ell(0, ss.x * 0.05, 0, ss.y * (0.2 - i * 0.22), 0, 1, 1, 0.5, soft(p.c)));
        attach(spine, g, new THREE.Vector3(sc.x, sc.y, sw.max.z));
      } else if (p.t === 'bag') {   // 편지 가방: 허리 옆 상자 + 덮개 + 어깨끈 + 편지
        const b = mesh(BOX, soft(p.c)); b.scale.set(ss.x * 0.22, ss.y * 0.42, ss.z * 0.5); g.add(b);
        const f = mesh(BOX, soft(0x5a3a22), 0, ss.y * 0.16, 0); f.scale.set(ss.x * 0.23, ss.y * 0.12, ss.z * 0.52); g.add(f);
        const l = mesh(BOX, soft(0xf6f1e4), 0, ss.y * 0.24, 0); l.scale.set(ss.x * 0.04, ss.y * 0.14, ss.z * 0.34); g.add(l);
        const st = mesh(BOX, soft(0x5a3a22), -ss.x * 0.4, ss.y * 0.55, 0); st.scale.set(ss.x * 0.07, ss.y * 1.25, ss.z * 1.04); st.rotation.z = -0.62; g.add(st);
        attach(spine, g, new THREE.Vector3(sw.max.x + ss.x * 0.05, sc.y - ss.y * 0.25, sc.z));
      } else if (p.t === 'cane') {  // 지팡이: 손에 쥔 막대 + 둥근 손잡이
        const hand = boneOf(root, 'handr'); if (!hand) continue; const hp = hand.getWorldPosition(new THREE.Vector3()), H = hp.y * 1.05;
        const s = mesh(CYL, soft(p.c), 0, -H / 2, 0); s.scale.set(fs.x * 0.035, H, fs.x * 0.035); g.add(s);
        const k = mesh(arcG(Math.PI, 0.3), soft(p.c), -fs.x * 0.06, 0, 0); k.scale.setScalar(fs.x * 0.06); g.add(k);
        attach(hand, g, hp.clone().add(new THREE.Vector3(0, 0, fs.z * 0.05)));
      }
    }
  }
  // 상점 옷(주인공): 귀마개·목도리·장갑. 처음엔 숨겨 두고 wrap.userData.wear(id)로 보이게 한다 (좌표는 키 1.4 주인공 기준)
  function wearables(wrap, root, head) {
    const V = (x, y, z) => new THREE.Vector3(x, y, z), RED = 0xc8343a, CREAM = 0xf7efe0, W = {};
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g2 = cv.getContext('2d');   // 체크무늬 (목도리 꼬리)
    g2.fillStyle = '#c8343a'; g2.fillRect(0, 0, 64, 64); g2.fillStyle = '#9e2129';
    for (let i = 0; i < 64; i += 32) { g2.fillRect(i + 8, 0, 12, 64); g2.fillRect(0, i + 8, 64, 12); }
    g2.fillStyle = 'rgba(255,236,220,.55)'; for (let i = 0; i < 64; i += 32) { g2.fillRect(i + 26, 0, 3, 64); g2.fillRect(0, i + 26, 64, 3); }
    const plaid = new THREE.CanvasTexture(cv); plaid.colorSpace = THREE.SRGBColorSpace; plaid.wrapS = plaid.wrapT = THREE.RepeatWrapping; plaid.repeat.set(1, 2.5);
    const plaidM = warm(new THREE.MeshToonMaterial({ color: 0xffffff, map: plaid }));
    // 귀마개: 양쪽 복슬 귀덮개 + 머리 위로 넘어가는 빨간 띠
    const em = new THREE.Group();
    for (const sd of [-1, 1]) { em.add(ell(CREAM, 0.15, sd * 0.47, 1.06, 0.12, 0.62, 1, 1)); em.add(ell(0xe2c3a8, 0.1, sd * 0.545, 1.06, 0.12, 0.3, 1, 1)); }
    const band = mesh(geo('band', () => new THREE.TorusGeometry(1, 0.1, 8, 28, Math.PI)), soft(RED), 0, 1.06, 0.1); band.scale.setScalar(0.48); em.add(band);
    attach(head, em, V(0, 0, 0)); W.earmuff = em;
    // 목도리: 원래 목도리를 빨갛게 + 앞으로 늘어진 체크무늬 꼬리 두 개와 술
    const sc = new THREE.Group(), scarfMesh = root.getObjectByName('Scarf');
    for (const [x, len, rz] of [[0.02, 0.26, 0.04], [0.15, 0.2, -0.1]]) {
      const t = mesh(BOX, plaidM, x, 0.56 - len / 2, 0.41); t.scale.set(0.13, len, 0.05); t.rotation.z = rz; sc.add(t);
      for (let k = 0; k < 4; k++) sc.add(ell(CREAM, 0.02, x - 0.045 + k * 0.03 + Math.sin(rz) * len / 2, 0.56 - len - 0.015, 0.41, 1, 1.6, 1));
    }
    attach(root, sc, V(0, 0, 0));
    W.scarf = sc; sc.userData.onWear = () => scarfMesh && scarfMesh.material.color.set(RED);
    // 장갑: 실제 손(base_body에서 손 뼈에 붙은 꼭짓점) 크기·위치에 맞춰 손을 감싸는 벙어리장갑 + 엄지 + 손목 털
    const mits = [], body = root.getObjectByName('base_body'); body.updateMatrixWorld(true);
    const si = body.geometry.attributes.skinIndex, sw = body.geometry.attributes.skinWeight, pv = new THREE.Vector3();
    for (const bn of ['handl', 'handr']) {
      const bi = body.skeleton.bones.findIndex(b => b.name === bn), bone = body.skeleton.bones[bi], hb = new THREE.Box3();   // 같은 이름의 중복 뼈가 있어서 실제로 피부를 움직이는 뼈를 쓴다
      for (let i = 0; i < si.count; i++) for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === bi && sw.getComponent(i, k) > 0.5) hb.expandByPoint(body.getVertexPosition(i, pv).applyMatrix4(body.matrixWorld));
      if (hb.isEmpty()) continue;
      const c = hb.getCenter(new THREE.Vector3()), z = hb.getSize(new THREE.Vector3()), sd = Math.sign(c.x), m = new THREE.Group();
      m.add(ell(0xf3e4d4, 1, c.x, c.y - z.y * 0.04, c.z, z.x * 0.62, z.y * 0.62, z.z * 0.6));                  // 손 전체를 덮는 크림색 장갑 (빨간 스웨터와 구분)
      m.add(ell(RED, 1, c.x, c.y - z.y * 0.04, c.z, z.x * 0.635, z.y * 0.14, z.z * 0.615));                      // 빨간 줄무늬
      m.add(ell(0xf3e4d4, 1, c.x - sd * z.x * 0.45, c.y + z.y * 0.05, c.z + z.z * 0.3, z.x * 0.22, z.y * 0.28, z.z * 0.2));   // 엄지
      m.add(ell(0xffffff, 1, c.x, hb.max.y - z.y * 0.08, c.z, z.x * 0.68, z.y * 0.22, z.z * 0.66));               // 손목 털
      attach(bone, m, V(0, 0, 0)); mits.push(m);
    }
    W.mitten = { set visible(v) { for (const m of mits) m.visible = v; } };
    for (const k in W) W[k].visible = false;
    wrap.userData.wear = id => { const w = W[id]; if (!w) return; w.visible = true; w.userData?.onWear?.(); };
  }
  const sheepWith = (c = {}) => () => {
    const o = dup(sheep);
    o.traverse(m => {
      if (!m.isMesh) return; m.material = m.material.clone(); m.receiveShadow = false;
      const col = { fur: c.fur, sweater: c.sweater, Scarf: c.scarf, base_body: c.skin, ears: c.skin, Horns: c.horn }[m.name];
      if (col != null) { m.material.color.set(col); m.material.userData.tinted = false; }
      if (m.material.isMeshToonMaterial) warm(m.material);   // 복제 재질(FBX 원래 재질 기반)도 같은 자체광·그라데이션·림 (바꾼 색에 맞춰 다시)
    });
    if (c.horns) reshapeHorns(o, c.horns);
    return finish(o, SHEEP_PARTS, c.h || 1.3, { clip: sheepIdle.animations[0], wide: c.wide, bones: c.bones, clay: c.clay, after: (w, r) => {
      const head = headOf(r);
      if (c.face) { const pre = new Set(); w.traverse(o => pre.add(o)); buildFace(w, r, c.face, head); w.traverse(o => { if (!pre.has(o)) o.userData.faceFx = true; }); }   // 표정 소품(볼·눈썹·눈물 등) 표시
      if (c.props) props(w, r, c.props, head);
      if (c.wear) wearables(w, r, head);
      if (c.clay) toClay(w, r, c.h || 1.3, c.soft);
    } });
  };

  // ---------- NPC별 디자인 (나이·성격·직업): 같은 모델에 파라미터만 다르게
  const DESIGN = {
    kid: { h: 0.98, wide: 1.05, bones: { headx: 1.28, arm_stretchl: 0.82, arm_stretchr: 0.82 }, fur: 0xf3ead6, skin: 0xe8c9a0, sweater: 0x8cc8ec, scarf: 0xf2c94c,
      horns: { s: 0.55, flat: 0.8 }, face: { cheek: true, tears: true } },
    grandma: { h: 1.17, wide: 1.16, fur: 0xdedad5, skin: 0xecc9b0, sweater: 0xe9a3b5, scarf: 0x7d3f7a, horns: { s: 0.6, droop: 1.1 },
      face: { cheek: true, cheekDrop: 0.8, wrinkle: true, glasses: true }, props: [{ t: 'buttons', c: 0xf6efe0 }, { t: 'cane', c: 0x7a4e2c }] },
    postman: { h: 1.5, wide: 1.14, bones: { headx: 1.06 }, fur: 0x7a5236, skin: 0xb9814f, sweater: 0x2c3e6b, scarf: 0xd8b04a, horn: 0x4a2e1a, horns: { s: 1.3 },
      face: { brow: { thick: 0.3, tilt: -0.12 }, mustache: true }, props: [{ t: 'cap', c: 0x24335c }, { t: 'bag', c: 0x8a5a32 }] },
    cafe: { h: 1.32, wide: 0.88, fur: 0xfbecd2, skin: 0xf6dcc6, sweater: 0xf3efe6, scarf: 0x8a5a3a, horns: { s: 0.6 },
      face: { cheek: true }, props: [{ t: 'apron', c: 0x8a5a3a }, { t: 'beret', c: 0x7a3b2e }] },
    prankster: { h: 1.1, fur: 0x8a4a2a, skin: 0xe39a62, sweater: 0x3d8a4a, scarf: 0xc8453a, horns: { sL: 1.15, sR: 0.65, droop: 0.2 },
      face: { brow: { thick: 0.16, up: 0.18, asym: 0.2, rotL: 0.35, rotR: -0.15 } }, props: [{ t: 'beanie', c: 0xe0a030, c2: 0x2f5ea8 }] },
  };

  // ---------- 눈사람 포포: 눈덩이 3단 + 당근 코 + 단추 눈 + 볼터치 + 파란 목도리 + 검은 모자 (neutral / happy 표정)
  function snowman() {
    const wrap = new THREE.Group(), g = new THREE.Group(); wrap.add(g);
    const w = 0xf6f9ff; g.add(ell(w, 0.5, 0, 0.5, 0)); g.add(ell(w, 0.36, 0, 1.15, 0)); g.add(ell(w, 0.28, 0, 1.6, 0));
    const neu = new THREE.Group(), hap = new THREE.Group(); g.add(neu, hap); hap.visible = false;
    for (const s of [-1, 1]) {
      neu.add(ell(0, 0.04, s * 0.1, 1.67, 0.245, 1, 1.1, 0.5, flat(0x1c1620))); neu.add(ell(0, 0.012, s * 0.1 + 0.012, 1.685, 0.265, 1, 1, 0.5, flat(0xffffff)));
      hap.add(arc(0x1c1620, 0.035, s * 0.1, 1.66, 0.25, 0, Math.PI, 0.3));
      g.add(ell(0, 0.05, s * 0.17, 1.56, 0.22, 1.3, 0.8, 0.4, flat(0xf2a0a0, 0.8)));
    }
    neu.add(arc(0x3a2a24, 0.07, 0, 1.53, 0.255, Math.PI + 0.35, Math.PI - 0.7, 0.18)); hap.add(arc(0x3a2a24, 0.09, 0, 1.53, 0.255, Math.PI, Math.PI, 0.22));
    const nose = ell(0xf08a24, 0.04, 0, 1.6, 0.31, 1, 1, 2.4); g.add(nose);
    for (let i = 0; i < 3; i++) g.add(ell(0x1c1620, 0.035, 0, 0.9 + i * 0.22, 0.34 - i * 0.01));
    for (const s of [-1, 1]) { const a = mesh(CYL, soft(0x6b4528), s * 0.55, 1.1, 0); a.scale.set(0.022, 0.7, 0.022); a.rotation.z = s * 1.0; g.add(a); }
    g.add(ell(0x3f7fd0, 0.3, 0, 1.36, 0, 1, 0.2, 1)); const tl = mesh(BOX, soft(0x3f7fd0), 0.12, 1.22, 0.24); tl.scale.set(0.09, 0.26, 0.04); tl.rotation.z = 0.15; g.add(tl);
    const hat = mesh(CYL, soft(0x1c1a22), 0, 1.98, 0); hat.scale.set(0.2, 0.3, 0.2); g.add(hat); const brim = mesh(CYL, soft(0x1c1a22), 0, 1.84, 0); brim.scale.set(0.34, 0.04, 0.34); g.add(brim);
    const band = mesh(CYL, soft(0xb85a4a), 0, 1.88, 0); band.scale.set(0.205, 0.06, 0.205); g.add(band);
    { const U = { base: { value: 0 }, h: { value: 2.1 } }, wp = new THREE.Vector3();   // 점토 재질 + 부드러운 외곽선 (양 캐릭터와 같은 규칙)
      wrap.traverse(o => { if (o.isMesh && o.material?.isMeshToonMaterial) o.material = clayMat(o.material, { ...U, key: 'snow' + o.material.uuid, bright: CLAY.hero, char: true }); });
      g.children[0].onBeforeRender = () => { U.base.value = wrap.getWorldPosition(wp).y; }; charOutline(wrap, true); }
    let ph = Math.random() * 6;
    wrap.userData.update = (dt, t, moving) => { ph += dt * (moving ? 9 : 2); g.scale.y = 1 + Math.sin(ph) * 0.012; g.rotation.z = Math.sin(ph * 0.5) * 0.02; g.position.y = moving ? Math.abs(Math.sin(ph)) * 0.07 : 0; };
    wrap.userData.expr = { neutral: neu, happy: hap };
    wrap.userData.setExpr = name => { for (const k in wrap.userData.expr) wrap.userData.expr[k].visible = k === name; };
    return wrap;
  }

  return {
    heroM: sheepWith({ fur: 0xf3e2c4, skin: 0xd39257, sweater: 0xa81e2c, scarf: 0xf2eee6, h: 1.4, wear: true, clay: true, soft: true }),   // 주인공 양 (붉은 스웨터)
    npc: id => id === 'popo' ? snowman() : sheepWith({ ...DESIGN[id], clay: true, soft: SOFT.npc })(),
    clay: (m, o = {}) => clayMat(m, { char: true, ...o }), edgeMat: () => edgeMat(CLAY.cEdgeT * 1.25, true, CLAY.cEdge), setLamps: ps => { ps.slice(0, 16).forEach((p, i) => CU.uLamps.value[i].copy(p)); CU.uLampN.value = Math.min(16, ps.length); },
  };
}
