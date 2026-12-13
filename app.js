import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { SOLAR_SYSTEM_DATA } from './solarData.js';
import {
  HISTORICAL_EPOCHS,
  computeOrbitalPosition3D,
  computeBodyEphemeris,
  computeEuclideanDistanceAU,
  computeLightTimeSeconds,
  computeHohmannTransfer,
  dateToJulianDate
} from './ephemeris.js';
import {
  SUN_VERTEX_SHADER,
  SUN_FRAGMENT_SHADER,
  ATMOSPHERE_VERTEX_SHADER,
  ATMOSPHERE_FRAGMENT_SHADER,
  generatePlanetTextures,
  generateRingTexture
} from './shaders.js';

// Estado global de la simulación del Gemelo Digital
const state = {
  selectedId: 'earth',
  followTarget: true,
  cinematicTour: false,
  tourTimer: 0,
  scaleMode: 'visual', // 'visual' | 'logarithmic'
  showOrbits: true,
  showLabels: true,
  showAsteroids: true,
  showBloom: true,
  showMagnetosphere: false,
  showClouds: true,
  timeWarpDaysPerSec: 1.0, // 0 = pausa, 1/86400 = tiempo real 1x, 1 = 1 día/seg, 30 = 1 mes/seg
  isPaused: false,
  simTimeMs: Date.now(), // Sincronizado inicialmente con la fecha UTC real
  shaderTime: 0,
  panX: 0, // Desplazamiento horizontal en pantalla (Izquierda / Derecha)
  panY: 0, // Desplazamiento vertical en pantalla (Arriba / Abajo)
  rotationDeg: 0 // Rotación orbital acimutal (-180° a +180°)
};

// Inicialización del motor 3D WebGL2
const container = document.getElementById('canvas-container');
const labelsLayer = document.getElementById('labels-layer');

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x02040a);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 4000);
camera.position.set(42, 26, 68);

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance'
});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

// Post-procesado HDR con UnrealBloomPass para el fulgor solar y atmósferas
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  1.15, // strength
  0.55, // radius
  0.65  // threshold
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxDistance = 950;
controls.minDistance = 2.2;

// Iluminación física desde el núcleo del Sol + luz estelar ambiental
const sunPointLight = new THREE.PointLight(0xfff6e5, 3.8, 0, 0.0);
sunPointLight.position.set(0, 0, 0);
sunPointLight.castShadow = true;
sunPointLight.shadow.mapSize.width = 2048;
sunPointLight.shadow.mapSize.height = 2048;
scene.add(sunPointLight);

const ambientLight = new THREE.AmbientLight(0x1e293b, 0.75);
scene.add(ambientLight);

const hemiLight = new THREE.HemisphereLight(0x38bdf8, 0x090d16, 0.32);
scene.add(hemiLight);

// Colecciones de objetos 3D
const bodyEntries = new Map();
const clickableMeshes = [];
let sunUniforms = null;
let asteroidBeltInstanced = null;
let kuiperBeltInstanced = null;

// 1. Campo Estelar Profundo (25,000 estrellas con colores espectrales OBAFGKM + Banda de la Vía Láctea)
function createStarfield() {
  const count = 24000;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  const spectralPalette = [
    new THREE.Color(0x9bb0ff), // O/B azulada
    new THREE.Color(0xcad7ff), // A blanca-azul
    new THREE.Color(0xf8f7ff), // F blanca
    new THREE.Color(0xfff4ea), // G amarilla solar
    new THREE.Color(0xffd2a1), // K naranja
    new THREE.Color(0xffcc6f)  // M roja tenue
  ];

  for (let i = 0; i < count; i++) {
    const r = 650 + Math.random() * 900;
    const theta = Math.random() * Math.PI * 2;
    // Concentrar el 45% de las estrellas a lo largo del plano galáctico inclinado
    const isGalacticPlane = i < count * 0.45;
    const phiSpread = isGalacticPlane ? (Math.random() - 0.5) * 0.32 : Math.acos(2 * Math.random() - 1) - Math.PI / 2;

    let x = r * Math.cos(phiSpread) * Math.cos(theta);
    let y = r * Math.sin(phiSpread);
    let z = r * Math.cos(phiSpread) * Math.sin(theta);

    if (isGalacticPlane) {
      // Rotar el plano galáctico 60 grados respecto a la eclíptica
      const tilt = 1.05;
      const ny = y * Math.cos(tilt) - z * Math.sin(tilt);
      const nz = y * Math.sin(tilt) + z * Math.cos(tilt);
      y = ny;
      z = nz;
    }

    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    const c = spectralPalette[Math.floor(Math.random() * spectralPalette.length)];
    const brightness = 0.45 + Math.random() * 0.55;
    colors[i * 3] = c.r * brightness;
    colors[i * 3 + 1] = c.g * brightness;
    colors[i * 3 + 2] = c.b * brightness;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size: 1.55,
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    sizeAttenuation: true
  });

  const stars = new THREE.Points(geo, mat);
  scene.add(stars);
}

// 2. Cinturón Principal de Asteroides (entre Marte y Júpiter) y Cinturón de Kuiper (más allá de Neptuno)
function createAsteroidBelts() {
  const rockGeo = new THREE.IcosahedronGeometry(0.26, 1);
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.88,
    metalness: 0.18
  });

  const mainCount = 2600;
  asteroidBeltInstanced = new THREE.InstancedMesh(rockGeo, rockMat, mainCount);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < mainCount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 75.5 + Math.random() * 11.5; // Entre Marte (65) y Júpiter (96)
    const y = (Math.random() - 0.5) * 4.2;
    dummy.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    dummy.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    const s = 0.35 + Math.random() * 1.35;
    dummy.scale.set(s * 1.3, s * 0.85, s);
    dummy.updateMatrix();
    asteroidBeltInstanced.setMatrixAt(i, dummy.matrix);
  }
  scene.add(asteroidBeltInstanced);

  const kuiperCount = 2200;
  const iceMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    roughness: 0.65,
    metalness: 0.1
  });
  kuiperBeltInstanced = new THREE.InstancedMesh(rockGeo, iceMat, kuiperCount);
  for (let i = 0; i < kuiperCount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 212 + Math.random() * 38;
    const y = (Math.random() - 0.5) * 11.0;
    dummy.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    dummy.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    const s = 0.4 + Math.random() * 1.6;
    dummy.scale.set(s, s * 0.9, s * 1.2);
    dummy.updateMatrix();
    kuiperBeltInstanced.setMatrixAt(i, dummy.matrix);
  }
  scene.add(kuiperBeltInstanced);
}

