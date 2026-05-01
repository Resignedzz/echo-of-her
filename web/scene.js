import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// === Scene ===
const C = document.getElementById('sc');
if (!C) { console.warn('3D scene container not found'); }
const _cw = C ? C.clientWidth : 1;
const _ch = C ? C.clientHeight : 1;
const scene = new THREE.Scene();

// Fog for depth
scene.fog = new THREE.FogExp2(0x08080d, 0.08);

const cam = new THREE.PerspectiveCamera(38, Math.max(_cw,1) / Math.max(_ch,1), 0.1, 100);
cam.position.set(0, 1.3, 2.6);

const ren = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
ren.setSize(Math.max(_cw,1), Math.max(_ch,1));
ren.setPixelRatio(Math.min(devicePixelRatio, 2));
ren.toneMapping = THREE.ACESFilmicToneMapping;
ren.toneMappingExposure = 1.1;
ren.outputColorSpace = THREE.SRGBColorSpace;
ren.shadowMap.enabled = true;
ren.shadowMap.type = THREE.PCFSoftShadowMap;
C.appendChild(ren.domElement);

// Mini OrbitControls
const tgt = new THREE.Vector3(0, 0.9, 0);
const sph = { r: 2.6, th: 0, ph: Math.PI / 3 };
let md = false, mp = { x: 0, y: 0 };
function syncCam() {
  cam.position.set(tgt.x + sph.r * Math.sin(sph.ph) * Math.sin(sph.th), tgt.y + sph.r * Math.cos(sph.ph), tgt.z + sph.r * Math.sin(sph.ph) * Math.cos(sph.th));
  cam.lookAt(tgt);
}
syncCam();
ren.domElement.addEventListener('mousedown', e => { md = true; mp = { x: e.clientX, y: e.clientY }; });
ren.domElement.addEventListener('mousemove', e => { if (!md) return; sph.th -= (e.clientX - mp.x) * .005; sph.ph = Math.max(Math.PI * .2, Math.min(Math.PI * .65, sph.ph + (e.clientY - mp.y) * .005)); mp = { x: e.clientX, y: e.clientY }; syncCam(); });
ren.domElement.addEventListener('mouseup', () => md = false);
ren.domElement.addEventListener('mouseleave', () => md = false);
ren.domElement.addEventListener('wheel', e => { sph.r = Math.max(1.5, Math.min(5, sph.r + e.deltaY * .005)); syncCam(); e.preventDefault(); }, { passive: false });

// ── Lights ──
// Soft ambient
const amb = new THREE.AmbientLight(0xffeedd, 0.35);
scene.add(amb);

// Key light (warm from upper right)
const kl = new THREE.DirectionalLight(0xfff0e0, 1.0);
kl.position.set(2, 3, 2);
kl.castShadow = true;
kl.shadow.mapSize.set(1024, 1024);
kl.shadow.camera.near = 0.1;
kl.shadow.camera.far = 10;
kl.shadow.camera.left = -2;
kl.shadow.camera.right = 2;
kl.shadow.camera.top = 3;
kl.shadow.camera.bottom = -1;
kl.shadow.radius = 4;
scene.add(kl);

// Fill light (cool from left)
const fl = new THREE.DirectionalLight(0x8899bb, 0.2);
fl.position.set(-3, 1.5, -1);
scene.add(fl);

// Rim light (accent from behind)
const rl = new THREE.PointLight(0xc4a882, 0.6, 12);
rl.position.set(0, 2, -3);
scene.add(rl);

// Front fill for face
const ff = new THREE.PointLight(0xfff5ee, 0.25, 8);
ff.position.set(0, 1.2, 2.5);
scene.add(ff);

// Ground accent glow
const gglow = new THREE.PointLight(0xc4a882, 0.15, 4);
gglow.position.set(0, 0.02, 0.5);
scene.add(gglow);

// ── Ground ──
// Reflective floor with gradient
const floorMat = new THREE.MeshStandardMaterial({
  color: 0x0c0c14,
  roughness: 0.5,
  metalness: 0.3,
});
const floor = new THREE.Mesh(new THREE.CircleGeometry(4, 64), floorMat);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

// Soft glow ring on floor
const ringGeo = new THREE.RingGeometry(0.8, 1.2, 64);
const ringMat = new THREE.MeshBasicMaterial({
  color: 0xc4a882,
  transparent: true,
  opacity: 0.04,
  side: THREE.DoubleSide,
});
const ring = new THREE.Mesh(ringGeo, ringMat);
ring.rotation.x = -Math.PI / 2;
ring.position.y = 0.005;
scene.add(ring);

