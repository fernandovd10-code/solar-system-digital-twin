import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SOLAR_SYSTEM_DATA } from '../solarData.js';
import {
  J2000_MS,
  HISTORICAL_EPOCHS,
  normalizeAngleRad,
  dateToJ2000Days,
  dateToJulianDate,
  solveKepler,
  eccentricToTrueAnomaly,
  computeOrbitalPosition3D,
  computeVisVivaSpeedKmS,
  computeBodyEphemeris,
  computeEuclideanDistanceAU,
  computeLightTimeSeconds,
  computeHohmannTransfer
} from '../ephemeris.js';

describe('SOLAR_SYSTEM_DATA integrity', () => {
  it('contains the Sun plus 9 solar system bodies in strictly increasing semi-major axis order', () => {
    assert.equal(SOLAR_SYSTEM_DATA.length, 10);
    assert.equal(SOLAR_SYSTEM_DATA[0].id, 'sun');
    assert.equal(SOLAR_SYSTEM_DATA[0].semiMajorAxisAU, 0);

    for (let i = 1; i < SOLAR_SYSTEM_DATA.length; i++) {
      const body = SOLAR_SYSTEM_DATA[i];
      const prev = SOLAR_SYSTEM_DATA[i - 1];
      assert.ok(body.semiMajorAxisAU > prev.semiMajorAxisAU, `${body.id} a debe crecer`);
      assert.ok(body.eccentricity >= 0 && body.eccentricity < 1, `${body.id} excentricidad válida`);
      assert.ok(body.orbitalPeriodDays > 0, `${body.id} período orbital > 0`);
      assert.ok(Array.isArray(body.atmosphereComposition) && body.atmosphereComposition.length > 0);
      assert.ok(Array.isArray(body.internalLayers) && body.internalLayers.length > 0);
    }
  });

  it("satisfies Kepler's 3rd Law (T^2 / a^3 ≈ 1 yr^2/AU^3) within 2% for all planets and Pluto", () => {
    for (const body of SOLAR_SYSTEM_DATA.slice(1)) {
      const periodYears = body.orbitalPeriodDays / 365.256363;
      const ratio = (periodYears * periodYears) / Math.pow(body.semiMajorAxisAU, 3);
      assert.ok(
        Math.abs(ratio - 1) < 0.02,
        `${body.id}: T^2/a^3 = ${ratio.toFixed(5)} fuera de tolerancia`
      );
    }
  });
});

describe('Kepler solver & 3D orbital mechanics', () => {
  it('solves Kepler equation M = E - e*sin(E) within 1e-10 across eccentricities and pre-J2000 angles', () => {
    const eccentricities = [0, 0.0167, 0.2056, 0.2488, 0.967];
    const meanAnomalies = [-12.4, -0.5, 0, 0.75, Math.PI, 5.9, 21.3];

    for (const e of eccentricities) {
      for (const mRaw of meanAnomalies) {
        const E = solveKepler(mRaw, e);
        const mNorm = normalizeAngleRad(mRaw);
        const residual = Math.abs(E - e * Math.sin(E) - mNorm);
        assert.ok(residual < 1e-10, `residual ${residual} for e=${e}, M=${mRaw}`);
      }
    }
  });

  it('preserves Euclidean radial distance r = a(1 - e*cos(E)) under 3D orbital rotations', () => {
    const mercury = SOLAR_SYSTEM_DATA.find((b) => b.id === 'mercury');
    const peri = computeOrbitalPosition3D(
      {
        a: mercury.semiMajorAxisAU,
        e: mercury.eccentricity,
        incDeg: mercury.inclinationDeg,
        omegaDeg: mercury.argumentOfPerihelion,
        ascNodeDeg: mercury.longitudeAscendingNode
      },
      0
    );
    assert.ok(Math.abs(peri.r - mercury.semiMajorAxisAU * (1 - mercury.eccentricity)) < 1e-10);
    assert.ok(Math.abs(Math.hypot(peri.x, peri.y, peri.z) - peri.r) < 1e-10);

    const aphelion = computeOrbitalPosition3D(
      {
        a: mercury.semiMajorAxisAU,
        e: mercury.eccentricity,
        incDeg: mercury.inclinationDeg,
        omegaDeg: mercury.argumentOfPerihelion,
        ascNodeDeg: mercury.longitudeAscendingNode
      },
      Math.PI
    );
    assert.ok(Math.abs(aphelion.r - mercury.semiMajorAxisAU * (1 + mercury.eccentricity)) < 1e-10);
    assert.ok(Math.abs(Math.hypot(aphelion.x, aphelion.y, aphelion.z) - aphelion.r) < 1e-10);
  });

  it('distinguishes true anomaly ν from mean anomaly M on eccentric orbits like Mercury', () => {
    const e = 0.20563;
    const M = Math.PI / 2;
    const E = solveKepler(M, e);
    const nu = eccentricToTrueAnomaly(E, e);
    assert.ok(nu > M + 0.35, `Expected true anomaly ν (${nu}) significantly ahead of M (${M})`);
  });
});

