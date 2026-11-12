import * as THREE from 'three';

// Shaders GLSL para la fotosfera solar turbulenta, corona volumétrica y dispersión atmosférica Rayleigh
export const SUN_VERTEX_SHADER = `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vPosition;
  varying vec3 vWorldNormal;
  void main() {
    vUv = uv;
    vNormal = normalize(normalMatrix * normal);
    vPosition = position;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const SUN_FRAGMENT_SHADER = `
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vPosition;

  // Ruido simplex 3D compacto para granulación solar y fulguraciones
  vec4 permute(vec4 x){return mod(((x*34.0)+1.0)*x, 289.0);}
  vec4 taylorInvSqrt(vec4 r){return 1.79284291400159 - 0.85373472095314 * r;}

  float snoise(vec3 v){
    const vec2 C = vec2(1.0/6.0, 1.0/3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
    vec3 i  = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);
    vec3 x1 = x0 - i1 + 1.0 * C.xxx;
    vec3 x2 = x0 - i2 + 2.0 * C.xxx;
    vec3 x3 = x0 - 1.0 + 3.0 * C.xxx;
    i = mod(i, 289.0);
    vec4 p = permute(permute(permute(
              i.z + vec4(0.0, i1.z, i2.z, 1.0))
            + i.y + vec4(0.0, i1.y, i2.y, 1.0))
            + i.x + vec4(0.0, i1.x, i2.x, 1.0));
    float n_ = 1.0/7.0;
    vec3 ns = n_ * D.wyz - D.xzx;
    vec4 j = p - 49.0 * floor(p * ns.z *ns.z);
    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);
    vec4 x = x_ *ns.x + ns.yyyy;
    vec4 y = y_ *ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);
    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);
    vec4 s0 = floor(b0)*2.0 + 1.0;
    vec4 s1 = floor(b1)*2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));
    vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww;
    vec3 p0 = vec3(a0.xy,h.x);
    vec3 p1 = vec3(a0.zw,h.y);
    vec3 p2 = vec3(a1.xy,h.z);
    vec3 p3 = vec3(a1.zw,h.w);
    vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2, p2), dot(p3,p3)));
    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
    vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m*m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
  }

  float fbm(vec3 p) {
    float f = 0.0;
    float amp = 0.5;
    for(int i = 0; i < 5; i++) {
      f += amp * snoise(p);
      p = p * 2.07 + vec3(0.13, -0.17, 0.21);
      amp *= 0.5;
    }
    return f;
  }

  void main() {
    vec3 p = normalize(vPosition) * 3.8;
    float q = fbm(p + vec3(uTime * 0.08, -uTime * 0.06, uTime * 0.05));
    float r = fbm(p * 1.9 + vec3(q * 1.6) + vec3(-uTime * 0.11, uTime * 0.09, -uTime * 0.07));
    float granules = fbm(p * 5.5 + vec3(r * 1.2) + uTime * 0.18);

    float intensity = clamp(0.55 + 0.45 * r + 0.25 * granules, 0.0, 1.4);

    // Manchas solares magnéticas
    float spots = smoothstep(0.45, 0.72, snoise(p * 1.35 + vec3(uTime * 0.02)));
    intensity *= mix(1.0, 0.28, spots * 0.65);

    // Oscurecimiento del limbo (Limb Darkening) más fulguración de borde
    float viewDot = clamp(dot(normalize(vNormal), vec3(0.0, 0.0, 1.0)), 0.0, 1.0);
    float limb = pow(1.0 - viewDot, 2.2);

    vec3 darkUmbra = vec3(0.45, 0.06, 0.0);
    vec3 orangePlasma = vec3(1.0, 0.36, 0.02);
    vec3 goldPhotosphere = vec3(1.0, 0.78, 0.22);
    vec3 whiteCore = vec3(1.5, 1.38, 1.05);

    vec3 col = mix(darkUmbra, orangePlasma, smoothstep(0.0, 0.45, intensity));
    col = mix(col, goldPhotosphere, smoothstep(0.45, 0.85, intensity));
    col = mix(col, whiteCore, smoothstep(0.85, 1.25, intensity));
    col += vec3(1.2, 0.45, 0.08) * limb * 0.95;

    gl_FragColor = vec4(col, 1.0);
  }
