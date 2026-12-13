// Motor puro de astrodinámica y efemérides keplerianas (Época J2000.0)
// Módulo ES puro compatible con navegador (WebGL2 HUD) y Node.js (pruebas unitarias).

export const J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);
export const MS_PER_DAY = 86400000;
export const AU_KM = 149597870.7;
export const LIGHT_SECONDS_PER_AU = 499.004783836;
export const SUN_MU_AU_KMS = 29.7846918;

export const HISTORICAL_EPOCHS = [
  {
    id: 'now',
    label: 'Tiempo Real (Hoy UTC)',
    isoDate: null,
    focusId: 'earth',
    description: 'Sincronización instantánea con el reloj astronómico UTC actual.'
  },
  {
    id: 'apollo11',
    label: '1969 · Apolo 11 (Alunizaje)',
    isoDate: '1969-07-20T20:17:40Z',
    focusId: 'earth',
    description: 'Descenso del módulo Eagle en el Mar de la Tranquilidad.'
  },
  {
    id: 'voyager2-neptune',
    label: '1989 · Voyager 2 en Neptuno',
    isoDate: '1989-08-25T03:56:00Z',
    focusId: 'neptune',
    description: 'Máximo acercamiento de Voyager 2 a Neptuno y Tritón.'
  },
  {
    id: 'j2000',
    label: '2000 · Época de Referencia J2000.0',
    isoDate: '2000-01-01T12:00:00Z',
    focusId: 'earth',
    description: 'Época astronómica estándar JD 2451545.0.'
  },
  {
    id: 'newhorizons-pluto',
    label: '2015 · New Horizons en Plutón',
    isoDate: '2015-07-14T11:49:57Z',
    focusId: 'pluto',
    description: 'Sobrevuelo histórico de la planicie Sputnik Planitia.'
  },
  {
    id: 'jwst-launch',
    label: '2021 · Lanzamiento James Webb',
    isoDate: '2021-12-25T12:20:00Z',
    focusId: 'earth',
    description: 'Despegue del telescopio JWST rumbo al punto de Lagrange L2.'
  },
  {
    id: 'mars-2031',
    label: '2031 · Oposición de Marte',
    isoDate: '2031-05-04T00:00:00Z',
    focusId: 'mars',
    description: 'Ventana de acercamiento planetario Tierra–Marte.'
  }
];

const TWO_PI = Math.PI * 2;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Normaliza un ángulo en radianes al rango [0, 2π).
 */
export function normalizeAngleRad(rad) {
  return ((rad % TWO_PI) + TWO_PI) % TWO_PI;
}

/**
 * Convierte un timestamp UTC en milisegundos a días transcurridos desde J2000.0.
 */
export function dateToJ2000Days(timestampMs) {
  return (timestampMs - J2000_MS) / MS_PER_DAY;
}

/**
 * Convierte un timestamp UTC en milisegundos a Fecha Juliana (JD).
 */
export function dateToJulianDate(timestampMs) {
  return timestampMs / MS_PER_DAY + 2440587.5;
}

/**
 * Resuelve la Ecuación de Kepler (E - e*sin(E) = M) mediante Newton-Raphson.
 */
export function solveKepler(meanAnomalyRad, eccentricity = 0, tolerance = 1e-11, maxIter = 20) {
  const M = normalizeAngleRad(meanAnomalyRad);
  const e = eccentricity || 0;
  let E = e > 0.8 ? Math.PI : M;

  for (let iter = 0; iter < maxIter; iter++) {
    const f = E - e * Math.sin(E) - M;
    const fp = 1 - e * Math.cos(E);
    const delta = f / fp;
    E -= delta;
    if (Math.abs(delta) < tolerance) {
      break;
    }
  }

  return E;
}

/**
 * Calcula la anomalía verdadera real ν en [0, 2π) a partir de la anomalía excéntrica E.
 */
export function eccentricToTrueAnomaly(E, eccentricity = 0) {
  const e = eccentricity || 0;
  const halfE = E * 0.5;
  const nu = 2 * Math.atan2(
    Math.sqrt(1 + e) * Math.sin(halfE),
    Math.sqrt(1 - e) * Math.cos(halfE)
  );
  return normalizeAngleRad(nu);
}

/**
 * Calcula coordenadas 3D eclípticas (convención Three.js Y-up) aplicando ω, inclinación y Ω.
 */
export function computeOrbitalPosition3D(
  { a, e = 0, incDeg = 0, omegaDeg = 0, ascNodeDeg = 0 },
  meanAnomalyRad
) {
  if (!a || a <= 0) {
    return { x: 0, y: 0, z: 0, E: 0, trueAnomalyRad: 0, r: 0 };
  }

  const ecc = e || 0;
  const E = solveKepler(meanAnomalyRad, ecc);
  const trueAnomalyRad = eccentricToTrueAnomaly(E, ecc);
  const r = a * (1 - ecc * Math.cos(E));

  const xv = a * (Math.cos(E) - ecc);
  const zv = a * Math.sqrt(Math.max(0, 1 - ecc * ecc)) * Math.sin(E);

  const omega = (omegaDeg || 0) * DEG_TO_RAD;
  const inc = (incDeg || 0) * DEG_TO_RAD;
  const ascNode = (ascNodeDeg || 0) * DEG_TO_RAD;

  // 1. Argumento del perihelio en el plano orbital
  const xPeri = xv * Math.cos(omega) - zv * Math.sin(omega);
  const zPeri = xv * Math.sin(omega) + zv * Math.cos(omega);

  // 2. Inclinación orbital respecto a la eclíptica (eje Y arriba)
  const yInc = zPeri * Math.sin(inc);
  const zInc = zPeri * Math.cos(inc);

  // 3. Longitud del nodo ascendente alrededor del eje eclíptico Y
  const x = xPeri * Math.cos(ascNode) - zInc * Math.sin(ascNode);
  const z = xPeri * Math.sin(ascNode) + zInc * Math.cos(ascNode);

  return {
    x,
    y: yInc,
    z,
    E,
    trueAnomalyRad,
    r
  };
}