// ── Floating particles ──
const PARTICLE_COUNT = 80;
const particlesGeo = new THREE.BufferGeometry();
const particlePositions = new Float32Array(PARTICLE_COUNT * 3);
const particleSpeeds = new Float32Array(PARTICLE_COUNT);
for (let i = 0; i < PARTICLE_COUNT; i++) {
  particlePositions[i * 3] = (Math.random() - 0.5) * 5;
  particlePositions[i * 3 + 1] = Math.random() * 3.5;
  particlePositions[i * 3 + 2] = (Math.random() - 0.5) * 5;
  particleSpeeds[i] = 0.002 + Math.random() * 0.005;
}
particlesGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
const particlesMat = new THREE.PointsMaterial({
  color: 0xc4a882,
  size: 0.012,
  transparent: true,
  opacity: 0.4,
  blending: THREE.AdditiveBlending,
  sizeAttenuation: true,
  depthWrite: false,
});
const particles = new THREE.Points(particlesGeo, particlesMat);
scene.add(particles);

// === Character Model ===
let model = null;
let bones = { head: null, neck: null, spine: null, chest: null, jaw: null, leftEye: null, rightEye: null, hips: null };
let vI = 0, tvI = 0; // voice intensity
let mood = 'neutral';

const DEFAULT_AVATAR = '../model.glb';
const loader = new GLTFLoader();

function loadAvatar(url) {
  const ml = document.getElementById('ml');
  if (ml) ml.classList.add('visible');

  // Remove old model
  if (model) { scene.remove(model); model = null; }

  loader.load(url, gltf => {
    model = gltf.scene;
    model.scale.set(0.01, 0.01, 0.01); // RPM models are in cm
    model.position.set(0, 0, 0);

    // Auto-center: find bounding box and adjust
    const box = new THREE.Box3().setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    model.position.y -= box.min.y; // place feet on ground

    // Find bones
    bones = {};
    model.traverse(n => {
      if (n.isBone) {
        const nm = n.name.toLowerCase();
        if (nm.includes('head')) bones.head = n;
        if (nm === 'neck') bones.neck = n;
        if (nm.includes('spine') && !nm.includes('1') && !nm.includes('2')) bones.spine = n;
        if (nm === 'spine1' || nm === 'chest') bones.chest = n;
        if (nm === 'spine2' || nm === 'upperchest') bones.upperChest = n;
        if (nm === 'jaw') bones.jaw = n;
        if (nm.includes('lefteye') || nm === 'left_eye') bones.leftEye = n;
        if (nm.includes('righteye') || nm === 'right_eye') bones.rightEye = n;
        if (nm === 'hips') bones.hips = n;
      }
    });

    // Enable shadows, optimize materials
    model.traverse(n => {
      if (n.isMesh) {
        n.castShadow = true;
        if (n.material) n.material.needsUpdate = true;
      }
    });

    scene.add(model);
    if (ml) ml.classList.remove('visible');

    // Animate scale-in
    const start = performance.now();
    function scaleIn() {
      const p = Math.min(1, (performance.now() - start) / 800);
      const ease = 1 - Math.pow(1 - p, 3);
      model.scale.setScalar(ease);
      if (p < 1) requestAnimationFrame(scaleIn);
    }
    scaleIn();

    console.log('Avatar loaded:', url);
    console.log('Bones found:', Object.keys(bones).filter(k => bones[k]));

  }, undefined, err => {
    console.error('Avatar load failed:', err);
    if (ml) ml.classList.remove('visible');
    // Fallback: create placeholder
    createPlaceholder();
  });
}

