import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const mount = document.querySelector('#dice-canvas');
const resultValue = document.querySelector('#result-value');
const resultDetail = document.querySelector('#result-detail');
const resultLabel = document.querySelector('#result-label');
const stageHint = document.querySelector('#stage-hint');
const rollButton = document.querySelector('#roll');
const rollButtonText = rollButton.querySelector('span');
const dieName = document.querySelector('#die-name');
const modifierInput = document.querySelector('#modifier');
const historyList = document.querySelector('#history');

let sides = 20;
let modifier = 0;
let rolling = false;
let dieGroup;
let currentAnimation = null;
const history = [];

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
camera.position.set(0, 2.7, 6.6);
camera.lookAt(0, 0, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
mount.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xe7e3dc, 0x35313a, 2.1));
const keyLight = new THREE.DirectionalLight(0xffe5bd, 3.1);
keyLight.position.set(-3, 5, 4);
keyLight.castShadow = true;
scene.add(keyLight);
const rimLight = new THREE.PointLight(0x9caed8, 18, 12);
rimLight.position.set(3, 1, -3);
scene.add(rimLight);

const floor = new THREE.Mesh(
  new THREE.CircleGeometry(2.2, 64),
  new THREE.MeshStandardMaterial({ color: 0x292832, roughness: 0.88, metalness: 0.05 })
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -1.22;
floor.receiveShadow = true;
scene.add(floor);

function secureRandomInt(min, max) {
  const range = max - min + 1;
  if (!Number.isSafeInteger(range) || range <= 0 || range > 0x100000000) throw new Error('Invalid dice range.');
  const ceiling = Math.floor(0x100000000 / range) * range;
  const buffer = new Uint32Array(1);
  let value;
  do {
    crypto.getRandomValues(buffer);
    value = buffer[0];
  } while (value >= ceiling);
  return min + (value % range);
}

function makeNumberSprite(value, color = '#25212a') {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = color;
  ctx.font = '700 58px Georgia';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(value), 64, 67);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: true });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.32, 0.32, 1);
  return sprite;
}

function getGeometry(n) {
  switch (n) {
    case 4: return new THREE.TetrahedronGeometry(1.12, 0);
    case 6: return new THREE.BoxGeometry(1.55, 1.55, 1.55);
    case 8: return new THREE.OctahedronGeometry(1.2, 0);
    case 10: return new THREE.DodecahedronGeometry(1.12, 0);
    case 12: return new THREE.DodecahedronGeometry(1.2, 0);
    case 20: return new THREE.IcosahedronGeometry(1.2, 0);
    case 100: return new THREE.IcosahedronGeometry(1.2, 0);
    default: return new THREE.IcosahedronGeometry(1.2, 0);
  }
}

function addFaceNumbers(group, geometry, n) {
  // Face labels are placed at the center of each polygonal face. For triangulated
  // geometry, triangles sharing the same normal are grouped into one polygon.
  const pos = geometry.getAttribute('position');
  const normalGroups = new Map();
  const temp = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(pos, i);
    const b = new THREE.Vector3().fromBufferAttribute(pos, i + 1);
    const c = new THREE.Vector3().fromBufferAttribute(pos, i + 2);
    const normal = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    const key = [normal.x, normal.y, normal.z].map(v => Math.round(v * 100)).join(',');
    if (!normalGroups.has(key)) normalGroups.set(key, { normal, points: [], count: 0 });
    const entry = normalGroups.get(key);
    entry.points.push(a, b, c);
    entry.count += 3;
  }
  const faces = [...normalGroups.values()];
  faces.sort((a, b) => {
    const aa = Math.atan2(a.normal.z, a.normal.x) + a.normal.y * 0.0001;
    const bb = Math.atan2(b.normal.z, b.normal.x) + b.normal.y * 0.0001;
    return aa - bb;
  });
  faces.forEach((face, index) => {
    const center = new THREE.Vector3();
    face.points.forEach(p => center.add(p));
    center.divideScalar(face.points.length);
    const labelValue = n === 100 ? (index % 10) * 10 : index + 1;
    const sprite = makeNumberSprite(labelValue === 0 && n === 100 ? '00' : labelValue);
    sprite.position.copy(center).addScaledVector(face.normal, 0.025);
    group.add(sprite);
  });
}