describe('Vis-viva speed, 3D distance, light-time & Hohmann transfers', () => {
  it('computes ~29.78 km/s at 1 AU and higher orbital speed at perihelion than aphelion', () => {
    const speedAt1AU = computeVisVivaSpeedKmS(1.0, 1.0);
    assert.ok(Math.abs(speedAt1AU - 29.7847) < 0.01);

    const mercury = SOLAR_SYSTEM_DATA.find((b) => b.id === 'mercury');
    const vPeri = computeVisVivaSpeedKmS(
      mercury.semiMajorAxisAU * (1 - mercury.eccentricity),
      mercury.semiMajorAxisAU
    );
    const vAph = computeVisVivaSpeedKmS(
      mercury.semiMajorAxisAU * (1 + mercury.eccentricity),
      mercury.semiMajorAxisAU
    );
    assert.ok(vPeri > mercury.meanOrbitalSpeedKms && mercury.meanOrbitalSpeedKms > vAph);
  });

  it('computes physical 3D Earth-Mars distance and 499s light-time per AU', () => {
    assert.ok(Math.abs(computeLightTimeSeconds(1.0) - 499.005) < 0.01);

    const earth = SOLAR_SYSTEM_DATA.find((b) => b.id === 'earth');
    const mars = SOLAR_SYSTEM_DATA.find((b) => b.id === 'mars');

    for (const ep of HISTORICAL_EPOCHS) {
      const ts = ep.isoDate ? Date.parse(ep.isoDate) : J2000_MS;
      const eEph = computeBodyEphemeris(earth, ts);
      const mEph = computeBodyEphemeris(mars, ts);
      const distAU = computeEuclideanDistanceAU(eEph.helioAU, mEph.helioAU);
      assert.ok(distAU >= 0.35 && distAU <= 2.75, `Earth-Mars dist ${distAU} AU out of physical bounds`);
    }
  });

  it('computes classic Earth-Mars Hohmann transfer (~259 days, ~5.59 km/s total Δv, ~780d synodic)', () => {
    const sun = SOLAR_SYSTEM_DATA.find((b) => b.id === 'sun');
    const earth = SOLAR_SYSTEM_DATA.find((b) => b.id === 'earth');
    const mars = SOLAR_SYSTEM_DATA.find((b) => b.id === 'mars');

    assert.equal(computeHohmannTransfer(sun, earth), null);
    assert.equal(computeHohmannTransfer(earth, earth), null);

    const earthToMars = computeHohmannTransfer(earth, mars);
    const marsToEarth = computeHohmannTransfer(mars, earth);
    assert.ok(earthToMars);
    assert.ok(Math.abs(earthToMars.transferTimeDays - 258.9) < 1.5);
    assert.ok(Math.abs(earthToMars.totalDeltaVKms - 5.59) < 0.15);
    assert.ok(Math.abs(earthToMars.synodicPeriodDays - 780) < 3);
    assert.ok(Math.abs(earthToMars.transferTimeDays - marsToEarth.transferTimeDays) < 1e-9);
  });
});

describe('Historical epochs & GLSL shaders', () => {
  it('validates all HISTORICAL_EPOCHS and exact J2000 reference Julian Date', () => {
    assert.equal(dateToJ2000Days(J2000_MS), 0);
    assert.equal(dateToJulianDate(J2000_MS), 2451545.0);

    for (const ep of HISTORICAL_EPOCHS) {
      assert.ok(ep.id && ep.label);
      if (ep.isoDate !== null) {
        assert.ok(Number.isFinite(Date.parse(ep.isoDate)), `Invalid ISO date in ${ep.id}`);
      }
    }
  });

  it('exports non-empty WebGL GLSL vertex and fragment shaders', () => {
    const testDir = dirname(fileURLToPath(import.meta.url));
    const shadersSource = readFileSync(join(testDir, '..', 'shaders.js'), 'utf8');

    for (const exportName of [
      'SUN_VERTEX_SHADER',
      'SUN_FRAGMENT_SHADER',
      'ATMOSPHERE_VERTEX_SHADER',
      'ATMOSPHERE_FRAGMENT_SHADER'
    ]) {
      const match = shadersSource.match(new RegExp(`export const ${exportName}\\s*=\\s*\\\`([\\s\\S]*?)\\\`;`));
      assert.ok(match && match[1].trim().length > 40, `Missing GLSL shader ${exportName}`);
      if (exportName.includes('VERTEX')) {
        assert.match(match[1], /gl_Position/);
      } else {
        assert.match(match[1], /gl_FragColor/);
      }
    }
  });
});