// 3. Construcción de cada Cuerpo Celeste, Atmósferas Rayleigh, Anillos, Lunas y Magnetosferas
function buildSolarSystem() {
  const sphereGeo = new THREE.SphereGeometry(1, 64, 64);

  SOLAR_SYSTEM_DATA.forEach((data) => {
    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    const tiltGroup = new THREE.Group();
    tiltGroup.rotation.z = THREE.MathUtils.degToRad(data.axialTiltDeg || 0);
    rootGroup.add(tiltGroup);

    let mainMesh;
    let cloudsMesh = null;
    let atmosphereMesh = null;
    let magnetosphereGroup = null;
    const moonEntries = [];

    if (data.id === 'sun') {
      sunUniforms = {
        uTime: { value: 0 }
      };
      const sunMat = new THREE.ShaderMaterial({
        vertexShader: SUN_VERTEX_SHADER,
        fragmentShader: SUN_FRAGMENT_SHADER,
        uniforms: sunUniforms
      });
      mainMesh = new THREE.Mesh(sphereGeo, sunMat);
      mainMesh.scale.setScalar(data.visualRadius);
      tiltGroup.add(mainMesh);

      // Corona Solar Volumétrica Multicapa
      const coronaGeo = new THREE.SphereGeometry(1, 48, 48);
      const coronaMat = new THREE.ShaderMaterial({
        vertexShader: ATMOSPHERE_VERTEX_SHADER,
        fragmentShader: ATMOSPHERE_FRAGMENT_SHADER,
        uniforms: {
          uColor: { value: new THREE.Color(0xff7b00) },
          uIntensity: { value: 1.55 }
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
        depthWrite: false
      });
      atmosphereMesh = new THREE.Mesh(coronaGeo, coronaMat);
      atmosphereMesh.scale.setScalar(data.visualRadius * 1.26);
      rootGroup.add(atmosphereMesh);
    } else {
      const { map, bumpMap, emissiveMap, cloudsMap } = generatePlanetTextures(data.id);

      const matOptions = {
        map,
        bumpMap,
        bumpScale: data.category === 'Planeta Rocoso' ? 0.08 : 0.015,
        roughness: data.id === 'earth' ? 0.52 : data.category === 'Planeta Rocoso' ? 0.85 : 0.65,
        metalness: data.id === 'earth' ? 0.14 : 0.04
      };

      if (emissiveMap) {
        matOptions.emissive = new THREE.Color(0xffb74d);
        matOptions.emissiveMap = emissiveMap;
        matOptions.emissiveIntensity = 0.85;
      }

      const planetMat = new THREE.MeshStandardMaterial(matOptions);
      mainMesh = new THREE.Mesh(sphereGeo, planetMat);
      mainMesh.scale.setScalar(data.visualRadius);
      mainMesh.castShadow = true;
      mainMesh.receiveShadow = true;
      tiltGroup.add(mainMesh);

      // Capa de nubes dinámicas para la Tierra
      if (cloudsMap) {
        const cloudMat = new THREE.MeshStandardMaterial({
          map: cloudsMap,
          transparent: true,
          opacity: 0.88,
          depthWrite: false,
          roughness: 1.0
        });
        cloudsMesh = new THREE.Mesh(sphereGeo, cloudMat);
        cloudsMesh.scale.setScalar(data.visualRadius * 1.018);
        tiltGroup.add(cloudsMesh);
      }

      // Halo de Dispersión Atmosférica Rayleigh
      if (data.hasAtmosphere && data.atmosphereColor) {
        const atmoMat = new THREE.ShaderMaterial({
          vertexShader: ATMOSPHERE_VERTEX_SHADER,
          fragmentShader: ATMOSPHERE_FRAGMENT_SHADER,
          uniforms: {
            uColor: { value: new THREE.Color(data.atmosphereColor) },
            uIntensity: { value: data.id === 'earth' || data.id === 'venus' ? 1.35 : 0.95 }
          },
          transparent: true,
          blending: THREE.AdditiveBlending,
          side: THREE.BackSide,
          depthWrite: false
        });
        atmosphereMesh = new THREE.Mesh(sphereGeo, atmoMat);
        atmosphereMesh.scale.setScalar(data.visualRadius * 1.12);
        rootGroup.add(atmosphereMesh);
      }

      // Sistemas de Anillos Planetarios (Saturno, Urano, Júpiter, Neptuno)
      if (data.hasRings) {
        const innerR = data.visualRadius * (data.ringType === 'saturn' ? 1.28 : 1.35);
        const outerR = data.visualRadius * (data.ringType === 'saturn' ? 2.45 : 1.85);
        const ringGeo = new THREE.RingGeometry(innerR, outerR, 128);

        // Ajustar UVs radialmente para mapear la textura de la División de Cassini de adentro hacia afuera
        const pos = ringGeo.attributes.position;
        const uv = ringGeo.attributes.uv;
        for (let i = 0; i < pos.count; i++) {
          const vx = pos.getX(i);
          const vy = pos.getY(i);
          const dist = Math.sqrt(vx * vx + vy * vy);
          uv.setXY(i, (dist - innerR) / (outerR - innerR), 0.5);
        }

        const ringTex = generateRingTexture(data.ringType);
        const ringMat = new THREE.MeshStandardMaterial({
          map: ringTex,
          side: THREE.DoubleSide,
          transparent: true,
          roughness: 0.6,
          metalness: 0.1
        });
        const ringMesh = new THREE.Mesh(ringGeo, ringMat);
        ringMesh.rotation.x = Math.PI / 2;
        ringMesh.receiveShadow = true;
        ringMesh.castShadow = true;
        tiltGroup.add(ringMesh);
      }

      // Lunas y Satélites en Órbita
      if (data.moons && data.moons.length > 0) {
        data.moons.forEach((m, idx) => {
          const moonPivot = new THREE.Group();
          moonPivot.rotation.z = (idx - 0.5) * 0.08;
          rootGroup.add(moonPivot);

          const mGeo = m.isStation
            ? new THREE.OctahedronGeometry(m.radius, 0)
            : new THREE.SphereGeometry(m.radius, 24, 24);
          const mMat = new THREE.MeshStandardMaterial({
            color: m.color,
            roughness: m.isStation ? 0.25 : 0.85,
            metalness: m.isStation ? 0.85 : 0.1,
            emissive: m.isStation ? new THREE.Color(0x38bdf8) : new THREE.Color(0x000000),
            emissiveIntensity: m.isStation ? 0.8 : 0
          });
          const mMesh = new THREE.Mesh(mGeo, mMat);
          mMesh.position.set(m.distance, 0, 0);
          moonPivot.add(mMesh);

          // Trazo orbital sutil de la luna
          const mOrbitPts = [];
          for (let a = 0; a <= 64; a++) {
            const ang = (a / 64) * Math.PI * 2;
            mOrbitPts.push(new THREE.Vector3(Math.cos(ang) * m.distance, 0, Math.sin(ang) * m.distance));
          }
          const mOrbitLine = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(mOrbitPts),
            new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.25 })
          );
          moonPivot.add(mOrbitLine);

          moonEntries.push({ pivot: moonPivot, data: m, phase: idx * 2.1 });
        });
      }
    }

    // Líneas de campo magnético dipolar (Magnetosfera visualizable bajo demanda)
    magnetosphereGroup = createMagnetosphereLines(data.visualRadius, data.badgeColor);
    magnetosphereGroup.visible = state.showMagnetosphere;
    tiltGroup.add(magnetosphereGroup);

    // Línea de Órbita Kepleriana Elíptica 3D
    let orbitLine = null;
    if (data.visualOrbitRadius > 0) {
      const pts = [];
      const segments = 256;
      for (let i = 0; i <= segments; i++) {
        const M = (i / segments) * Math.PI * 2;
        pts.push(computeKeplerPosition(data, M));
      }
      const orbitGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const orbitMat = new THREE.LineBasicMaterial({
        color: new THREE.Color(data.badgeColor),
        transparent: true,
        opacity: 0.34
      });
      orbitLine = new THREE.Line(orbitGeo, orbitMat);
      scene.add(orbitLine);
    }

    // Etiqueta HUD flotante 2D sincronizada con la proyección 3D
    const tag = document.createElement('button');
    tag.className = 'planet-hud-tag';
    tag.innerHTML = `
      <span class="dot" style="background:${data.badgeColor}; color:${data.badgeColor}"></span>
      <span>${data.name.toUpperCase()}</span>
      <span class="dist-sub" id="tag-dist-${data.id}">${data.semiMajorAxisAU === 0 ? '0.00 UA' : data.semiMajorAxisAU.toFixed(2) + ' UA'}</span>
    `;
    tag.addEventListener('click', () => selectCelestialBody(data.id));
    labelsLayer.appendChild(tag);

    mainMesh.userData = { bodyId: data.id };
    clickableMeshes.push(mainMesh);

    bodyEntries.set(data.id, {
      data,
      rootGroup,
      tiltGroup,
      mainMesh,
      cloudsMesh,
      atmosphereMesh,
      magnetosphereGroup,
      orbitLine,
      moonEntries,
      tag,
      helioAU: { x: data.semiMajorAxisAU, y: 0, z: 0 },
      currentRadiusAU: data.semiMajorAxisAU,
      currentSpeedKms: data.meanOrbitalSpeedKms,
      trueAnomalyDeg: 0
    });
  });
}

function createMagnetosphereLines(radius, colorHex) {
  const group = new THREE.Group();
  const mat = new THREE.LineBasicMaterial({
    color: new THREE.Color(colorHex),
    transparent: true,
    opacity: 0.48
  });

  const shells = [2.1, 3.2];
  const azimuths = 8;
  shells.forEach((L) => {
    for (let a = 0; a < azimuths; a++) {
      const phi = (a / azimuths) * Math.PI * 2;
      const pts = [];
      for (let i = -28; i <= 28; i++) {
        const lat = (i / 32) * (Math.PI / 2);
        const r = radius * L * Math.pow(Math.cos(lat), 2);
        const x = r * Math.cos(lat) * Math.cos(phi);
        const y = r * Math.sin(lat);
        const z = r * Math.cos(lat) * Math.sin(phi);
        pts.push(new THREE.Vector3(x, y, z));
      }
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat);
      group.add(line);
    }
  });
  return group;
}

// Solucionador de la Ecuación de Kepler (E - e*sin(E) = M) mediante iteración de Newton-Raphson
function computeKeplerPosition(data, meanAnomalyRad) {
  const pos = computeOrbitalPosition3D(
    {
      a: data.visualOrbitRadius,
      e: data.eccentricity || 0,
      incDeg: data.inclinationDeg || 0,
      omegaDeg: data.argumentOfPerihelion || 0,
      ascNodeDeg: data.longitudeAscendingNode || 0
    },
    meanAnomalyRad
  );
  return new THREE.Vector3(pos.x, pos.y, pos.z);
}

// Cálculo de posiciones orbitales reales para cualquier fecha juliana / timestamp
function updateEphemeris(dtSeconds) {
  if (!state.isPaused) {
    state.simTimeMs += dtSeconds * state.timeWarpDaysPerSec * 86400000;
  }

  const earthEntry = bodyEntries.get('earth');

  bodyEntries.forEach((entry) => {
    const d = entry.data;
    if (d.id === 'sun') {
      entry.mainMesh.rotation.y += dtSeconds * 0.08;
      return;
    }

    const eph = computeBodyEphemeris(d, state.simTimeMs);
    entry.rootGroup.position.set(eph.visualPos.x, eph.visualPos.y, eph.visualPos.z);
    entry.helioAU = eph.helioAU;
    entry.currentRadiusAU = eph.rAU;
    entry.currentSpeedKms = eph.speedKms;
    entry.trueAnomalyDeg = eph.trueAnomalyDeg;

    // Rotación axial propia
    const rotSign = d.rotationPeriodHours < 0 ? -1 : 1;
    const rotSpeed = rotSign * (24 / Math.abs(d.rotationPeriodHours));
    entry.mainMesh.rotation.y += dtSeconds * 0.35 * Math.min(3.5, Math.max(-3.5, rotSpeed));

    if (entry.cloudsMesh) {
      entry.cloudsMesh.rotation.y += dtSeconds * 0.42;
      entry.cloudsMesh.visible = state.showClouds;
    }

    // Animar lunas y estaciones orbitales
    entry.moonEntries.forEach((m) => {
      m.phase += dtSeconds * m.data.speed * 0.65;
      m.pivot.rotation.y = m.phase;
    });
  });

  // Actualizar distancias a la Tierra en etiquetas
  if (earthEntry) {
    bodyEntries.forEach((entry) => {
      const tagDist = document.getElementById(`tag-dist-${entry.data.id}`);
      if (tagDist && entry.data.id !== 'sun') {
        tagDist.textContent = `${entry.currentRadiusAU.toFixed(2)} UA`;
      }
    });
  }
}

