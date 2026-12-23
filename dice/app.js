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
let rolling = false;
let dieGroup;
let faceData = [];
let activeRoll = null;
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

function makeNumberMesh(value, normal, size = 0.34) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  ctx.fillStyle = '#211d25';
  ctx.font = '700 112px Georgia';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(value), 128, 132);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2
    })
  );
  label.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal.clone().normalize());
  return label;
}

function getGeometry(n) {
  switch (n) {
    case 4: return new THREE.TetrahedronGeometry(1.12, 0);
    case 6: return new THREE.BoxGeometry(1.55, 1.55, 1.55);
    case 8: return new THREE.OctahedronGeometry(1.2, 0);
    // A ten-sided open barrel gives the D10 ten distinct numbered side faces.
    case 10: return makeTenFaceGeometry();
    case 12: return new THREE.DodecahedronGeometry(1.2, 0);
    case 20: return new THREE.IcosahedronGeometry(1.2, 0);
    case 100: return makeTenFaceGeometry();
    default: return new THREE.IcosahedronGeometry(1.2, 0);
  }
}

function makeTenFaceGeometry() {
  // Ten triangular faces arranged as a pentagonal bipyramid.
  const top = new THREE.Vector3(0, 1.22, 0);
  const bottom = new THREE.Vector3(0, -1.22, 0);
  const ring = Array.from({ length: 5 }, (_, i) => {
    const angle = (i / 5) * Math.PI * 2 + Math.PI / 10;
    return new THREE.Vector3(Math.cos(angle) * 0.94, 0, Math.sin(angle) * 0.94);
  });
  const vertices = [];
  for (let i = 0; i < 5; i++) {
    const next = (i + 1) % 5;
    vertices.push(top.x, top.y, top.z, ring[i].x, ring[i].y, ring[i].z, ring[next].x, ring[next].y, ring[next].z);
    vertices.push(bottom.x, bottom.y, bottom.z, ring[next].x, ring[next].y, ring[next].z, ring[i].x, ring[i].y, ring[i].z);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  return geometry;
}

function collectFaces(geometry) {
  const positions = geometry.getAttribute('position');
  const indices = geometry.index;
  const groups = new Map();
  const vertexCount = indices ? indices.count : positions.count;
  for (let i = 0; i < vertexCount; i += 3) {
    const ia = indices ? indices.getX(i) : i;
    const ib = indices ? indices.getX(i + 1) : i + 1;
    const ic = indices ? indices.getX(i + 2) : i + 2;
    const a = new THREE.Vector3().fromBufferAttribute(positions, ia);
    const b = new THREE.Vector3().fromBufferAttribute(positions, ib);
    const c = new THREE.Vector3().fromBufferAttribute(positions, ic);
    const normal = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    const key = [normal.x, normal.y, normal.z].map(v => Math.round(v * 100)).join(',');
    if (!groups.has(key)) groups.set(key, { normal, points: [] });
    groups.get(key).points.push(a, b, c);
  }
  return [...groups.values()].sort((a, b) =>
    Math.atan2(a.normal.z, a.normal.x) - Math.atan2(b.normal.z, b.normal.x) ||
    a.normal.y - b.normal.y
  );
}

function labelForFace(index, n) {
  if (n === 100) return String(index * 10).padStart(2, '0');
  if (n === 10) return String(index + 1);
  return String(index + 1);
}

function createDie(n) {
  if (dieGroup) {
    scene.remove(dieGroup);
    dieGroup.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
        materials.forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
      }
    });
  }

  dieGroup = new THREE.Group();
  const geometry = getGeometry(n);
  const material = new THREE.MeshStandardMaterial({
    color: 0xb99160, metalness: 0.38, roughness: 0.3, flatShading: true
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  dieGroup.add(mesh);

  faceData = collectFaces(geometry);
  faceData.forEach((face, index) => {
    const center = new THREE.Vector3();
    face.points.forEach(point => center.add(point));
    center.divideScalar(face.points.length);
    const labelSize = n === 4 ? 0.27 : (n === 6 ? 0.42 : (n === 10 || n === 100 ? 0.25 : 0.34));
    const label = makeNumberMesh(labelForFace(index, n), face.normal, labelSize);
    label.position.copy(center).addScaledVector(face.normal, 0.012);
    dieGroup.add(label);
    face.label = label;
  });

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
  const percentile = sides === 100;
  modifierInput.disabled = percentile;
  if (percentile) modifierInput.value = '0';
  document.querySelector('#minus').disabled = percentile;
  document.querySelector('#plus').disabled = percentile;
  document.querySelector('.modifier-row label').textContent = percentile ? 'MODIFIER (D100 USES NO MODIFIER)' : 'MODIFIER';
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
    right.textContent = item.total + (item.modifier ? ' (' + item.raw + (item.modifier > 0 ? ' + ' : ' − ') + Math.abs(item.modifier) + ')' : '');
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

  const modifier = sides === 100 ? 0 : Math.max(-99, Math.min(99, Number.parseInt(modifierInput.value, 10) || 0));
  modifierInput.value = String(modifier);
  const raw = secureRandomInt(1, sides);
  const total = raw + modifier;

  let faceIndex;
  if (sides === 100) faceIndex = Math.floor((raw - 1) / 10);
  else if (sides === 10) faceIndex = raw - 1;
  else faceIndex = raw - 1;
  const selectedFace = faceData[faceIndex % faceData.length];

  rolling = true;
  rollButton.disabled = true;
  rollButtonText.textContent = 'ROLLING…';
  stageHint.textContent = 'THE DICE ARE IN MOTION';
  resultLabel.textContent = 'ROLLING';
  resultValue.textContent = '…';
  resultDetail.textContent = 'D' + sides + ' in motion';

  const start = performance.now();
  const duration = 1750;
  const initial = dieGroup.quaternion.clone();
  const align = new THREE.Quaternion().setFromUnitVectors(
    selectedFace.normal.clone().normalize(),
    new THREE.Vector3(0, 1, 0)
  );
  const twist = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), secureRandomInt(0, 3) * Math.PI / 2);
  const final = twist.multiply(align);
  const spinTurns = secureRandomInt(3, 5);
  activeRoll = { start, duration, initial, final, raw, total, modifier, sides, spinTurns };
  requestAnimationFrame(stepRoll);
}