function createDie(n) {
  if (dieGroup) {
    scene.remove(dieGroup);
    dieGroup.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
      }
    });
  }
  dieGroup = new THREE.Group();
  const geometry = getGeometry(n);
  const material = new THREE.MeshStandardMaterial({
    color: 0xb99160, metalness: 0.42, roughness: 0.29,
    flatShading: true
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  dieGroup.add(mesh);
  addFaceNumbers(dieGroup, geometry, n);
  dieGroup.rotation.set(0.25, 0.4, 0.12);
  scene.add(dieGroup);
}

function resize() {
  const width = Math.max(1, mount.clientWidth);
  const height = Math.max(1, mount.clientHeight);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}
const resizeObserver = new ResizeObserver(resize);
resizeObserver.observe(mount);
resize();

function animate(now) {
  requestAnimationFrame(animate);
  if (dieGroup && !rolling) {
    dieGroup.rotation.y += 0.0025;
    dieGroup.position.y = Math.sin(now * 0.0012) * 0.035;
  }
  renderer.render(scene, camera);
}
requestAnimationFrame(animate);

function updateDieSelection() {
  dieName.textContent = 'D' + sides;
  rollButtonText.textContent = 'ROLL D' + sides;
  document.querySelectorAll('.die-choice').forEach(button => {
    const selected = Number(button.dataset.sides) === sides;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  createDie(sides);
}

function renderHistory() {
  historyList.replaceChildren();
  if (!history.length) {
    const empty = document.createElement('li');
    empty.className = 'empty-history';
    empty.textContent = 'Your rolls will appear here.';
    historyList.append(empty);
    return;
  }
  history.forEach(item => {
    const li = document.createElement('li');
    const left = document.createElement('span');
    left.textContent = item.label + '  ' + item.time;
    const right = document.createElement('strong');
    right.textContent = item.total + (item.modifier ? ' (' + item.raw + (item.modifier > 0 ? ' + ' : ' - ') + Math.abs(item.modifier) + ')' : '');
    li.append(left, right);
    historyList.append(li);
  });
}

function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }

function roll() {
  if (rolling) return;
  if (!window.crypto?.getRandomValues) {
    resultDetail.textContent = 'Secure randomness is unavailable in this browser.';
    return;
  }
  modifier = Math.max(-99, Math.min(99, Number.parseInt(modifierInput.value, 10) || 0));
  modifierInput.value = String(modifier);
  const raw = secureRandomInt(1, sides === 100 ? 100 : sides);
  const total = raw + modifier;
  rolling = true;
  rollButton.disabled = true;
  rollButtonText.textContent = 'ROLLING…';
  stageHint.textContent = 'THE DICE ARE IN MOTION';
  resultLabel.textContent = 'ROLLING';
  resultValue.textContent = '…';
  resultDetail.textContent = 'D' + sides + ' in motion';

  const start = performance.now();
  const duration = 1650;
  const initial = dieGroup.quaternion.clone();
  const randomAxis = new THREE.Vector3(Math.random() - .5, Math.random() - .5, Math.random() - .5).normalize();
  const spin = new THREE.Quaternion().setFromAxisAngle(randomAxis, Math.PI * (5 + Math.random() * 3));
  const target = new THREE.Quaternion().setFromEuler(new THREE.Euler(
    Math.PI * (2 + secureRandomInt(0, 2)),
    Math.PI * (2 + secureRandomInt(0, 2)),
    Math.PI * (2 + secureRandomInt(0, 2))
  ));
  const final = target.multiply(spin).multiply(initial);
  currentAnimation = { start, duration, initial, final, raw, total, modifier, sides };
  requestAnimationFrame(stepRoll);
}

function stepRoll(now) {
  if (!currentAnimation) return;
  const a = currentAnimation;
  const t = Math.min(1, (now - a.start) / a.duration);
  const eased = easeOutCubic(t);
  dieGroup.quaternion.copy(a.initial).slerp(a.final, eased);
  dieGroup.rotation.x += (1 - eased) * 0.08;
  dieGroup.rotation.z += (1 - eased) * 0.07;
  dieGroup.position.y = Math.sin(t * Math.PI * 5) * (1 - t) * 0.38;
  if (t < 1) {
    requestAnimationFrame(stepRoll);
    return;
  }
  rolling = false;
  rollButton.disabled = false;
  rollButtonText.textContent = 'ROLL D' + a.sides;
  stageHint.textContent = 'ROLL COMPLETE';
  resultLabel.textContent = 'RESULT';
  resultValue.textContent = String(a.total);
  resultDetail.textContent = a.modifier ? 'Natural ' + a.raw + (a.modifier > 0 ? ' + ' : ' − ') + Math.abs(a.modifier) : 'Natural ' + a.raw;
  history.unshift({
    label: 'D' + a.sides,
    raw: a.raw,
    modifier: a.modifier,
    total: a.total,
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  });
  history.splice(12);
  renderHistory();
  currentAnimation = null;
}

document.querySelectorAll('.die-choice').forEach(button => {
  button.addEventListener('click', () => {
    if (rolling) return;
    sides = Number(button.dataset.sides);
    resultValue.textContent = '—';
    resultLabel.textContent = 'LAST ROLL';
    resultDetail.textContent = 'D' + sides + ' selected';
    stageHint.textContent = 'READY WHEN YOU ARE';
    updateDieSelection();
  });
});

rollButton.addEventListener('click', roll);
document.querySelector('#minus').addEventListener('click', () => {
  modifierInput.value = String(Math.max(-99, (Number(modifierInput.value) || 0) - 1));
});
document.querySelector('#plus').addEventListener('click', () => {
  modifierInput.value = String(Math.min(99, (Number(modifierInput.value) || 0) + 1));
});
modifierInput.addEventListener('change', () => {
  modifierInput.value = String(Math.max(-99, Math.min(99, Number.parseInt(modifierInput.value, 10) || 0)));
});
document.querySelector('#clear-history').addEventListener('click', () => {
  history.length = 0;
  renderHistory();
});

updateDieSelection();
renderHistory();