// Proyección de etiquetas HUD y seguimiento suave de cámara
const tempProjVec = new THREE.Vector3();
const desiredLookTarget = new THREE.Vector3();

function updateHUDAndCamera(dtSeconds) {
  // Reloj astronómico UTC + Fecha Juliana
  const currentDate = new Date(state.simTimeMs);
  const isoStr = currentDate.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  const julianDate = dateToJulianDate(state.simTimeMs).toFixed(2);
  document.getElementById('utc-clock').innerHTML = `${isoStr}<span>JD ${julianDate} • J2000 EPHEMERIS</span>`;

  const datePickerEl = document.getElementById('epoch-date-picker');
  if (datePickerEl && document.activeElement !== datePickerEl) {
    const isoDay = currentDate.toISOString().slice(0, 10);
    if (datePickerEl.value !== isoDay) {
      datePickerEl.value = isoDay;
    }
  }

  // Seguimiento orbital del cuerpo seleccionado
  const selectedEntry = bodyEntries.get(state.selectedId);
  if (selectedEntry && state.followTarget) {
    const targetPos = selectedEntry.rootGroup.position;
    const delta = new THREE.Vector3().subVectors(targetPos, desiredLookTarget);
    if (delta.lengthSq() < 40000) {
      camera.position.addScaledVector(delta, Math.min(1, dtSeconds * 6.5));
    }
    desiredLookTarget.lerp(targetPos, Math.min(1, dtSeconds * 7.5));
    controls.target.copy(desiredLookTarget);
  }

  // Tour Cinemático Automático cada 9 segundos
  if (state.cinematicTour) {
    state.tourTimer += dtSeconds;
    if (state.tourTimer > 9.0) {
      state.tourTimer = 0;
      const idx = SOLAR_SYSTEM_DATA.findIndex((b) => b.id === state.selectedId);
      const nextIdx = (idx + 1) % SOLAR_SYSTEM_DATA.length;
      selectCelestialBody(SOLAR_SYSTEM_DATA[nextIdx].id);
    }
  }

  // Actualizar posiciones de las etiquetas 2D en pantalla
  bodyEntries.forEach((entry) => {
    if (!state.showLabels) {
      entry.tag.style.display = 'none';
      return;
    }
    tempProjVec.copy(entry.rootGroup.position);
    const scaleRadius = state.scaleMode === 'visual' ? entry.data.visualRadius : entry.data.logRadius;
    tempProjVec.y += scaleRadius * 1.35;
    tempProjVec.project(camera);

    if (tempProjVec.z > 1.0) {
      entry.tag.style.display = 'none';
    } else {
      const x = (tempProjVec.x * 0.5 + 0.5) * window.innerWidth;
      const y = (-tempProjVec.y * 0.5 + 0.5) * window.innerHeight;
      entry.tag.style.display = 'flex';
      entry.tag.style.left = `${x}px`;
      entry.tag.style.top = `${y}px`;
    }
  });

  // Actualizar cifras dinámicas del panel de telemetría en vivo
  if (selectedEntry) {
    const d = selectedEntry.data;
    const earthEntry = bodyEntries.get('earth');
    const distToSunEl = document.getElementById('live-dist-sun');
    const distToEarthEl = document.getElementById('live-dist-earth');
    const speedEl = document.getElementById('live-orbital-speed');
    const anomalyEl = document.getElementById('live-anomaly');

    if (distToSunEl) {
      const kmMillions = (selectedEntry.currentRadiusAU * 149.59787).toFixed(1);
      distToSunEl.textContent = d.id === 'sun' ? '0.000 UA' : `${selectedEntry.currentRadiusAU.toFixed(4)} UA`;
      document.getElementById('live-dist-sun-km').textContent = d.id === 'sun' ? 'Centro Heliocéntrico' : `${kmMillions} M km`;
    }

    if (distToEarthEl && earthEntry) {
      const earthDistAU = d.id === 'earth' ? 0 : computeEuclideanDistanceAU(selectedEntry.helioAU, earthEntry.helioAU);
      const lightSeconds = computeLightTimeSeconds(earthDistAU);
      const lightMinutes = (lightSeconds / 60).toFixed(2);
      distToEarthEl.textContent = d.id === 'earth' ? '0.000 UA (Origen)' : `${earthDistAU.toFixed(3)} UA`;
      document.getElementById('live-light-time').textContent = d.id === 'earth'
        ? 'Latencia DSN: 0.0 s'
        : lightSeconds < 120
          ? `Luz DSN: ${lightSeconds.toFixed(1)} s`
          : `Luz DSN: ${lightMinutes} min`;
    }

    if (speedEl) {
      speedEl.textContent = `${selectedEntry.currentSpeedKms.toFixed(2)} km/s`;
      document.getElementById('live-speed-kmh').textContent = `${Math.round(selectedEntry.currentSpeedKms * 3600).toLocaleString()} km/h`;
    }

    if (anomalyEl) {
      anomalyEl.textContent = d.id === 'sun' ? 'N/A (Bariocentro)' : `${selectedEntry.trueAnomalyDeg.toFixed(1)}°`;
    }
  }

  drawOrreryMinimap();
}

// Mini Radar 2D Heliocéntrico en tiempo real (Orrery Minimap)
const minimapCanvas = document.getElementById('orrery-canvas');
const minimapCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;

function drawOrreryMinimap() {
  if (!minimapCtx) return;
  const w = minimapCanvas.width;
  const h = minimapCanvas.height;
  const cx = w / 2;
  const cy = h / 2;

  minimapCtx.clearRect(0, 0, w, h);

  // Retícula radar
  minimapCtx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
  minimapCtx.lineWidth = 1;
  minimapCtx.beginPath();
  minimapCtx.moveTo(cx, 4);
  minimapCtx.lineTo(cx, h - 4);
  minimapCtx.moveTo(4, cy);
  minimapCtx.lineTo(w - 4, cy);
  minimapCtx.stroke();

  const scale = (w * 0.44) / 235;

  bodyEntries.forEach((entry) => {
    const r = entry.data.visualOrbitRadius * scale;
    if (r > 0) {
      minimapCtx.strokeStyle = entry.data.id === state.selectedId ? 'rgba(56, 189, 248, 0.55)' : 'rgba(148, 163, 184, 0.18)';
      minimapCtx.beginPath();
      minimapCtx.arc(cx, cy, r, 0, Math.PI * 2);
      minimapCtx.stroke();
    }

    const px = cx + entry.rootGroup.position.x * scale;
    const py = cy + entry.rootGroup.position.z * scale;

    minimapCtx.fillStyle = entry.data.badgeColor;
    minimapCtx.beginPath();
    minimapCtx.arc(px, py, entry.data.id === 'sun' ? 4 : entry.data.id === state.selectedId ? 3.8 : 2.2, 0, Math.PI * 2);
    minimapCtx.fill();
  });
}

// Aplica el desplazamiento de encuadre (Izquierda/Derecha y Arriba/Abajo) a la matriz de proyección 3D
function applyCameraViewOffset() {
  if (state.panX === 0 && state.panY === 0) {
    camera.clearViewOffset();
  } else {
    // Un valor positivo de panX mueve el Sistema Solar a la derecha; panY positivo lo mueve hacia arriba
    camera.setViewOffset(
      window.innerWidth,
      window.innerHeight,
      -state.panX,
      state.panY,
      window.innerWidth,
      window.innerHeight
    );
  }
}

// Rota la cámara horizontalmente alrededor del objetivo actual según el ángulo de la barra de rotación
function applyCameraAzimuthRotation(targetDeg) {
  const deltaDeg = targetDeg - state.rotationDeg;
  state.rotationDeg = targetDeg;

  const offset = new THREE.Vector3().subVectors(camera.position, controls.target);
  const rad = THREE.MathUtils.degToRad(deltaDeg);
  offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), rad);
  camera.position.copy(controls.target).add(offset);
  controls.update();
}

// Selección de Cuerpo Celeste, Vuelo de Cámara y Renderizado del Inspector Digital Twin
export function selectCelestialBody(id) {
  const entry = bodyEntries.get(id);
  if (!entry) return;
  state.selectedId = id;
  state.followTarget = true;

  // Actualizar clases activas en el dock y etiquetas
  document.querySelectorAll('.dock-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.id === id);
  });
  bodyEntries.forEach((b, key) => {
    b.tag.classList.toggle('active', key === id);
  });

  // Posicionar cámara a una distancia cinemática óptima respecto al radio del cuerpo
  const d = entry.data;
  const r = state.scaleMode === 'visual' ? d.visualRadius : d.logRadius;
  const offsetDist = Math.max(6.5, r * 3.8);
  const targetPos = entry.rootGroup.position.clone();
  desiredLookTarget.copy(targetPos);

  camera.position.set(
    targetPos.x + offsetDist * 0.85,
    targetPos.y + offsetDist * 0.45,
    targetPos.z + offsetDist * 0.95
  );

  renderTelemetryInspector(d);
}