// Placeholder fallback
let placeholder = null;
function createPlaceholder() {
  if (placeholder) return;
  const g = new THREE.Group();
  const bm = new THREE.MeshPhysicalMaterial({ color: 0x1a1520, roughness: 0.3, metalness: 0.1, transmission: 0.3, thickness: 0.5, clearcoat: 1, clearcoatRoughness: 0.1, side: THREE.DoubleSide });
  const b = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 1.4, 32, 1, true), bm); b.position.y = 0.7; g.add(b);
  const h = new THREE.Mesh(new THREE.SphereGeometry(0.2, 32, 32), bm.clone()); h.position.y = 1.6; g.add(h);
  const pg = new THREE.BufferGeometry(), pp = new Float32Array(600);
  for (let i = 0; i < 200; i++) { const th = Math.random()*Math.PI*2, ph = Math.random()*Math.PI, r = .5+Math.random()*.8; pp[i*3] = r*Math.sin(ph)*Math.cos(th); pp[i*3+1] = .5+r*Math.cos(ph); pp[i*3+2] = r*Math.sin(ph)*Math.sin(th); }
  pg.setAttribute('position', new THREE.BufferAttribute(pp, 3));
  const pm = new THREE.PointsMaterial({ color: 0xc4a882, size: 0.015, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, sizeAttenuation: true });
  g.add(new THREE.Points(pg, pm));
  scene.add(g);
  placeholder = g;
  model = g;
}

// === Animation Loop ===
const clock = new THREE.Clock();
let _prevT = 0;

function animate() {
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();
  vI += (tvI - vI) * 0.1;

  if (model && !placeholder) {
    // Breathing
    const br = 1.5 + vI * 2;
    const breathe = Math.sin(t * br) * 0.003;
    if (bones.spine) bones.spine.rotation.x = breathe;
    if (bones.chest) bones.chest.rotation.x = breathe * 0.8;

    // Head subtle sway
    if (bones.head) {
      bones.head.rotation.y = Math.sin(t * 0.5) * 0.06;
      bones.head.rotation.z = Math.sin(t * 0.7) * 0.02;
      // Talking head bob
      bones.head.rotation.x = vI * Math.sin(t * 8) * 0.04;
    }
    if (bones.neck) {
      bones.neck.rotation.y = Math.sin(t * 0.5) * 0.03;
    }

    // Jaw for speaking
    if (bones.jaw) {
      const jawOpen = vI * 0.15 * (0.5 + 0.5 * Math.sin(t * 12));
      bones.jaw.rotation.x = -jawOpen;
    }

    // Eye subtle movement
    if (bones.leftEye) bones.leftEye.rotation.y = Math.sin(t * 0.3) * 0.05;
    if (bones.rightEye) bones.rightEye.rotation.y = Math.sin(t * 0.3 + 0.5) * 0.05;

    // Subtle body sway
    if (bones.hips) {
      bones.hips.rotation.y = Math.sin(t * 0.4) * 0.01;
      bones.hips.position.y = Math.sin(t * br) * 0.002;
    }
  } else if (placeholder) {
    // Simple placeholder animation
    const br = 1.5 + vI * 2, ba = 0.01 + vI * 0.02;
    const breathe = Math.sin(t * br) * ba;
    placeholder.children[0].scale.set(1 + vI * .03, 1 + breathe, 1 + vI * .03);
    placeholder.children[0].position.y = 0.7 + breathe * 0.5;
    placeholder.children[1].rotation.y = Math.sin(t * 0.5) * 0.08;
    placeholder.children[1].rotation.x = vI * Math.sin(t * 8) * 0.06;
  }

  // Mood lighting
  const mc = { happy: 0xffcc77, thinking: 0x8888cc, sad: 0x6688aa, neutral: 0xc4a882 };
  rl.color.lerp(new THREE.Color(mc[mood] || 0xc4a882), 0.02);
  rl.intensity = 0.5 + vI * 0.6;

  // ── 各系统更新 ──
  const dt = t - _prevT; _prevT = t;
  if (model && !placeholder) {
    PoseSystem.apply(t);      // 姿态偏移（在 idle 之后叠加）
    AnimationPresets.update(t); // 预设动作
    ExpressionSystem.update(t, dt); // 眨眼 + 情绪表情
  }

  // ── Floating particles ──
  const pos = particlesGeo.attributes.position.array;
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    pos[i * 3 + 1] += particleSpeeds[i];
    pos[i * 3] += Math.sin(t * 0.3 + i) * 0.0003;
    if (pos[i * 3 + 1] > 3.5) {
      pos[i * 3 + 1] = -0.2;
      pos[i * 3] = (Math.random() - 0.5) * 5;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 5;
    }
  }
  particlesGeo.attributes.position.needsUpdate = true;

  // Floor glow ring pulse
  ring.material.opacity = 0.03 + Math.sin(t * 0.8) * 0.015;

  // Ground glow breathes with voice
  gglow.intensity = 0.12 + vI * 0.15 + Math.sin(t * 1.2) * 0.03;

  ren.render(scene, cam);
}
animate();