`;

export const ATMOSPHERE_VERTEX_SHADER = `
  varying vec3 vNormal;
  varying vec3 vWorldPosition;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPosition = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

export const ATMOSPHERE_FRAGMENT_SHADER = `
  uniform vec3 uColor;
  uniform float uIntensity;
  varying vec3 vNormal;
  varying vec3 vWorldPosition;
  void main() {
    vec3 lightDir = normalize(-vWorldPosition); // El Sol está en (0,0,0)
    float fresnel = pow(0.68 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 2.8);
    float daySide = clamp(dot(normalize(vNormal), vec3(0.0, 0.0, 1.0)) * 0.5 + 0.75, 0.2, 1.2);
    float alpha = clamp(fresnel * uIntensity * daySide, 0.0, 0.92);
    gl_FragColor = vec4(uColor * (1.2 + fresnel * 0.6), alpha);
  }
`;

// Generador de ruido pseudoaleatorio rápido 2D/3D para texturas procedurales PBR
function hash2(x, y, seed = 1) {
  const h = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return h - Math.floor(h);
}

function valueNoise(x, y, seed = 1) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3.0 - 2.0 * xf);
  const v = yf * yf * (3.0 - 2.0 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm2D(x, y, octaves = 5, seed = 1) {
  let value = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    value += amp * valueNoise(x * freq, y * freq, seed + i * 19);
    freq *= 2.03;
    amp *= 0.5;
  }
  return value;
}