function renderTelemetryInspector(d) {
  if (!state.telemetryHiddenByUser) {
    document.getElementById('telemetry-panel').classList.remove('collapsed');
  }
  const badge = document.getElementById('inspector-category');
  badge.textContent = d.category;
  badge.style.color = d.badgeColor;

  document.getElementById('inspector-title').textContent = d.name;
  document.getElementById('inspector-subtitle').textContent = d.subtitle;
  document.getElementById('inspector-desc').textContent = d.description;
  document.getElementById('inspector-mission').textContent = d.missionStatus;

  document.getElementById('stat-radius').textContent = `${d.radiusKm.toLocaleString()} km`;
  document.getElementById('stat-gravity').textContent = `${d.gravityMs2} m/s²`;
  document.getElementById('stat-temp').textContent = d.tempDisplay;
  document.getElementById('stat-rotation').textContent =
    d.rotationPeriodHours < 0
      ? `${Math.abs(d.rotationPeriodHours).toFixed(1)} h (Retrógrada)`
      : `${d.rotationPeriodHours.toFixed(1)} h`;
  document.getElementById('stat-tilt').textContent = `${d.axialTiltDeg}°`;
  document.getElementById('stat-moons').textContent = d.moonsLabel;
  document.getElementById('stat-pressure').textContent = d.pressureAtm;
  document.getElementById('stat-magnetic').textContent = d.magneticField;

  // Renderizar diagrama SVG concéntrico de Estructura Interna (Capas)
  const svgContainer = document.getElementById('cutaway-svg-holder');
  const layersDesc = document.getElementById('layers-list');
  const layers = [...d.internalLayers].reverse(); // De exterior a interior para dibujar círculos anidados

  let circlesMarkup = '';
  layers.forEach((layer) => {
    const r = (layer.radiusPct / 100) * 72;
    circlesMarkup += `<circle cx="80" cy="80" r="${r}" fill="${layer.color}" stroke="#020617" stroke-width="1.5" />`;
  });

  svgContainer.innerHTML = `
    <svg width="160" height="160" viewBox="0 0 160 160" aria-label="Corte transversal de ${d.name}">
      <defs>
        <clipPath id="cutaway-wedge">
          <path d="M0,0 L160,0 L160,80 L80,80 L80,160 L0,160 Z" />
        </clipPath>
      </defs>
      <circle cx="80" cy="80" r="72" fill="${d.badgeColor}" opacity="0.22" />
      <g>${circlesMarkup}</g>
      <line x1="80" y1="80" x2="152" y2="80" stroke="#38bdf8" stroke-dasharray="3 3" />
      <line x1="80" y1="80" x2="80" y2="8" stroke="#38bdf8" stroke-dasharray="3 3" />
    </svg>
  `;

  layersDesc.innerHTML = d.internalLayers
    .map(
      (l) => `
      <div class="layer-row" style="--layer-color: ${l.color}">
        <div>
          <div class="layer-row-title">${l.name} (${l.radiusPct}% R)</div>
          <div class="layer-row-detail">${l.detail}</div>
        </div>
      </div>
    `
    )
    .join('');

  // Renderizar barras de composición química atmosférica
  const compContainer = document.getElementById('atmosphere-comp-list');
  compContainer.innerHTML = d.atmosphereComposition
    .map(
      (c) => `
      <div class="comp-item">
        <div class="comp-header">
          <span>${c.gas}</span>
          <span>${c.pct}%</span>
        </div>
        <div class="comp-track">
          <div class="comp-fill" style="width:${Math.max(4, c.pct)}%; background:${c.color}"></div>
        </div>
      </div>
    `
    )
    .join('');
}