/**
 * Ecuación vis-viva para la velocidad orbital instantánea en km/s.
 */
export function computeVisVivaSpeedKmS(rAU, semiMajorAxisAU) {
  if (!rAU || rAU <= 0 || !semiMajorAxisAU || semiMajorAxisAU <= 0) {
    return 0;
  }
  return SUN_MU_AU_KMS * Math.sqrt(Math.max(1e-9, 2 / rAU - 1 / semiMajorAxisAU));
}

/**
 * Calcula efemérides reales y coordenadas visuales 3D para un cuerpo en un timestamp UTC.
 */
export function computeBodyEphemeris(bodyData, timestampMs) {
  if (!bodyData || bodyData.id === 'sun' || !(bodyData.semiMajorAxisAU > 0)) {
    return {
      visualPos: { x: 0, y: 0, z: 0 },
      helioAU: { x: 0, y: 0, z: 0 },
      rAU: 0,
      speedKms: bodyData ? bodyData.meanOrbitalSpeedKms : 0,
      trueAnomalyDeg: 0,
      meanAnomalyDeg: 0,
      eccentricAnomalyDeg: 0
    };
  }

  const daysSinceJ2000 = dateToJ2000Days(timestampMs);
  const M0 = (bodyData.meanAnomalyJ2000 || 0) * DEG_TO_RAD;
  const n = TWO_PI / bodyData.orbitalPeriodDays;
  const M = normalizeAngleRad(M0 + n * daysSinceJ2000);

  const helio = computeOrbitalPosition3D(
    {
      a: bodyData.semiMajorAxisAU,
      e: bodyData.eccentricity,
      incDeg: bodyData.inclinationDeg,
      omegaDeg: bodyData.argumentOfPerihelion,
      ascNodeDeg: bodyData.longitudeAscendingNode
    },
    M
  );

  const visual = computeOrbitalPosition3D(
    {
      a: bodyData.visualOrbitRadius,
      e: bodyData.eccentricity,
      incDeg: bodyData.inclinationDeg,
      omegaDeg: bodyData.argumentOfPerihelion,
      ascNodeDeg: bodyData.longitudeAscendingNode
    },
    M
  );

  const speedKms = computeVisVivaSpeedKmS(helio.r, bodyData.semiMajorAxisAU);

  return {
    visualPos: { x: visual.x, y: visual.y, z: visual.z },
    helioAU: { x: helio.x, y: helio.y, z: helio.z },
    rAU: helio.r,
    speedKms,
    trueAnomalyDeg: normalizeAngleRad(helio.trueAnomalyRad) * RAD_TO_DEG,
    meanAnomalyDeg: M * RAD_TO_DEG,
    eccentricAnomalyDeg: normalizeAngleRad(helio.E) * RAD_TO_DEG
  };
}

/**
 * Distancia euclidiana 3D real entre dos vectores heliocéntricos (en UA).
 */
export function computeEuclideanDistanceAU(posA, posB) {
  const dx = (posA?.x || 0) - (posB?.x || 0);
  const dy = (posA?.y || 0) - (posB?.y || 0);
  const dz = (posA?.z || 0) - (posB?.z || 0);
  return Math.hypot(dx, dy, dz);
}

/**
 * Tiempo de viaje de la luz en segundos para una distancia en UA.
 */
export function computeLightTimeSeconds(distanceAU) {
  return Math.max(0, distanceAU || 0) * LIGHT_SECONDS_PER_AU;
}

/**
 * Calcula los parámetros de una órbita de transferencia de Hohmann entre dos cuerpos heliocéntricos.
 */
export function computeHohmannTransfer(bodyA, bodyB) {
  if (
    !bodyA ||
    !bodyB ||
    bodyA.id === bodyB.id ||
    !(bodyA.semiMajorAxisAU > 0) ||
    !(bodyB.semiMajorAxisAU > 0)
  ) {
    return null;
  }

  const r1AU = bodyA.semiMajorAxisAU;
  const r2AU = bodyB.semiMajorAxisAU;
  const aTransferAU = 0.5 * (r1AU + r2AU);

  const v1 = SUN_MU_AU_KMS * Math.sqrt(1 / r1AU);
  const vTransfer1 = SUN_MU_AU_KMS * Math.sqrt(2 / r1AU - 1 / aTransferAU);
  const v2 = SUN_MU_AU_KMS * Math.sqrt(1 / r2AU);
  const vTransfer2 = SUN_MU_AU_KMS * Math.sqrt(2 / r2AU - 1 / aTransferAU);

  const deltaV1Kms = Math.abs(vTransfer1 - v1);
  const deltaV2Kms = Math.abs(v2 - vTransfer2);
  const totalDeltaVKms = deltaV1Kms + deltaV2Kms;
  const transferTimeDays = 0.5 * 365.256363 * Math.pow(aTransferAU, 1.5);

  const t1 = bodyA.orbitalPeriodDays;
  const t2 = bodyB.orbitalPeriodDays;
  const synodicPeriodDays =
    t1 && t2 && Math.abs(t1 - t2) > 1e-6 ? Math.abs((t1 * t2) / (t1 - t2)) : null;

  return {
    fromId: bodyA.id,
    toId: bodyB.id,
    fromName: bodyA.name,
    toName: bodyB.name,
    r1AU,
    r2AU,
    aTransferAU,
    deltaV1Kms,
    deltaV2Kms,
    totalDeltaVKms,
    transferTimeDays,
    synodicPeriodDays
  };
}