function stepRoll(now) {
  if (!activeRoll) return;
  const roll = activeRoll;
  const t = Math.min(1, (now - roll.start) / roll.duration);
  const eased = easeOutCubic(t);
  const base = roll.initial.clone().slerp(roll.final, eased);
  const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), roll.spinTurns * Math.PI * 2 * eased);
  dieGroup.quaternion.copy(spin.multiply(base));
  dieGroup.position.y = Math.sin(t * Math.PI * 6) * (1 - t) * 0.42;

  if (t < 1) {
    requestAnimationFrame(stepRoll);
    return;
  }

  dieGroup.quaternion.copy(roll.final);
  dieGroup.position.y = 0;
  rolling = false;
  rollButton.disabled = false;
  rollButtonText.textContent = 'ROLL D' + roll.sides;
  stageHint.textContent = 'ROLL COMPLETE';
  resultLabel.textContent = 'RESULT';
  resultValue.textContent = String(roll.total);
  resultDetail.textContent = roll.modifier
    ? 'Natural ' + roll.raw + (roll.modifier > 0 ? ' + ' : ' − ') + Math.abs(roll.modifier)
    : 'Natural ' + roll.raw;

  history.unshift({
    label: 'D' + roll.sides,
    raw: roll.raw,
    modifier: roll.modifier,
    total: roll.total,
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  });
  history.splice(12);
  renderHistory();
  activeRoll = null;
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