// Construcción de la barra inferior (Dock Planetario) y Comparador Modal
function initUI() {
  const dock = document.getElementById('planetary-dock');
  dock.innerHTML = SOLAR_SYSTEM_DATA.map(
    (d) => `
    <button class="dock-item ${d.id === state.selectedId ? 'active' : ''}" data-id="${d.id}">
      <span class="dock-sphere" style="background: radial-gradient(circle at 32% 32%, #ffffff, ${d.badgeColor} 58%, #020617 100%); --orb-glow: ${d.badgeColor}66"></span>
      <span class="dock-meta">
        <span class="dock-name">${d.name}</span>
        <span class="dock-au">${d.semiMajorAxisAU === 0 ? 'Estrella G2V' : d.semiMajorAxisAU.toFixed(2) + ' UA'}</span>
      </span>
    </button>
  `
  ).join('');

  dock.querySelectorAll('.dock-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.cinematicTour = false;
      document.getElementById('btn-tour').classList.remove('active');
      selectCelestialBody(btn.dataset.id);
    });
  });

  // Botones para ocultar y volver a mostrar la tarjeta informativa de telemetría
  const telemetryPanel = document.getElementById('telemetry-panel');
  const btnHideTelemetry = document.getElementById('btn-hide-telemetry');
  const btnShowTelemetry = document.getElementById('btn-show-telemetry');
  const topBar = document.querySelector('.top-command-bar');

  const syncTelemetryTopOffset = () => {
    if (!topBar || !telemetryPanel) return;
    const safeTop = topBar.getBoundingClientRect().bottom + 12;
    telemetryPanel.style.top = `${safeTop}px`;
    if (btnShowTelemetry) btnShowTelemetry.style.top = `${safeTop}px`;
  };
  syncTelemetryTopOffset();
  window.addEventListener('resize', syncTelemetryTopOffset);

  btnHideTelemetry.addEventListener('click', () => {
    state.telemetryHiddenByUser = true;
    telemetryPanel.classList.add('collapsed');
    btnShowTelemetry.classList.remove('hidden');
  });

  btnShowTelemetry.addEventListener('click', () => {
    state.telemetryHiddenByUser = false;
    telemetryPanel.classList.remove('collapsed');
    btnShowTelemetry.classList.add('hidden');
  });

  // Pestañas del panel de telemetría
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-section').forEach((s) => s.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(btn.dataset.target).classList.add('active');
    });
  });

  // Controles de velocidad temporal
  document.querySelectorAll('[data-speed]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-speed]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const spd = parseFloat(btn.dataset.speed);
      if (spd === 0) {
        state.isPaused = true;
      } else {
        state.isPaused = false;
        state.timeWarpDaysPerSec = spd;
      }
    });
  });

  // Selector de Épocas Históricas y Salto Directo de Fecha UTC
  const epochPresetEl = document.getElementById('epoch-preset');
  const epochDatePickerEl = document.getElementById('epoch-date-picker');

  if (epochPresetEl) {
    epochPresetEl.innerHTML = HISTORICAL_EPOCHS.map(
      (ep) => `<option value="${ep.id}">${ep.label}</option>`
    ).join('');

    epochPresetEl.addEventListener('change', (e) => {
      const preset = HISTORICAL_EPOCHS.find((ep) => ep.id === e.target.value);
      if (!preset) return;
      state.simTimeMs = preset.isoDate ? Date.parse(preset.isoDate) : Date.now();
      if (epochDatePickerEl) {
        epochDatePickerEl.value = new Date(state.simTimeMs).toISOString().slice(0, 10);
      }
      if (preset.focusId) {
        selectCelestialBody(preset.focusId);
      }
      showToast(`📅 ÉPOCA: ${preset.label} — ${preset.description}`);
    });
  }

  if (epochDatePickerEl) {
    epochDatePickerEl.value = new Date(state.simTimeMs).toISOString().slice(0, 10);
    epochDatePickerEl.addEventListener('change', (e) => {
      if (!e.target.value) return;
      const parsedMs = Date.parse(`${e.target.value}T12:00:00Z`);
      if (!Number.isFinite(parsedMs)) return;
      state.simTimeMs = parsedMs;
      showToast(`📅 EFEMÉRIDES SINCRONIZADAS A ${e.target.value} 12:00 UTC`);
    });
  }

  // Botón de sincronización con efemérides en tiempo real actual (NOW)
  document.getElementById('btn-sync-now').addEventListener('click', () => {
    state.simTimeMs = Date.now();
    if (epochPresetEl) epochPresetEl.value = 'now';
    if (epochDatePickerEl) {
      epochDatePickerEl.value = new Date(state.simTimeMs).toISOString().slice(0, 10);
    }
    showToast('⟳ Sincronizado con la fecha y hora UTC actual');
  });

  // Vista Heliocéntrica Cenital Panorámica
  document.getElementById('btn-overview').addEventListener('click', () => {
    state.followTarget = false;
    state.cinematicTour = false;
    document.getElementById('btn-tour').classList.remove('active');
    camera.position.set(0, 215, 245);
    controls.target.set(0, 0, 0);
  });

  // Tour Cinemático Automático
  const tourBtn = document.getElementById('btn-tour');
  tourBtn.addEventListener('click', () => {
    state.cinematicTour = !state.cinematicTour;
    state.tourTimer = 0;
    tourBtn.classList.toggle('active', state.cinematicTour);
    if (state.cinematicTour) {
      state.followTarget = true;
    }
  });

  // Alternar Escala Visual vs Logarítmica
  const scaleBtn = document.getElementById('btn-scale');
  scaleBtn.addEventListener('click', () => {
    state.scaleMode = state.scaleMode === 'visual' ? 'logarithmic' : 'visual';
    scaleBtn.classList.toggle('active', state.scaleMode === 'logarithmic');
    scaleBtn.textContent = state.scaleMode === 'visual' ? 'Escala: Cinemática' : 'Escala: Logarítmica';

    bodyEntries.forEach((entry) => {
      const r = state.scaleMode === 'visual' ? entry.data.visualRadius : entry.data.logRadius;
      entry.mainMesh.scale.setScalar(r);
      if (entry.cloudsMesh) entry.cloudsMesh.scale.setScalar(r * 1.018);
      if (entry.atmosphereMesh) {
        entry.atmosphereMesh.scale.setScalar(entry.data.id === 'sun' ? r * 1.26 : r * 1.12);
      }
    });
  });

  // Checkboxes de capas visuales 3D
  document.getElementById('chk-orbits').addEventListener('change', (e) => {
    state.showOrbits = e.target.checked;
    bodyEntries.forEach((entry) => {
      if (entry.orbitLine) entry.orbitLine.visible = state.showOrbits;
    });
  });

  document.getElementById('chk-labels').addEventListener('change', (e) => {
    state.showLabels = e.target.checked;
  });

  document.getElementById('chk-asteroids').addEventListener('change', (e) => {
    state.showAsteroids = e.target.checked;
    if (asteroidBeltInstanced) asteroidBeltInstanced.visible = state.showAsteroids;
    if (kuiperBeltInstanced) kuiperBeltInstanced.visible = state.showAsteroids;
  });

  document.getElementById('chk-bloom').addEventListener('change', (e) => {
    state.showBloom = e.target.checked;
    bloomPass.enabled = state.showBloom;
  });

  document.getElementById('chk-magnetosphere').addEventListener('change', (e) => {
    state.showMagnetosphere = e.target.checked;
    bodyEntries.forEach((entry) => {
      if (entry.magnetosphereGroup) entry.magnetosphereGroup.visible = state.showMagnetosphere;
    });
  });

  document.getElementById('chk-clouds').addEventListener('change', (e) => {
    state.showClouds = e.target.checked;
  });

  // Controles de las 3 Barras de Encuadre y Rotación (Izquierda/Derecha, Arriba/Abajo y Rotación)
  const sliderPanX = document.getElementById('slider-pan-x');
  const sliderPanY = document.getElementById('slider-pan-y');
  const sliderRotation = document.getElementById('slider-rotation');
  const valPanX = document.getElementById('val-pan-x');
  const valPanY = document.getElementById('val-pan-y');
  const valRotation = document.getElementById('val-rotation');

  const updateGimbalLabels = () => {
    valPanX.textContent = `${state.panX > 0 ? '+' : ''}${state.panX} px`;
    valPanY.textContent = `${state.panY > 0 ? '+' : ''}${state.panY} px`;
    valRotation.textContent = `${state.rotationDeg > 0 ? '+' : ''}${Math.round(state.rotationDeg)}°`;
  };

  sliderPanX.addEventListener('input', (e) => {
    state.panX = parseInt(e.target.value, 10) || 0;
    updateGimbalLabels();
    applyCameraViewOffset();
  });

  sliderPanX.addEventListener('dblclick', () => {
    state.panX = 0;
    sliderPanX.value = '0';
    updateGimbalLabels();
    applyCameraViewOffset();
  });

  sliderPanY.addEventListener('input', (e) => {
    state.panY = parseInt(e.target.value, 10) || 0;
    updateGimbalLabels();
    applyCameraViewOffset();
  });

  sliderPanY.addEventListener('dblclick', () => {
    state.panY = 0;
    sliderPanY.value = '0';
    updateGimbalLabels();
    applyCameraViewOffset();
  });

  sliderRotation.addEventListener('input', (e) => {
    const newDeg = parseFloat(e.target.value) || 0;
    applyCameraAzimuthRotation(newDeg);
    updateGimbalLabels();
  });

  sliderRotation.addEventListener('dblclick', () => {
    sliderRotation.value = '0';
    applyCameraAzimuthRotation(0);
    updateGimbalLabels();
  });

  // Botón para centrar las 3 barras a (0, 0, 0°)
  document.getElementById('btn-center-view').addEventListener('click', () => {
    state.panX = 0;
    state.panY = 0;
    sliderPanX.value = '0';
    sliderPanY.value = '0';
    sliderRotation.value = '0';
    applyCameraViewOffset();
    applyCameraAzimuthRotation(0);
    updateGimbalLabels();
  });

  // Botón para centrar todo el Sistema Solar tomando el Sol como eje central
  document.getElementById('btn-center-sun').addEventListener('click', () => {
    state.panX = 0;
    state.panY = 0;
    state.rotationDeg = 0;
    sliderPanX.value = '0';
    sliderPanY.value = '0';
    sliderRotation.value = '0';
    applyCameraViewOffset();
    updateGimbalLabels();
    state.followTarget = false;
    state.cinematicTour = false;
    document.getElementById('btn-tour').classList.remove('active');
    desiredLookTarget.set(0, 0, 0);
    controls.target.set(0, 0, 0);
    camera.position.set(0, 145, 220);
    controls.update();
  });

  // Modal Comparador Planetario nativo <dialog closedby="any">
  const dialog = document.getElementById('comparator-dialog');
  const selA = document.getElementById('compare-select-a');
  const selB = document.getElementById('compare-select-b');

  const optionsHtml = SOLAR_SYSTEM_DATA.map((d) => `<option value="${d.id}">${d.name}</option>`).join('');
  selA.innerHTML = optionsHtml;
  selB.innerHTML = optionsHtml;
  selA.value = 'earth';
  selB.value = 'mars';

  const updateComparisonTable = () => {
    const a = SOLAR_SYSTEM_DATA.find((x) => x.id === selA.value);
    const b = SOLAR_SYSTEM_DATA.find((x) => x.id === selB.value);
    const tbody = document.getElementById('compare-tbody');
    tbody.innerHTML = `
      <tr><td>${a.category}</td><td>Clasificación</td><td>${b.category}</td></tr>
      <tr><td>${a.radiusKm.toLocaleString()} km</td><td>Radio Ecuatorial</td><td>${b.radiusKm.toLocaleString()} km (${(b.radiusKm / a.radiusKm).toFixed(2)}x)</td></tr>
      <tr><td>${a.semiMajorAxisAU} UA</td><td>Semieje Mayor</td><td>${b.semiMajorAxisAU} UA</td></tr>
      <tr><td>${a.gravityMs2} m/s²</td><td>Gravedad Superficial</td><td>${b.gravityMs2} m/s²</td></tr>
      <tr><td>${a.meanOrbitalSpeedKms} km/s</td><td>Velocidad Orbital Media</td><td>${b.meanOrbitalSpeedKms} km/s</td></tr>
      <tr><td>${a.tempDisplay}</td><td>Temperatura</td><td>${b.tempDisplay}</td></tr>
      <tr><td>${a.moonsCount}</td><td>Satélites Naturales</td><td>${b.moonsCount}</td></tr>
    `;

    const hohmannBox = document.getElementById('hohmann-summary');
    if (hohmannBox) {
      const hohmann = computeHohmannTransfer(a, b);
      if (!hohmann) {
        hohmannBox.innerHTML = `
          <div class="hohmann-header">TRANSFERENCIA DE HOHMANN INTERPLANETARIA</div>
          <div class="hohmann-empty">Selecciona dos cuerpos planetarios distintos (no el Sol) para calcular la ventana orbital, Δv y duración del tránsito.</div>
        `;
      } else {
        const synodicStr = hohmann.synodicPeriodDays
          ? `${hohmann.synodicPeriodDays.toFixed(0)} días`
          : 'N/A';
        hohmannBox.innerHTML = `
          <div class="hohmann-header">TRANSFERENCIA DE HOHMANN · ${hohmann.fromName.toUpperCase()} → ${hohmann.toName.toUpperCase()}</div>
          <div class="hohmann-grid">
            <div class="hohmann-stat"><span>Δv₁ Inyección</span><strong>${hohmann.deltaV1Kms.toFixed(2)} km/s</strong></div>
            <div class="hohmann-stat"><span>Δv₂ Captura</span><strong>${hohmann.deltaV2Kms.toFixed(2)} km/s</strong></div>
            <div class="hohmann-stat"><span>Δv Total</span><strong>${hohmann.totalDeltaVKms.toFixed(2)} km/s</strong></div>
            <div class="hohmann-stat"><span>Tiempo de Tránsito</span><strong>${hohmann.transferTimeDays.toFixed(1)} días</strong></div>
            <div class="hohmann-stat"><span>Ventana Sinódica</span><strong>${synodicStr}</strong></div>
          </div>
        `;
      }
    }
  };

  selA.addEventListener('change', updateComparisonTable);
  selB.addEventListener('change', updateComparisonTable);

  document.getElementById('btn-compare').addEventListener('click', () => {
    selA.value = state.selectedId;
    updateComparisonTable();
    dialog.showModal();
  });

  document.getElementById('btn-close-dialog').addEventListener('click', () => {
    dialog.close();
  });

  // Selección directa haciendo clic sobre cualquier planeta en el lienzo 3D
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerDownPos = { x: 0, y: 0 };

  renderer.domElement.addEventListener('pointerdown', (e) => {
    pointerDownPos = { x: e.clientX, y: e.clientY };
  });

  renderer.domElement.addEventListener('pointerup', (e) => {
    const moveDist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
    if (moveDist > 6) return; // Fue un arrastre de órbita, no un clic

    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(clickableMeshes, false);
    if (hits.length > 0 && hits[0].object.userData.bodyId) {
      selectCelestialBody(hits[0].object.userData.bodyId);
    }
  });
}

// Responsividad de ventana
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  applyCameraViewOffset();
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

// Inicializar escena y bucle de renderizado 60/120 FPS
createStarfield();
createAsteroidBelts();
buildSolarSystem();