window.addEventListener('resize', () => {
  const w = C.clientWidth, h = C.clientHeight;
  if (w < 1 || h < 1) return; // collapsed panel
  cam.aspect = w / h;
  cam.updateProjectionMatrix();
  ren.setSize(w, h);
});

// Expose to window
window.setMood = m => { mood = m; setTimeout(() => mood = 'neutral', 5000); };
window.setVoiceIntensity = v => { tvI = Math.max(0, Math.min(1, v)); };
window.loadAvatar = loadAvatar;

// ========== 辅助：扩展骨骼查找 ==========
function findBone(...patterns) {
  let result = null;
  if (!model) return null;
  model.traverse(n => {
    if (n.isBone && !result) {
      const nm = n.name.toLowerCase();
      for (const p of patterns) {
        if (nm.includes(p.toLowerCase())) { result = n; break; }
      }
    }
  });
  return result;
}

// 缓存更多骨骼（arm/leg 等）
function cacheBones() {
  if (!model) return;
  const f = (...p) => findBone(...p);
  bones.rightArm = f('RightArm');
  bones.leftArm = f('LeftArm');
  bones.rightForeArm = f('RightForeArm');
  bones.leftForeArm = f('LeftForeArm');
  bones.rightHand = f('RightHand');
  bones.leftHand = f('LeftHand');
  bones.rightUpLeg = f('RightUpLeg');
  bones.leftUpLeg = f('LeftUpLeg');
  bones.rightLeg = f('RightLeg');
  bones.leftLeg = f('LeftLeg');
  bones.rightFoot = f('RightFoot');
  bones.leftFoot = f('LeftFoot');
  bones.spine2 = bones.spine2 || f('Spine2', 'UpperChest');
  console.log('Bones cached:', Object.keys(bones).filter(k => bones[k]).length);
}

// 包装 loadAvatar，加载后缓存骨骼 + 初始化换装
const _origLoadAvatar = loadAvatar;
loadAvatar = function(url) {
  _origLoadAvatar(url);
  setTimeout(() => { cacheBones(); ColorCustomizer.init(); ExpressionSystem.findMorphMesh(); }, 200);
};