// Genera texturas equirectangulares PBR (Diffuse, Bump, Roughness, Emissive/Clouds) para cada planeta
export function generatePlanetTextures(planetId) {
  const width = 1024;
  const height = 512;

  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = width;
  diffCanvas.height = height;
  const ctx = diffCanvas.getContext('2d');
  const imgData = ctx.createImageData(width, height);
  const data = imgData.data;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bumpCtx = bumpCanvas.getContext('2d');
  const bumpDataObj = bumpCtx.createImageData(width, height);
  const bData = bumpDataObj.data;

  let extraCanvas = null;
  let extraDataObj = null;
  let eData = null;

  if (planetId === 'earth') {
    extraCanvas = document.createElement('canvas');
    extraCanvas.width = width;
    extraCanvas.height = height;
    const extraCtx = extraCanvas.getContext('2d');
    extraDataObj = extraCtx.createImageData(width, height);
    eData = extraDataObj.data;
  }

  for (let y = 0; y < height; y++) {
    const v = y / height;
    const lat = (v - 0.5) * Math.PI;
    const cosLat = Math.cos(lat);
    const polarFactor = Math.abs(v - 0.5) * 2.0;

    for (let x = 0; x < width; x++) {
      const u = x / width;
      const idx = (y * width + x) * 4;

      // Coordenadas continuas en longitud usando mapeo cilíndrico periódico
      const nx = Math.cos(u * Math.PI * 2) * cosLat * 2.5 + 4.0;
      const ny = Math.sin(u * Math.PI * 2) * cosLat * 2.5 + 4.0;
      const nz = Math.sin(lat) * 2.5 + 4.0;

      let r = 128, g = 128, b = 128, bump = 128;

      if (planetId === 'mercury') {
        const base = fbm2D(nx * 2.2, ny * 2.2 + nz, 6, 11);
        const craters = Math.abs(fbm2D(nx * 9.5, ny * 9.5 + nz * 4, 4, 29) - 0.5) * 2.0;
        const rim = Math.pow(1.0 - craters, 3.0);
        const shade = Math.min(1, Math.max(0, base * 0.72 + rim * 0.35));
        r = 105 + shade * 85;
        g = 102 + shade * 82;
        b = 98 + shade * 80;
        bump = shade * 255;
      } else if (planetId === 'venus') {
        const swirl = fbm2D(nx * 1.8, ny * 1.8 + nz * 2.5, 5, 33);
        const bands = Math.sin(v * 22.0 + swirl * 5.5) * 0.5 + 0.5;
        const n = fbm2D(u * 8.0 + swirl * 1.5, v * 6.0, 5, 44);
        const mixVal = bands * 0.55 + n * 0.45;
        r = 195 + mixVal * 55;
        g = 140 + mixVal * 65;
        b = 65 + mixVal * 45;
        bump = (swirl * 0.6 + bands * 0.4) * 200;
      } else if (planetId === 'earth') {
        const warp = fbm2D(nx * 1.4, ny * 1.4 + nz * 1.3, 4, 77);
        const cont = fbm2D(nx * 1.85 + warp * 0.85, ny * 1.85 + nz * 1.75, 6, 101);
        const iceCap = polarFactor + (cont - 0.5) * 0.22 > 0.84;

        if (iceCap) {
          r = 238; g = 246; b = 255;
          bump = 200;
        } else if (cont > 0.51) {
          // Tierra firme: bosques, desiertos y cordilleras
          const elev = (cont - 0.51) / 0.49;
          const moisture = fbm2D(nx * 3.5, ny * 3.5 + nz * 2.0, 4, 202);
          if (elev > 0.52) {
            // Montañas y nieve alpina
            r = 135 + elev * 95;
            g = 128 + elev * 95;
            b = 120 + elev * 100;
          } else if (moisture < 0.44 && Math.abs(v - 0.5) < 0.28) {
            // Desiertos cálidos (Sahara / Arabia / Australia)
            r = 196; g = 162; b = 104;
          } else {
            // Vegetación continental
            r = 34 + (1.0 - moisture) * 58;
            g = 98 + moisture * 48;
            b = 38 + (1.0 - moisture) * 25;
          }
          bump = 135 + elev * 120;

          // Luces de ciudades nocturnas en costas y valles templados
          const cityNoise = fbm2D(nx * 18.0, ny * 18.0 + nz * 12.0, 3, 309);
          const isUrban = elev < 0.28 && polarFactor < 0.65 && cityNoise > 0.66;
          eData[idx] = isUrban ? 255 : 0;
          eData[idx + 1] = isUrban ? 195 : 0;
          eData[idx + 2] = isUrban ? 95 : 0;
          eData[idx + 3] = 255;
        } else {
          // Océanos profundos y plataformas continentales turquesa
          const depth = cont / 0.51;
          const shelf = Math.pow(depth, 4.0);
          r = 6 + shelf * 28;
          g = 32 + shelf * 88;
          b = 82 + shelf * 95;
          bump = 60;
          eData[idx] = 0; eData[idx + 1] = 0; eData[idx + 2] = 0; eData[idx + 3] = 255;
        }
      } else if (planetId === 'mars') {
        const n1 = fbm2D(nx * 2.0, ny * 2.0 + nz * 2.0, 6, 55);
        const darkBasalt = fbm2D(nx * 1.2 + 2.0, ny * 1.2 + nz, 4, 88);
        const canyon = Math.abs(fbm2D(nx * 5.0, ny * 5.0 + nz * 3.0, 4, 99) - 0.5);
        const ice = polarFactor + (n1 - 0.5) * 0.14 > 0.89;
        if (ice) {
          r = 242; g = 236; b = 232;
          bump = 220;
        } else {
          const oxide = n1 * 0.75 + (canyon < 0.04 ? -0.25 : 0.0);
          const basaltMask = darkBasalt < 0.44 ? 0.68 : 1.0;
          r = (155 + oxide * 85) * basaltMask;
          g = (68 + oxide * 55) * basaltMask;
          b = (38 + oxide * 32) * basaltMask;
          bump = Math.max(0, Math.min(255, (n1 * 180 + (canyon < 0.04 ? 20 : 90))));
        }
      } else if (planetId === 'jupiter') {
        const turb = fbm2D(nx * 3.5, v * 12.0 + ny * 1.5, 5, 123);
        const bandCoord = v * 28.0 + (turb - 0.5) * 2.6;
        const zone = Math.sin(bandCoord) * 0.5 + 0.5;
        const fineBelt = Math.cos(bandCoord * 2.3 + turb * 4.0) * 0.5 + 0.5;

        // Gran Mancha Roja en el hemisferio sur (v ~ 0.64, u ~ 0.35)
        const dx = (u - 0.35) * 2.2;
        const dy = (v - 0.63) * 5.2;
        const distGRS = Math.sqrt(dx * dx + dy * dy);
        const grsMask = Math.max(0, 1.0 - smoothstep(0.04, 0.16, distGRS));
        const swirlGRS = Math.sin(distGRS * 45.0 - u * 18.0) * 0.5 + 0.5;

        r = 168 + zone * 68 - fineBelt * 28;
        g = 122 + zone * 62 - fineBelt * 36;
        b = 82 + zone * 52 - fineBelt * 38;

        if (grsMask > 0.01) {
          r = r * (1 - grsMask) + (215 + swirlGRS * 32) * grsMask;
          g = g * (1 - grsMask) + (72 + swirlGRS * 28) * grsMask;
          b = b * (1 - grsMask) + (42 + swirlGRS * 20) * grsMask;
        }
        bump = 120 + zone * 45;
      } else if (planetId === 'saturn') {
        const turb = fbm2D(nx * 2.5, v * 10.0, 4, 155);
        const band = Math.sin(v * 36.0 + turb * 1.8) * 0.5 + 0.5;
        const subtle = Math.cos(v * 14.0) * 0.5 + 0.5;
        r = 198 + band * 38 + subtle * 14;
        g = 172 + band * 36 + subtle * 12;
        b = 118 + band * 28;
        if (polarFactor > 0.82) {
          // Hexágono polar de Saturno
          r *= 0.82; g *= 0.88; b *= 0.96;
        }
        bump = 128 + band * 24;
      } else if (planetId === 'uranus') {
        const band = Math.sin(v * 14.0 + fbm2D(nx, ny, 3, 188) * 0.5) * 0.5 + 0.5;
        r = 115 + band * 35;
        g = 212 + band * 28;
        b = 228 + band * 22;
        bump = 128;
      } else if (planetId === 'neptune') {
        const storm = fbm2D(nx * 3.2, v * 16.0 + ny, 5, 211);
        const band = Math.sin(v * 20.0 + storm * 2.4) * 0.5 + 0.5;
        const cirrus = storm > 0.72 ? (storm - 0.72) * 3.5 : 0;
        r = 32 + band * 28 + cirrus * 180;
        g = 78 + band * 52 + cirrus * 160;
        b = 188 + band * 55 + cirrus * 65;
        bump = 128 + cirrus * 60;
      } else {
        // Plutón con Sputnik Planitia
        const n = fbm2D(nx * 2.4, ny * 2.4 + nz * 2.0, 5, 240);
        const dx = (u - 0.48) * 2.6;
        const dy = (v - 0.52) * 3.2;
        const heart = Math.sqrt(dx * dx + dy * dy) < 0.24;
        if (heart) {
          r = 232; g = 224; b = 212;
          bump = 95;
        } else {
          r = 122 + n * 75;
          g = 94 + n * 65;
          b = 78 + n * 55;
          bump = 110 + n * 110;
        }
      }

      data[idx] = Math.min(255, Math.max(0, r));
      data[idx + 1] = Math.min(255, Math.max(0, g));
      data[idx + 2] = Math.min(255, Math.max(0, b));
      data[idx + 3] = 255;

      bData[idx] = bump;
      bData[idx + 1] = bump;
      bData[idx + 2] = bump;
      bData[idx + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  bumpCtx.putImageData(bumpDataObj, 0, 0);

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;

  let emissiveMap = null;
  let cloudsMap = null;

  if (planetId === 'earth' && extraCanvas) {
    extraCanvas.getContext('2d').putImageData(extraDataObj, 0, 0);
    emissiveMap = new THREE.CanvasTexture(extraCanvas);
    emissiveMap.colorSpace = THREE.SRGBColorSpace;
    emissiveMap.wrapS = THREE.RepeatWrapping;
    cloudsMap = generateCloudTexture(width, height);
  }

  return { map, bumpMap, emissiveMap, cloudsMap };
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function generateCloudTexture(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(width, height);
  const d = imgData.data;

  for (let y = 0; y < height; y++) {
    const v = y / height;
    const lat = (v - 0.5) * Math.PI;
    const cosLat = Math.cos(lat);
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const nx = Math.cos(u * Math.PI * 2) * cosLat * 3.2 + 9.0;
      const ny = Math.sin(u * Math.PI * 2) * cosLat * 3.2 + 9.0;
      const nz = Math.sin(lat) * 3.2 + 9.0;
      const swirl = fbm2D(nx * 1.6, ny * 1.6 + nz, 4, 501);
      const clouds = fbm2D(nx * 2.8 + swirl * 1.4, ny * 2.8 + nz * 2.2, 5, 612);
      const alpha = Math.max(0, Math.min(255, (clouds - 0.47) * 520));
      const idx = (y * width + x) * 4;
      d[idx] = 255;
      d[idx + 1] = 255;
      d[idx + 2] = 255;
      d[idx + 3] = alpha;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

// Genera textura radial de alta resolución para el sistema de anillos (Saturno, Urano, Júpiter, Neptuno)
export function generateRingTexture(ringType = 'saturn') {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, 64);
  const d = img.data;

  for (let x = 0; x < size; x++) {
    const t = x / size; // 0 = borde interior, 1 = borde exterior
    let r = 220, g = 198, b = 158, alpha = 0;

    if (ringType === 'saturn') {
      // Anillo D y C (interior tenue)
      if (t > 0.05 && t < 0.24) {
        alpha = 0.18 + Math.sin(t * 190) * 0.06;
        r = 165; g = 148; b = 122;
      }
      // Anillo B (el más brillante y denso)
      else if (t >= 0.24 && t < 0.62) {
        const micro = Math.sin(t * 420) * 0.12 + Math.cos(t * 980) * 0.08;
        alpha = 0.82 + micro;
        r = 238 + micro * 35;
        g = 212 + micro * 30;
        b = 168 + micro * 25;
      }
      // División de Cassini (brecha oscura real entre 0.62 y 0.685)
      else if (t >= 0.62 && t < 0.685) {
        alpha = 0.03;
      }
      // Anillo A con la División de Encke (en t ~ 0.87)
      else if (t >= 0.685 && t < 0.93) {
        const encke = Math.abs(t - 0.865) < 0.012 ? 0.08 : 1.0;
        const micro = Math.sin(t * 360) * 0.08;
        alpha = (0.58 + micro) * encke;
        r = 216; g = 194; b = 156;
      }
      // Anillo F (exterior fino)
      else if (t >= 0.955 && t < 0.975) {
        alpha = 0.42;
        r = 230; g = 210; b = 175;
      }
    } else if (ringType === 'uranus') {
      r = 125; g = 215; b = 235;
      const rings = Math.sin(t * 140) > 0.75 ? 0.28 : 0.02;
      alpha = t > 0.2 && t < 0.92 ? rings : 0.0;
    } else {
      r = 180; g = 165; b = 145;
      alpha = t > 0.35 && t < 0.75 ? 0.11 : 0.0;
    }

    const aByte = Math.max(0, Math.min(255, alpha * 255));
    for (let y = 0; y < 64; y++) {
      const idx = (y * size + x) * 4;
      d[idx] = r;
      d[idx + 1] = g;
      d[idx + 2] = b;
      d[idx + 3] = aByte;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