// ============================================================================
// SUITE 1, 2, 3 Y 4: SONDAS NASA + DSN, COMETA Y TORMENTA SOLAR, SANDBOX Y AUDIO
// ============================================================================

const extraState = {
  showProbes: true,
  showComet: true,
  showHabitableZone: false,
  showCutaway3D: false,
  wasdEnabled: false,
  solarLuminosity: 1.0,
  cmeWaveRadius: -1,
  cmeIntensityBoost: 0,
  audioEnabled: false,
  keysPressed: new Set()
};

function showToast(msg, durationMs = 3400) {
  const toast = document.getElementById('flight-toast');
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.add('visible');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => toast.classList.remove('visible'), durationMs);
}

// --- 1. SONDAS ESPACIALES NASA (Voyager 1, James Webb L2, Parker Solar Probe) + RED DSN ---
const spaceProbes = [];
const dsnGroup = new THREE.Group();
scene.add(dsnGroup);

function buildSpacecraftMesh(accentColor = 0xfacc15) {
  const g = new THREE.Group();
  // Plato parabólico de alta ganancia
  const dishGeo = new THREE.ConeGeometry(0.55, 0.25, 16, 1, true);
  const dishMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, side: THREE.DoubleSide, metalness: 0.7, roughness: 0.25 });
  const dish = new THREE.Mesh(dishGeo, dishMat);
  dish.rotation.x = Math.PI / 2;
  g.add(dish);

  // Bus hexagonal recubierto en oro térmico (Kapton)
  const bus = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.28, 0.45, 6),
    new THREE.MeshStandardMaterial({ color: accentColor, metalness: 0.85, roughness: 0.2, emissive: accentColor, emissiveIntensity: 0.35 })
  );
  bus.rotation.x = Math.PI / 2;
  bus.position.z = -0.25;
  g.add(bus);

  // Paneles solares / brazos RTG
  const wing = new THREE.Mesh(
    new THREE.BoxGeometry(1.9, 0.04, 0.32),
    new THREE.MeshStandardMaterial({ color: 0x0284c7, metalness: 0.9, roughness: 0.15, emissive: 0x0369a1, emissiveIntensity: 0.4 })
  );
  wing.position.z = -0.25;
  g.add(wing);

  return g;
}

function initSpaceProbes() {
  const defs = [
    { id: 'parker', name: 'PARKER SOLAR PROBE', a: 17.5, e: 0.42, inc: 3.4, speed: 3.2, color: 0xf97316, desc: 'Sonda Solar NASA • Velocidad récord 635,000 km/h' },
    { id: 'jwst', name: 'JAMES WEBB (L2)', a: 54.2, e: 0.016, inc: 0.5, speed: 1.0, color: 0xfacc15, isL2: true, desc: 'Telescopio Infrarrojo en Punto de Lagrange L2' },
    { id: 'voyager1', name: 'VOYAGER 1 (163 UA)', a: 218.0, e: 0.12, inc: 28.5, speed: 0.18, color: 0x38bdf8, desc: 'Espacio Interestelar • Red DSN Madrid/Goldstone/Canberra' }
  ];

  defs.forEach((def, idx) => {
    const mesh = buildSpacecraftMesh(def.color);
    scene.add(mesh);

    // Línea láser punteada DSN Tierra -> Sonda
    const dsnGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const dsnMat = new THREE.LineDashedMaterial({
      color: 0x38bdf8,
      dashSize: 1.8,
      gapSize: 1.1,
      transparent: true,
      opacity: 0.55
    });
    const dsnLine = new THREE.Line(dsnGeo, dsnMat);
    dsnGroup.add(dsnLine);

    // Pulso de paquete de telemetría viajando por el láser DSN
    const pulseMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    dsnGroup.add(pulseMesh);

    const tag = document.createElement('button');
    tag.className = 'planet-hud-tag probe-hud-tag';
    tag.innerHTML = `<span class="dot" style="background:#facc15;color:#facc15"></span><span>🛰 ${def.name}</span>`;
    tag.addEventListener('click', () => {
      state.followTarget = false;
      desiredLookTarget.copy(mesh.position);
      controls.target.copy(mesh.position);
      camera.position.set(mesh.position.x + 6, mesh.position.y + 4, mesh.position.z + 8);
      showToast(`${def.name}: ${def.desc}`);
    });
    labelsLayer.appendChild(tag);

    spaceProbes.push({ def, mesh, dsnLine, pulseMesh, tag, phase: idx * 2.1, pulseT: Math.random() });
  });
}

// --- 2. COMETA HALLEY / NEOWISE CON DOBLE COLA SOLAR + AURORAS + TORMENTA SOLAR CME ---
const cometGroup = new THREE.Group();
scene.add(cometGroup);
let cometOrbitLine = null;
let cometTailIon = null;
let cometTailDust = null;
let cometTag = null;
let cmeWaveMesh = null;