// ========== 1. 预设动作系统 (AnimationPresets) ==========
const AnimationPresets = (() => {
  let current = null, startTime = 0, duration = 0;
  // 保存动画开始时的骨骼 rotation（作为基准）
  const baseRot = new Map();
  const gb = (...names) => { for (const n of names) if (bones[n]) return bones[n]; return null; };
  const ease = t => t < 0.5 ? 2*t*t : 1-Math.pow(-2*t+2,2)/2;

  function saveBase() {
    baseRot.clear();
    for (const b of Object.values(bones)) if (b) baseRot.set(b, b.rotation.clone());
  }

  const actions = {
    // 挥手：右臂抬起 + 前臂来回摆
    wave(el) {
      const s = gb('rightArm'), f = gb('rightForeArm');
      if (s) { s.rotation.z = -2.5 + Math.sin(el * 8) * 0.15; s.rotation.x = -0.3 + Math.sin(el * 6) * 0.2; }
      if (f) { f.rotation.x = -0.4 + Math.sin(el * 10) * 0.35; }
    },
    // 点头
    nod(el) {
      const h = gb('head');
      if (h) h.rotation.x = (baseRot.get(h)?.x || 0) + Math.sin(el * Math.PI * 3) * 0.15;
    },
    // 摇头
    shake(el) {
      const h = gb('head');
      if (h) h.rotation.y = (baseRot.get(h)?.y || 0) + Math.sin(el * Math.PI * 4) * 0.2;
    },
    // 害羞：低头 + 偏头
    shy(el, total) {
      const p = ease(Math.min(el / (total * 0.4), 1)) * (1 - ease(Math.max(0, (el - total * 0.6) / (total * 0.4))));
      const h = gb('head'), nk = gb('neck');
      if (h) { h.rotation.x = (baseRot.get(h)?.x || 0) + p * 0.2; h.rotation.z = (baseRot.get(h)?.z || 0) + p * 0.1; }
      if (nk) nk.rotation.z = (baseRot.get(nk)?.z || 0) + p * 0.08;
    },
    // 思考：歪头 + 抬手
    think(el, total) {
      const p = ease(Math.min(el / (total * 0.35), 1)) * (1 - ease(Math.max(0, (el - total * 0.7) / (total * 0.3))));
      const h = gb('head'), s = gb('rightArm'), f = gb('rightForeArm');
      if (h) { h.rotation.z = (baseRot.get(h)?.z || 0) + p * 0.12; h.rotation.y = (baseRot.get(h)?.y || 0) + p * 0.1; }
      if (s) { s.rotation.z = (baseRot.get(s)?.z || 0) + p * (-0.8); s.rotation.x = (baseRot.get(s)?.x || 0) + p * (-0.5); }
      if (f) { f.rotation.x = (baseRot.get(f)?.x || 0) + p * (-1.2); f.rotation.z = (baseRot.get(f)?.z || 0) + p * 0.3; }
    },
    // 拍手
    clap(el) {
      const cycle = Math.abs(Math.sin(el * Math.PI * 5));
      const la = gb('leftArm'), ra = gb('rightArm'), lf = gb('leftForeArm'), rf = gb('rightForeArm');
      if (la) { la.rotation.z = 0.3 + cycle * 0.3; la.rotation.x = (baseRot.get(la)?.x || 0) + (-0.8 - cycle * 0.4); }
      if (ra) { ra.rotation.z = -0.3 - cycle * 0.3; ra.rotation.x = (baseRot.get(ra)?.x || 0) + (-0.8 - cycle * 0.4); }
      if (lf) lf.rotation.x = (baseRot.get(lf)?.x || 0) + (-1.0 + cycle * 0.3);
      if (rf) rf.rotation.x = (baseRot.get(rf)?.x || 0) + (-1.0 + cycle * 0.3);
    }
  };

  function update(t) {
    if (!current) return;
    const el = t - startTime;
    if (el >= duration) { resetBones(); current = null; return; }
    const fn = actions[current];
    if (fn) fn(el, duration);
  }

  function resetBones() { baseRot.forEach((rot, b) => b.rotation.copy(rot)); }

  function play(name) {
    if (!actions[name] || !model || placeholder) return;
    saveBase();
    current = name;
    startTime = clock.getElapsedTime();
    duration = name === 'clap' ? 2 : 1.8;
  }

  return { update, play };
})();
window.playAction = name => AnimationPresets.play(name);

// ========== 2. 表情系统 (ExpressionSystem) ==========
const ExpressionSystem = (() => {
  let blinkTimer = 0, nextBlink = 2 + Math.random() * 3;
  let blinking = false, blinkStart = 0;
  const BLINK_DUR = 0.15;
  let morphMesh = null;
  let currentMoodExpr = 'neutral', exprBlend = 0;

  function findMorphMeshFn() {
    if (!model) return;
    morphMesh = null;
    model.traverse(n => { if (n.isMesh && n.morphTargetDictionary && !morphMesh) morphMesh = n; });
    if (morphMesh) console.log('Morph mesh found:', morphMesh.name, Object.keys(morphMesh.morphTargetDictionary).slice(0, 10));
  }

  function setMorph(name, val) {
    if (!morphMesh) return;
    const idx = morphMesh.morphTargetDictionary[name];
    if (idx !== undefined) morphMesh.morphTargetInfluences[idx] = val;
  }

  const moodExprs = {
    happy: v => { setMorph('mouthSmile', v * 0.6); setMorph('browInnerUp', v * 0.2); },
    sad: v => { setMorph('browDownLeft', v * 0.4); setMorph('browDownRight', v * 0.4); setMorph('mouthFrown', v * 0.3); },
    thinking: v => { setMorph('browInnerUp', v * 0.3); },
    embarrassed: v => { setMorph('browDownLeft', v * 0.3); }
  };

  function setMoodExpr(m) { currentMoodExpr = moodExprs[m] ? m : 'neutral'; exprBlend = moodExprs[m] ? 1 : 0; }

  function triggerExpression(name) {
    currentMoodExpr = moodExprs[name] ? name : 'neutral';
    exprBlend = 1;
    setTimeout(() => { currentMoodExpr = 'neutral'; }, 3000);
  }

  function update(t, dt) {
    if (!model || placeholder) return;
    // 眨眼
    blinkTimer += dt;
    if (!blinking && blinkTimer >= nextBlink) {
      blinking = true; blinkStart = t; blinkTimer = 0;
      nextBlink = 2 + Math.random() * 3;
    }
    if (blinking) {
      const bp = t - blinkStart;
      if (bp < BLINK_DUR) {
        const c = Math.sin(bp / BLINK_DUR * Math.PI);
        if (bones.leftEye) bones.leftEye.scale.y = 1 - c * 0.8;
        if (bones.rightEye) bones.rightEye.scale.y = 1 - c * 0.8;
      } else {
        blinking = false;
        if (bones.leftEye) bones.leftEye.scale.y = 1;
        if (bones.rightEye) bones.rightEye.scale.y = 1;
      }
    }
    // 情绪表情（morphTargets 优先，骨骼为辅）
    const fn = moodExprs[currentMoodExpr];
    if (fn) fn(exprBlend);
    // 骨骼辅助
    if (bones.head && exprBlend > 0.01) {
      const off = currentMoodExpr === 'sad' ? 0.06 : currentMoodExpr === 'embarrassed' ? 0.1 : 0;
      const zz = currentMoodExpr === 'thinking' ? 0.08 : currentMoodExpr === 'embarrassed' ? 0.1 : 0;
      const yy = currentMoodExpr === 'thinking' ? 0.06 : 0;
      bones.head.rotation.x += off * exprBlend;
      bones.head.rotation.z += zz * exprBlend;
      bones.head.rotation.y += yy * exprBlend;
    }
    // 表情衰减
    if (currentMoodExpr === 'neutral') exprBlend *= 0.95;
  }

  // 跟随 mood
  const origSetMood = window.setMood;
  window.setMood = m => { origSetMood(m); setMoodExpr(m); };

  return { update, trigger: triggerExpression, findMorphMesh: findMorphMeshFn };
})();
window.setExpression = name => ExpressionSystem.trigger(name);

// ========== 3. 换装换色系统 (ColorCustomizer) ==========
const ColorCustomizer = (() => {
  const PRESETS = {
    hair:  ['#1a1a2e', '#4a3728', '#c4a882', '#e8d5b7', '#8B4513', '#d4a574', '#2c1810'],
    cloth: ['#1a1a2e', '#2d2d3d', '#c4a882', '#dc5050', '#4a6fa5', '#5b7553', '#8b5e83'],
    skin:  ['#ffdab9', '#f5d0a9', '#e8b88a', '#d4a574', '#c49a6c', '#8d6e4c', '#6b4f3a']
  };
  const KWS = {
    hair:  ['hair'],
    cloth: ['outfit', 'cloth', 'clothing', 'shirt', 'pant', 'shoe', 'wear'],
    skin:  ['body', 'skin']
  };
  let matMap = { hair: [], cloth: [], skin: [] };

  function init() {
    if (!model) return;
    matMap = { hair: [], cloth: [], skin: [] };
    model.traverse(n => {
      if (!n.isMesh || !n.material) return;
      const nm = (n.name + ' ' + (n.material.name || '')).toLowerCase();
      if (KWS.hair.some(k => nm.includes(k))) matMap.hair.push(n.material);
      else if (KWS.cloth.some(k => nm.includes(k))) matMap.cloth.push(n.material);
      else matMap.skin.push(n.material);
    });
    buildUI();
    // 恢复保存的颜色
    const saved = JSON.parse(localStorage.getItem('eoh_colors') || 'null');
    if (saved) for (const cat of ['hair', 'cloth', 'skin']) if (saved[cat]) setColor(cat, saved[cat]);
  }

  function setColor(cat, color) {
    matMap[cat].forEach(m => m.color.set(color));
    const saved = JSON.parse(localStorage.getItem('eoh_colors') || '{}');
    saved[cat] = color;
    localStorage.setItem('eoh_colors', JSON.stringify(saved));
  }

  function buildUI() {
    [{ k: 'hair', id: 'hairColors' }, { k: 'cloth', id: 'clothColors' }, { k: 'skin', id: 'skinColors' }].forEach(({ k, id }) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.innerHTML = '';
      PRESETS[k].forEach(c => {
        const s = document.createElement('div');
        s.className = 'sp-swatch'; s.style.background = c;
        s.onclick = () => { setColor(k, c); el.querySelectorAll('.sp-swatch').forEach(x => x.classList.remove('active')); s.classList.add('active'); };
        el.appendChild(s);
      });
      const inp = document.createElement('input');
      inp.type = 'color'; inp.className = 'sp-custom'; inp.value = PRESETS[k][1];
      inp.oninput = () => { setColor(k, inp.value); el.querySelectorAll('.sp-swatch').forEach(x => x.classList.remove('active')); };
      el.appendChild(inp);
    });
  }

  return { init };
})();