function initCometAndCME() {
  // Núcleo y Coma brillante
  const coma = new THREE.Mesh(
    new THREE.SphereGeometry(0.75, 24, 24),
    new THREE.MeshBasicMaterial({ color: 0xe0f2fe })
  );
  cometGroup.add(coma);

  // Cola Iónica Azul (siempre apunta exactamente en dirección opuesta al Sol)
  const ionGeo = new THREE.ConeGeometry(1.6, 26, 20, 1, true);
  ionGeo.translate(0, -13, 0);
  ionGeo.rotateX(-Math.PI / 2);
  const ionMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  cometTailIon = new THREE.Mesh(ionGeo, ionMat);
  cometGroup.add(cometTailIon);

  // Cola de Polvo Blanca-Dorada más ancha
  const dustGeo = new THREE.ConeGeometry(2.6, 19, 20, 1, true);
  dustGeo.translate(0, -9.5, 0);
  dustGeo.rotateX(-Math.PI / 2);
  const dustMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.25,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  cometTailDust = new THREE.Mesh(dustGeo, dustMat);
  cometTailDust.rotation.y = 0.18;
  cometGroup.add(cometTailDust);

  // Trazo orbital elíptico de alta excentricidad del Cometa
  const cometPts = [];
  for (let i = 0; i <= 180; i++) {
    const a = (i / 180) * Math.PI * 2;
    cometPts.push(computeCometPos(a));
  }
  cometOrbitLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(cometPts),
    new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.28 })
  );
  scene.add(cometOrbitLine);

  cometTag = document.createElement('button');
  cometTag.className = 'planet-hud-tag probe-hud-tag';
  cometTag.innerHTML = `<span class="dot" style="background:#38bdf8;color:#38bdf8"></span><span>☄ COMETA 1P/HALLEY</span>`;
  cometTag.addEventListener('click', () => {
    state.followTarget = false;
    controls.target.copy(cometGroup.position);
    camera.position.set(cometGroup.position.x + 12, cometGroup.position.y + 8, cometGroup.position.z + 16);
    showToast('COMETA 1P/HALLEY — Cola iónica empujada por el viento solar');
  });
  labelsLayer.appendChild(cometTag);

  // Onda de choque de Tormenta Solar (Eyección de Masa Coronal - CME)
  const cmeGeo = new THREE.RingGeometry(0.85, 1.0, 96);
  cmeGeo.rotateX(Math.PI / 2);
  const cmeMat = new THREE.MeshBasicMaterial({
    color: 0xff6b00,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  cmeWaveMesh = new THREE.Mesh(cmeGeo, cmeMat);
  scene.add(cmeWaveMesh);

  // Añadir anillos de Auroras Polares 3D a la Tierra, Júpiter y Saturno
  ['earth', 'jupiter', 'saturn'].forEach((pid) => {
    const entry = bodyEntries.get(pid);
    if (!entry) return;
    const r = entry.data.visualRadius;
    const auroraColor = pid === 'earth' ? 0x10b981 : 0x38bdf8;
    const auroraMat = new THREE.MeshBasicMaterial({
      color: auroraColor,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const northAurora = new THREE.Mesh(new THREE.TorusGeometry(r * 0.42, r * 0.045, 12, 48), auroraMat);
    northAurora.rotation.x = Math.PI / 2;
    northAurora.position.y = r * 0.92;
    entry.tiltGroup.add(northAurora);

    const southAurora = northAurora.clone();
    southAurora.position.y = -r * 0.92;
    entry.tiltGroup.add(southAurora);
    entry.auroras = [northAurora, southAurora];
  });
}

function computeCometPos(angle) {
  const a = 115;
  const e = 0.76;
  const xv = a * (Math.cos(angle) - e);
  const zv = a * Math.sqrt(1 - e * e) * Math.sin(angle);
  return new THREE.Vector3(xv, zv * Math.sin(0.28), zv * Math.cos(0.28));
}

// --- 3. ZONA DE HABITABILIDAD (GOLDILOCKS) + LANZADOR GRAVITACIONAL N-BODY + CORTE 3D ---
let habitableZoneMesh = null;
const launchedAsteroids = [];

function initSandboxAndCutaways() {
  // Disco Holográfico de la Zona de Habitabilidad Estelar (centrado en la órbita terrestre ~ 50 unidades)
  const hzGeo = new THREE.RingGeometry(43, 62, 128);
  hzGeo.rotateX(Math.PI / 2);
  const hzMat = new THREE.MeshBasicMaterial({
    color: 0x10b981,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  habitableZoneMesh = new THREE.Mesh(hzGeo, hzMat);
  habitableZoneMesh.visible = false;
  scene.add(habitableZoneMesh);

  // Crear Núcleos Internos 3D incandescentes para cada planeta (visibles al activar Corte Transversal 3D)
  bodyEntries.forEach((entry) => {
    if (entry.data.id === 'sun') return;
    const coreGroup = new THREE.Group();
    coreGroup.visible = false;
    const r = entry.data.visualRadius;

    // Manto convectivo
    const mantle = new THREE.Mesh(
      new THREE.SphereGeometry(r * 0.76, 32, 32),
      new THREE.MeshStandardMaterial({ color: 0xea580c, emissive: 0xc2410c, emissiveIntensity: 0.75, roughness: 0.4 })
    );
    coreGroup.add(mantle);

    // Núcleo interno sólido/líquido incandescente
    const innerCore = new THREE.Mesh(
      new THREE.SphereGeometry(r * 0.42, 32, 32),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    coreGroup.add(innerCore);

    // Anillo ecuatorial de sección transversal
    const ringCut = new THREE.Mesh(
      new THREE.RingGeometry(r * 0.42, r * 1.01, 48),
      new THREE.MeshBasicMaterial({ color: 0xf97316, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    ringCut.rotation.x = Math.PI / 2;
    coreGroup.add(ringCut);

    entry.tiltGroup.add(coreGroup);
    entry.core3DGroup = coreGroup;
  });
}

function launchGravityAsteroid() {
  const targetEntry = bodyEntries.get(state.selectedId) || bodyEntries.get('earth');
  const targetPos = targetEntry.rootGroup.position.clone();

  // Posición inicial cercana al punto de vista de la cámara, disparando con velocidad orbital tangencial
  const startPos = camera.position.clone().lerp(targetPos, 0.35);
  const toTarget = new THREE.Vector3().subVectors(targetPos, startPos).normalize();
  const tangent = new THREE.Vector3(-toTarget.z, 0.08, toTarget.x).normalize();
  const velocity = toTarget.multiplyScalar(22).add(tangent.multiplyScalar(14));

  const mesh = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.48, 1),
    new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xf97316, emissiveIntensity: 1.6, roughness: 0.4 })
  );
  mesh.position.copy(startPos);
  scene.add(mesh);

  const trailPositions = [];
  for (let i = 0; i < 60; i++) trailPositions.push(startPos.clone());
  const trailGeo = new THREE.BufferGeometry().setFromPoints(trailPositions);
  const trailLine = new THREE.Line(
    trailGeo,
    new THREE.LineBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.85 })
  );
  scene.add(trailLine);

  launchedAsteroids.push({ mesh, velocity, trailPositions, trailLine, age: 0 });
  showToast('☄ BÓLIDO LANZADO — Integrando trayectoria gravitacional N-Body en tiempo real');
  playImpactBeep(520, 0.15);
}

// --- 4. SINTETIZADOR DE AUDIO ELECTROMAGNÉTICO ESPACIAL (Web Audio API) ---
let audioCtx = null;
let droneOsc1 = null;
let droneOsc2 = null;
let filterNode = null;
let masterGain = null;

const PLANET_FREQUENCIES = {
  sun: [55, 110, 260],
  mercury: [146.8, 220, 520],
  venus: [130.8, 196, 380],
  earth: [136.1, 204.1, 640], // Frecuencia orbital Om del año terrestre
  mars: [144.7, 217, 480],
  jupiter: [92.5, 185, 780],
  saturn: [110.0, 277.2, 920],
  uranus: [164.8, 246.9, 680],
  neptune: [123.5, 185.0, 540],
  pluto: [174.6, 261.6, 420]
};

function toggleSpaceAudio() {
  const btn = document.getElementById('btn-audio');
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioContextClass();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.08;

    filterNode = audioCtx.createBiquadFilter();
    filterNode.type = 'lowpass';
    filterNode.frequency.value = 480;

    droneOsc1 = audioCtx.createOscillator();
    droneOsc2 = audioCtx.createOscillator();
    droneOsc1.type = 'sine';
    droneOsc2.type = 'triangle';

    droneOsc1.connect(filterNode);
    droneOsc2.connect(filterNode);
    filterNode.connect(masterGain);
    masterGain.connect(audioCtx.destination);

    droneOsc1.start();
    droneOsc2.start();
  }

  extraState.audioEnabled = !extraState.audioEnabled;
  if (extraState.audioEnabled) {
    audioCtx.resume();
    masterGain.gain.setTargetAtTime(0.09, audioCtx.currentTime, 0.2);
    btn.textContent = '🔊 Audio: ON';
    btn.classList.add('active');
    updatePlanetAudioProfile(state.selectedId);
    showToast('🔊 AUDIO ELECTROMAGNÉTICO ACTIVO — Sonificación planetaria en vivo');
  } else {
    masterGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.15);
    btn.textContent = '🔇 Audio: OFF';
    btn.classList.remove('active');
  }
}

function updatePlanetAudioProfile(planetId) {
  if (!audioCtx || !extraState.audioEnabled) return;
  const [f1, f2, cutoff] = PLANET_FREQUENCIES[planetId] || [120, 180, 500];
  droneOsc1.frequency.setTargetAtTime(f1, audioCtx.currentTime, 0.35);
  droneOsc2.frequency.setTargetAtTime(f2, audioCtx.currentTime, 0.35);
  filterNode.frequency.setTargetAtTime(cutoff + extraState.cmeIntensityBoost * 900, audioCtx.currentTime, 0.35);
}

function playImpactBeep(freq = 320, duration = 0.25) {
  if (!audioCtx || !extraState.audioEnabled) return;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(65, audioCtx.currentTime + duration);
  g.gain.setValueAtTime(0.14, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  osc.connect(g);
  g.connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);
}

// Conectar todos los controles nuevos de las 4 Suites
function initAdvancedSuitesUI() {
  initSpaceProbes();
  initCometAndCME();
  initSandboxAndCutaways();

  // Botón Tormenta Solar (CME)
  document.getElementById('btn-cme').addEventListener('click', () => {
    extraState.cmeWaveRadius = 12.0;
    extraState.cmeIntensityBoost = 1.0;
    showToast('⚡ EYECCIÓN DE MASA CORONAL DISPARADA — Onda de plasma solar en expansión');
    playImpactBeep(190, 0.6);
  });

  // Botón Lanzar Asteroide
  document.getElementById('btn-asteroid-launch').addEventListener('click', launchGravityAsteroid);

  // Botón Audio Espacial
  document.getElementById('btn-audio').addEventListener('click', toggleSpaceAudio);

  // Slider Luminosidad Estelar Solar (Goldilocks Zone)
  const lumSlider = document.getElementById('slider-solar-lum');
  const lumVal = document.getElementById('val-solar-lum');
  const hzReadout = document.getElementById('habitable-zone-readout');

  lumSlider.addEventListener('input', (e) => {
    const lum = parseFloat(e.target.value) || 1.0;
    extraState.solarLuminosity = lum;
    lumVal.textContent = `${lum.toFixed(2)} L☉`;

    // Activar automáticamente la vista de la Zona de Habitabilidad al mover la barra
    extraState.showHabitableZone = true;
    document.getElementById('chk-habitable').checked = true;
    if (habitableZoneMesh) {
      habitableZoneMesh.visible = true;
      const scaleFactor = Math.sqrt(lum);
      habitableZoneMesh.scale.setScalar(scaleFactor);
    }

    const innerAU = (0.95 * Math.sqrt(lum)).toFixed(2);
    const outerAU = (1.68 * Math.sqrt(lum)).toFixed(2);
    const status =
      lum > 1.65
        ? '¡Tierra en Invernadero! Marte entra en Zona Habitable'
        : lum < 0.72
        ? '¡Tierra Congelada! Venus entra en Zona Habitable'
        : 'Tierra dentro de la Zona Habitable Óptima';
    hzReadout.textContent = `Zona Habitable: ${innerAU} – ${outerAU} UA (${status})`;

    sunPointLight.intensity = 3.8 * lum;
    const sunEntry = bodyEntries.get('sun');
    if (sunEntry) {
      const baseR = state.scaleMode === 'visual' ? sunEntry.data.visualRadius : sunEntry.data.logRadius;
      sunEntry.mainMesh.scale.setScalar(baseR * (0.85 + lum * 0.15));
    }
  });

  // Toggles de las 4 Suites
  document.getElementById('chk-cutaway3d').addEventListener('change', (e) => {
    extraState.showCutaway3D = e.target.checked;
    bodyEntries.forEach((entry) => {
      if (entry.core3DGroup) {
        entry.core3DGroup.visible = extraState.showCutaway3D;
        entry.mainMesh.material.transparent = extraState.showCutaway3D;
        entry.mainMesh.material.opacity = extraState.showCutaway3D ? 0.38 : 1.0;
        entry.mainMesh.material.needsUpdate = true;
      }
    });
    if (extraState.showCutaway3D) {
      showToast('CORTE 3D DEL NÚCLEO ACTIVO — Visualizando manto y núcleo interno en 3D');
    }
  });

  document.getElementById('chk-probes').addEventListener('change', (e) => {
    extraState.showProbes = e.target.checked;
    dsnGroup.visible = extraState.showProbes;
    spaceProbes.forEach((p) => {
      p.mesh.visible = extraState.showProbes;
      p.tag.style.display = extraState.showProbes ? 'flex' : 'none';
    });
  });

  document.getElementById('chk-comet').addEventListener('change', (e) => {
    extraState.showComet = e.target.checked;
    cometGroup.visible = extraState.showComet;
    if (cometOrbitLine) cometOrbitLine.visible = extraState.showComet;
  });

  document.getElementById('chk-habitable').addEventListener('change', (e) => {
    extraState.showHabitableZone = e.target.checked;
    if (habitableZoneMesh) habitableZoneMesh.visible = extraState.showHabitableZone;
  });

  document.getElementById('chk-wasd').addEventListener('change', (e) => {
    extraState.wasdEnabled = e.target.checked;
    if (extraState.wasdEnabled) {
      state.followTarget = false;
      showToast('🚀 PILOTAJE LIBRE ACTIVO — Usa W, A, S, D y Q/E para volar por el Sistema Solar');
    }
  });

  window.addEventListener('keydown', (e) => {
    extraState.keysPressed.add(e.key.toLowerCase());
  });
  window.addEventListener('keyup', (e) => {
    extraState.keysPressed.delete(e.key.toLowerCase());
  });
}

function updateAdvancedSuites(dt) {
  const earthEntry = bodyEntries.get('earth');
  const earthPos = earthEntry ? earthEntry.rootGroup.position : new THREE.Vector3();

  // 1. Actualizar Sondas NASA y Pulsos Láser de la Red de Espacio Profundo (DSN)
  spaceProbes.forEach((p) => {
    if (!extraState.showProbes) {
      p.tag.style.display = 'none';
      return;
    }
    p.phase += dt * 0.22 * p.def.speed;

    if (p.def.isL2 && earthEntry) {
      // James Webb orbitando en el punto L2 detrás de la Tierra respecto al Sol
      const dirFromSun = earthPos.clone().normalize();
      p.mesh.position.copy(earthPos).addScaledVector(dirFromSun, 4.2);
      p.mesh.position.y += Math.sin(state.shaderTime * 1.5) * 0.8;
    } else {
      const angle = p.phase;
      const r = p.def.a * (1 - p.def.e * Math.cos(angle));
      const inc = THREE.MathUtils.degToRad(p.def.inc);
      p.mesh.position.set(
        Math.cos(angle) * r,
        Math.sin(angle) * r * Math.sin(inc),
        Math.sin(angle) * r * Math.cos(inc)
      );
    }
    p.mesh.lookAt(earthPos);

    // Actualizar línea DSN Tierra -> Sonda y paquete de datos luminoso
    const linePositions = p.dsnLine.geometry.attributes.position;
    linePositions.setXYZ(0, earthPos.x, earthPos.y, earthPos.z);
    linePositions.setXYZ(1, p.mesh.position.x, p.mesh.position.y, p.mesh.position.z);
    linePositions.needsUpdate = true;
    p.dsnLine.computeLineDistances();

    p.pulseT = (p.pulseT + dt * 0.65) % 1.0;
    p.pulseMesh.position.lerpVectors(earthPos, p.mesh.position, p.pulseT);

    // Proyectar etiqueta HUD de la sonda
    if (state.showLabels) {
      tempProjVec.copy(p.mesh.position);
      tempProjVec.y += 1.4;
      tempProjVec.project(camera);
      if (tempProjVec.z > 1.0) {
        p.tag.style.display = 'none';
      } else {
        p.tag.style.display = 'flex';
        p.tag.style.left = `${(tempProjVec.x * 0.5 + 0.5) * window.innerWidth}px`;
        p.tag.style.top = `${(-tempProjVec.y * 0.5 + 0.5) * window.innerHeight}px`;
      }
    } else {
      p.tag.style.display = 'none';
    }
  });

  // 2. Actualizar Cometa 1P/Halley y orientar su cola iónica en dirección antisolar
  if (extraState.showComet) {
    const cometAngle = state.shaderTime * 0.14;
    const cPos = computeCometPos(cometAngle);
    cometGroup.position.copy(cPos);
    // Mirar hacia el Sol para que los conos de las colas (-Z) apunten exactamente lejos del Sol
    cometGroup.lookAt(0, 0, 0);

    const distToSun = cPos.length();
    const tailScale = Math.max(0.45, Math.min(2.4, 95 / Math.max(20, distToSun)));
    cometTailIon.scale.set(1, 1, tailScale);
    cometTailDust.scale.set(1, 1, tailScale * 0.85);

    if (state.showLabels && cometTag) {
      tempProjVec.copy(cPos);
      tempProjVec.y += 2.0;
      tempProjVec.project(camera);
      if (tempProjVec.z <= 1.0) {
        cometTag.style.display = 'flex';
        cometTag.style.left = `${(tempProjVec.x * 0.5 + 0.5) * window.innerWidth}px`;
        cometTag.style.top = `${(-tempProjVec.y * 0.5 + 0.5) * window.innerHeight}px`;
      } else {
        cometTag.style.display = 'none';
      }
    }
  } else if (cometTag) {
    cometTag.style.display = 'none';
  }

  // 3. Onda expansiva de Tormenta Solar (CME) y sobrecarga de Auroras Polares
  if (extraState.cmeWaveRadius > 0) {
    extraState.cmeWaveRadius += dt * 62.0;
    cmeWaveMesh.scale.setScalar(extraState.cmeWaveRadius);
    cmeWaveMesh.material.opacity = Math.max(0, 0.78 * (1 - extraState.cmeWaveRadius / 245));
    if (extraState.cmeWaveRadius > 245) {
      extraState.cmeWaveRadius = -1;
      cmeWaveMesh.material.opacity = 0;
    }
  }
  if (extraState.cmeIntensityBoost > 0) {
    extraState.cmeIntensityBoost = Math.max(0, extraState.cmeIntensityBoost - dt * 0.22);
    bodyEntries.forEach((entry) => {
      if (entry.auroras) {
        const s = 1.0 + extraState.cmeIntensityBoost * 0.55 * Math.sin(state.shaderTime * 14);
        entry.auroras.forEach((a) => {
          a.scale.set(s, s, 1 + extraState.cmeIntensityBoost * 2.2);
          a.material.opacity = 0.45 + extraState.cmeIntensityBoost * 0.5;
        });
      }
    });
  }

  // 4. Física Gravitacional N-Body de Asteroides Lanzados
  for (let i = launchedAsteroids.length - 1; i >= 0; i--) {
    const ast = launchedAsteroids[i];
    ast.age += dt;

    // Atracción gravitacional del Sol + planetas cercanos
    const pos = ast.mesh.position;
    const distSunSq = Math.max(36, pos.lengthSq());
    const accel = pos.clone().normalize().multiplyScalar(-950 / distSunSq);

    let hitPlanet = null;
    bodyEntries.forEach((entry) => {
      if (entry.data.id === 'sun') return;
      const toBody = new THREE.Vector3().subVectors(entry.rootGroup.position, pos);
      const d = toBody.length();
      const bodyR = state.scaleMode === 'visual' ? entry.data.visualRadius : entry.data.logRadius;
      if (d < bodyR * 1.15) {
        hitPlanet = entry;
      } else if (d < 45) {
        accel.add(toBody.normalize().multiplyScalar((entry.data.visualRadius * 35) / Math.max(4, d * d)));
      }
    });

    ast.velocity.addScaledVector(accel, dt);
    pos.addScaledVector(ast.velocity, dt);
    ast.mesh.rotation.x += dt * 4;
    ast.mesh.rotation.y += dt * 3;

    ast.trailPositions.shift();
    ast.trailPositions.push(pos.clone());
    ast.trailLine.geometry.setFromPoints(ast.trailPositions);

    if (hitPlanet || pos.length() < 11.5 || ast.age > 28) {
      if (hitPlanet) {
        showToast(`💥 IMPACTO REGISTRADO EN ${hitPlanet.data.name.toUpperCase()} — Energía cinética liberada`);
        playImpactBeep(140, 0.45);
      }
      scene.remove(ast.mesh);
      scene.remove(ast.trailLine);
      launchedAsteroids.splice(i, 1);
    }
  }

  // 5. Modo de Vuelo Libre en Primera Persona (Teclas WASD + Q/E)
  if (extraState.wasdEnabled && extraState.keysPressed.size > 0) {
    state.followTarget = false;
    const flySpeed = 38 * dt;
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();

    const move = new THREE.Vector3();
    if (extraState.keysPressed.has('w')) move.addScaledVector(forward, flySpeed);
    if (extraState.keysPressed.has('s')) move.addScaledVector(forward, -flySpeed);
    if (extraState.keysPressed.has('d')) move.addScaledVector(right, flySpeed);
    if (extraState.keysPressed.has('a')) move.addScaledVector(right, -flySpeed);
    if (extraState.keysPressed.has('e')) move.y += flySpeed;
    if (extraState.keysPressed.has('q')) move.y -= flySpeed;

    camera.position.add(move);
    controls.target.add(move);
  }
}

initUI();
initAdvancedSuitesUI();
selectCelestialBody('earth');

// Actualizar el perfil de audio cuando el usuario cambia de planeta en el dock
document.querySelectorAll('.dock-item').forEach((btn) => {
  btn.addEventListener('click', () => updatePlanetAudioProfile(btn.dataset.id));
});

let lastFrameTime = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.1, (now - lastFrameTime) / 1000);
  lastFrameTime = now;

  state.shaderTime += dt;
  if (sunUniforms) {
    sunUniforms.uTime.value = state.shaderTime;
  }

  if (asteroidBeltInstanced) {
    asteroidBeltInstanced.rotation.y += dt * 0.015;
  }
  if (kuiperBeltInstanced) {
    kuiperBeltInstanced.rotation.y += dt * 0.005;
  }

  updateEphemeris(dt);
  updateAdvancedSuites(dt);
  controls.update();
  updateHUDAndCamera(dt);

  composer.render();
}

requestAnimationFrame(animate);