// ColorCustomizer.init() will be called from loadAvatar — buildUI checks for element existence

// ========== 4. 多姿态系统 (PoseSystem) ==========
const PoseSystem = (() => {
  let current = 'stand';
  // 当前偏移（每帧平滑）
  const off = {
    hips:      { rx: 0, ry: 0, rz: 0, px: 0, py: 0, pz: 0 },
    spine:     { rx: 0, ry: 0, rz: 0 },
    chest:     { rx: 0, ry: 0, rz: 0 },
    leftUpLeg: { rx: 0, ry: 0, rz: 0 },
    rightUpLeg:{ rx: 0, ry: 0, rz: 0 },
    leftLeg:   { rx: 0, ry: 0, rz: 0 },
    rightLeg:  { rx: 0, ry: 0, rz: 0 },
    leftArm:   { rx: 0, ry: 0, rz: 0 },
    rightArm:  { rx: 0, ry: 0, rz: 0 }
  };
  let target = null; // 目标偏移

  const poseData = {
    stand: null, // 全零
    sit: {
      hips:      { rx: 0.9, ry: 0, rz: 0, px: 0, py: -0.45, pz: 0.05 },
      spine:     { rx: -0.1, ry: 0, rz: 0 },
      chest:     { rx: -0.05, ry: 0, rz: 0 },
      leftUpLeg: { rx: -1.6, ry: 0, rz: 0.05 },
      rightUpLeg:{ rx: -1.6, ry: 0, rz: -0.05 },
      leftLeg:   { rx: 1.6, ry: 0, rz: 0 },
      rightLeg:  { rx: 1.6, ry: 0, rz: 0 }
    },
    lean: {
      hips:      { rx: 0.05, ry: 0.08, rz: 0.1, px: -0.05, py: 0, pz: 0.02 },
      spine:     { rx: -0.08, ry: 0, rz: 0.05 },
      chest:     { rx: -0.05, ry: 0.05, rz: 0.08 },
      leftArm:   { rx: 0, ry: 0, rz: 0.15 },
      rightArm:  { rx: 0, ry: 0, rz: -0.15 },
      rightUpLeg:{ rx: 0.02, ry: 0, rz: -0.05 }
    }
  };

  // 创建零偏移
  for (const k of Object.keys(off)) poseData.stand = poseData.stand || {};
  poseData.stand = JSON.parse(JSON.stringify(off));

  function setPose(name) {
    if (!poseData[name] || name === current) return;
    current = name;
    target = poseData[name];
    document.querySelectorAll('.sp-pose-btn').forEach(b => b.classList.toggle('active', b.dataset.pose === name));
  }

  function apply(t) {
    const speed = 3; // lerp 速度
    for (const boneName of Object.keys(off)) {
      const b = bones[boneName];
      if (!b) continue;
      const cur = off[boneName];
      const tgt = target ? (target[boneName] || cur) : cur;
      // 位置偏移
      if ('px' in tgt) {
        b.position.x += (tgt.px - cur.px) * speed * 0.016;
        b.position.y += (tgt.py - cur.py) * speed * 0.016;
        b.position.z += (tgt.pz - cur.pz) * speed * 0.016;
        cur.px += (tgt.px - cur.px) * speed * 0.016;
        cur.py += (tgt.py - cur.py) * speed * 0.016;
        cur.pz += (tgt.pz - cur.pz) * speed * 0.016;
      }
      // 旋转偏移（叠加到 idle 值上）
      b.rotation.x += (tgt.rx - cur.rx) * speed * 0.016;
      b.rotation.y += (tgt.ry - cur.ry) * speed * 0.016;
      b.rotation.z += (tgt.rz - cur.rz) * speed * 0.016;
      cur.rx += (tgt.rx - cur.rx) * speed * 0.016;
      cur.ry += (tgt.ry - cur.ry) * speed * 0.016;
      cur.rz += (tgt.rz - cur.rz) * speed * 0.016;
    }
  }

  return { apply, setPose };
})();
window.setPose = name => PoseSystem.setPose(name);

// 姿态按钮事件
document.querySelectorAll('.sp-pose-btn').forEach(b => {
  b.addEventListener('click', () => PoseSystem.setPose(b.dataset.pose));
});
