#!/usr/bin/env node
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TWO_PI = Math.PI * 2;
const EARTH_RADIUS_METERS = 6_378_137;

const CITIES_PER_COUNTRY = 1250;
const MIN_EDGES_PER_CITY = 60;
const MAX_EDGES_PER_CITY = 60;
const AIR_EDGE_RATIO = 0.5;
const DATASET_SEED = 42;

const YEAR_BEGIN = 2000;
const YEAR_END = 2019;
const YEARS = Array.from({ length: YEAR_END - YEAR_BEGIN + 1 }, (_, i) => YEAR_BEGIN + i);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.resolve(rootDir, 'benchmark', 'synthetic-dataset');

function mulberry32(seed) {
  let s = seed | 0;
  return () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const EXCLUDE_LAT_DEG = 0.5;
const EXCLUDE_LON_DEG = 0.5;

function excludeBandLat() {
  return (EXCLUDE_LAT_DEG * Math.PI) / 180;
}

function excludeBandLon() {
  return (EXCLUDE_LON_DEG * Math.PI) / 180;
}

function randomInQuadrant(rng, latSign, lonSign) {
  const latBand = (Math.PI / 2) - excludeBandLat();
  const lat = latSign * (excludeBandLat() + rng() * latBand);
  const lonRange = Math.PI - excludeBandLon();
  const lon = lonSign * (excludeBandLon() + rng() * lonRange);
  return { lat, lon };
}

function latLonToEcef(lat, lon) {
  const cosLat = Math.cos(lat);
  return [
    EARTH_RADIUS_METERS * cosLat * Math.cos(lon),
    EARTH_RADIUS_METERS * cosLat * Math.sin(lon),
    EARTH_RADIUS_METERS * Math.sin(lat),
  ];
}

function greatCircleDistance(a, b) {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return Math.hypot(dx, dy, dz);
}

export function generateSyntheticDataset(citiesPerCountry, minEdgesPerCity, maxEdgesPerCity, airEdgeRatio, seed) {
  const totalCities = citiesPerCountry * 4;
  const rng = mulberry32(seed);

  const cities = [];
  const ecef = [];

  for (let country = 0; country < 4; country += 1) {
    const latSign = country < 2 ? 1 : -1;
    const lonSign = country % 2 === 0 ? 1 : -1;

    for (let i = 0; i < citiesPerCountry; i += 1) {
      const { lat, lon } = randomInQuadrant(rng, latSign, lonSign);
      const idx = cities.length;
      const code = `C${String(idx).padStart(5, '0')}`;
      const name = `City-${idx}`;
      cities.push({ index: idx, code, name, latitudeRadians: lat, longitudeRadians: lon });
      ecef.push(latLonToEcef(lat, lon));
    }
  }

  const allEdges = [];
  const edgeSet = new Set();

  const edgeKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);

  const distances = Array.from({ length: totalCities }, () => new Array(totalCities).fill(Infinity));
  for (let a = 0; a < totalCities; a += 1) {
    for (let b = 0; b < totalCities; b += 1) {
      if (a !== b) distances[a][b] = greatCircleDistance(ecef[a], ecef[b]);
    }
  }

  for (let originIdx = 0; originIdx < totalCities; originIdx += 1) {
    const edgeCount = minEdgesPerCity + Math.floor(rng() * (maxEdgesPerCity - minEdgesPerCity + 1));
    const airCount = Math.round(edgeCount * airEdgeRatio);
    const landCount = edgeCount - airCount;

    const sameCountryLand = [];
    const otherCountryAir = [];

    for (let destIdx = 0; destIdx < totalCities; destIdx += 1) {
      if (destIdx === originIdx) continue;
      const key = edgeKey(originIdx, destIdx);
      if (edgeSet.has(key)) continue;

      const d = distances[originIdx][destIdx];
      const originCountry = Math.floor(originIdx / citiesPerCountry);
      const destCountry = Math.floor(destIdx / citiesPerCountry);

      if (originCountry === destCountry) {
        sameCountryLand.push({ cityIndex: destIdx, distance: d });
      } else {
        otherCountryAir.push({ cityIndex: destIdx, distance: d });
      }
    }

    sameCountryLand.sort((a, b) => a.distance - b.distance);
    otherCountryAir.sort((a, b) => b.distance - a.distance);

    const landPick = Math.min(landCount, sameCountryLand.length);
    let landAdded = 0;
    for (const target of sameCountryLand) {
      if (landAdded >= landPick) break;
      const key = edgeKey(originIdx, target.cityIndex);
      if (edgeSet.has(key)) continue;
      edgeSet.add(key);
      const distKm = target.distance / 1000;
      let modeCode;
      if (distKm < 500) {
        modeCode = rng() < 0.6 ? 7 : 3;
      } else if (distKm < 2000) {
        modeCode = rng() < 0.5 ? 3 : 31;
      } else {
        modeCode = 31;
      }
      const yb = YEAR_BEGIN + Math.floor(rng() * 5);
      const ye = YEAR_END - Math.floor(rng() * 3);
      allEdges.push({
        originIndex: originIdx,
        destinationIndex: target.cityIndex,
        transportModeCode: modeCode,
        yearBegin: yb,
        yearEnd: Math.max(yb, ye),
      });
      landAdded += 1;
    }

    const remainingEdgeCount = edgeCount - landAdded;
    const airPick = Math.min(remainingEdgeCount, otherCountryAir.length);
    let airAdded = 0;
    for (const target of otherCountryAir) {
      if (airAdded >= airPick) break;
      const key = edgeKey(originIdx, target.cityIndex);
      if (edgeSet.has(key)) continue;
      edgeSet.add(key);
      const distKm = target.distance / 1000;
      const modeCode = distKm > 4000 && rng() < 0.2 ? 11 : 1;
      const yb = YEAR_BEGIN + Math.floor(rng() * 3);
      const ye = YEAR_END - Math.floor(rng() * 2);
      allEdges.push({
        originIndex: originIdx,
        destinationIndex: target.cityIndex,
        transportModeCode: modeCode,
        yearBegin: yb,
        yearEnd: Math.max(yb, ye),
      });
      airAdded += 1;
    }
  }

  return {
    cities,
    edges: allEdges,
    years: YEARS,
    yearCount: YEARS.length,
  };
}

export function generateRoadAlphas(cityCount, years, seed) {
  const rng = mulberry32(seed + 999);
  const alphas = new Float32Array(cityCount * years.length);
  for (let ci = 0; ci < cityCount; ci += 1) {
    const base = 3 + rng() * 4;
    for (let yi = 0; yi < years.length; yi += 1) {
      const yearProgress = yi / years.length;
      const yearlyIncrease = yearProgress * (1 + rng() * 2);
      const noise = (rng() - 0.5) * 0.5;
      alphas[ci * years.length + yi] = base + yearlyIncrease + noise;
    }
  }
  return alphas;
}

export function generateLinkAlphas(edges, roadAlphas, years) {
  let maxCityIndex = -1;
  for (const edge of edges) {
    if (edge.originIndex > maxCityIndex) maxCityIndex = edge.originIndex;
    if (edge.destinationIndex > maxCityIndex) maxCityIndex = edge.destinationIndex;
  }
  const cityCount = maxCityIndex >= 0 ? maxCityIndex + 1 : 0;
  const yearCount = years.length;
  const edgeCounts = new Uint32Array(cityCount);
  for (const edge of edges) edgeCounts[edge.originIndex] += 1;

  const totalEdges = edges.length;
  const citiesDict = new Float32Array(cityCount * 2);
  const cityLinks = new Float32Array(totalEdges * yearCount * 2);

  let cursor = 0;
  for (let ci = 0; ci < cityCount; ci += 1) {
    if (edgeCounts[ci] === 0) {
      citiesDict[ci * 2] = -1;
      citiesDict[ci * 2 + 1] = -1;
    } else {
      citiesDict[ci * 2] = cursor;
      citiesDict[ci * 2 + 1] = cursor + edgeCounts[ci] - 1;
      cursor += edgeCounts[ci];
    }
  }

  const edgeAlpha = [];
  for (const edge of edges) {
    switch (edge.transportModeCode) {
      case 11: edgeAlpha.push(0.005); break;
      case 1: edgeAlpha.push(0.015); break;
      case 31: edgeAlpha.push(0.02); break;
      case 3: edgeAlpha.push(0.035); break;
      default: edgeAlpha.push(0.05); break;
    }
  }

  for (let yi = 0; yi < yearCount; yi += 1) {
    const yearOffset = yi * totalEdges;
    for (let ei = 0; ei < edges.length; ei += 1) {
      const alpha = edgeAlpha[ei];
      const roadAlpha = roadAlphas[edges[ei].originIndex * yearCount + yi];
      const linkAlpha = Math.min(alpha, roadAlpha);
      cityLinks[(yearOffset + ei) * 2] = 0;
      cityLinks[(yearOffset + ei) * 2 + 1] = linkAlpha;
    }
  }

  return { citiesDict, cityLinks };
}

function rad2deg(r) {
  return (r * 180) / Math.PI;
}

export async function exportDatasetToFiles(dataset, targetDir) {
  await rm(targetDir, { recursive: true, force: true });
  await mkdir(targetDir, { recursive: true });

  const cityLines = ['cityCode,cityName,latitude,longitude,radius'];
  for (const c of dataset.cities) {
    const lat = rad2deg(c.latitudeRadians).toFixed(6);
    const lon = rad2deg(c.longitudeRadians).toFixed(6);
    cityLines.push(`${c.index},${c.name},${lat},${lon},1`);
  }
  await writeFile(path.join(targetDir, 'cities.csv'), `${cityLines.join('\n')}\n`, 'utf8');

  const modeLines = ['name,code,terrestrial'];
  modeLines.push('Road,7,1');
  modeLines.push('Train,3,1');
  modeLines.push('HST,31,1');
  modeLines.push('Aircraft,1,0');
  modeLines.push('Supersonic,11,0');
  await writeFile(path.join(targetDir, 'transport_modes.csv'), `${modeLines.join('\n')}\n`, 'utf8');

  const speedLines = ['year,transportModeCode,speedKPH'];
  const modeSpeeds = {
    1: { base: 100, max: 900, growth: 20 },
    11: { base: 1200, max: 2200, growth: 20 },
    3: { base: 40, max: 120, growth: 1.5 },
    31: { base: 80, max: 350, growth: 5 },
    7: { base: 30, max: 80, growth: 1 },
  };
  for (let y = 1900; y < 2000; y += 10) {
    for (const [code, spec] of Object.entries(modeSpeeds)) {
      const speed = Math.min(spec.max, spec.base + ((y - 1900) / 100) * (spec.max - spec.base) * 0.3);
      speedLines.push(`${y},${code},${Math.round(speed)}`);
    }
  }
  for (const y of dataset.years) {
    for (const [code, spec] of Object.entries(modeSpeeds)) {
      const yearProgress = (y - dataset.years[0]) / dataset.years.length;
      const speed = Math.min(spec.max, spec.growth > 0
        ? spec.base + (spec.max - spec.base) * (yearProgress * 0.5 + 0.5)
        : spec.base);
      speedLines.push(`${y},${code},${Math.round(speed)}`);
    }
  }
  await writeFile(path.join(targetDir, 'transport_mode_speed.csv'), `${speedLines.join('\n')}\n`, 'utf8');

  const netLines = ['transportModeCode,cityCodeOri,cityCodeDes,eYearBegin,eYearEnd'];
  for (const e of dataset.edges) {
    netLines.push(`${e.transportModeCode},${e.originIndex},${e.destinationIndex},${e.yearBegin},${e.yearEnd}`);
  }
  await writeFile(path.join(targetDir, 'transport_network.csv'), `${netLines.join('\n')}\n`, 'utf8');

  const popHeaders = ['cityCode', ...dataset.years.map((y) => `pop${y}`)];
  const popLines = [popHeaders.join(',')];
  const rng = mulberry32(9999);
  for (const c of dataset.cities) {
    const basePop = 10000 + Math.floor(rng() * 5_000_000);
    const growthRate = 0.005 + rng() * 0.02;
    const pops = dataset.years.map((_, yi) => Math.round(basePop * (1 + growthRate) ** yi));
    popLines.push(`${c.index},${pops.join(',')}`);
  }
  await writeFile(path.join(targetDir, 'population.csv'), `${popLines.join('\n')}\n`, 'utf8');

  const EXC = 0.5;
  const countryDefs = [
    { name: 'Country-NE', latMin: EXC, latMax: 90, lonMin: EXC, lonMax: 180 - EXC },
    { name: 'Country-NW', latMin: EXC, latMax: 90, lonMin: -(180 - EXC), lonMax: -EXC },
    { name: 'Country-SE', latMin: -(90 - EXC), latMax: -EXC, lonMin: EXC, lonMax: 180 - EXC },
    { name: 'Country-SW', latMin: -(90 - EXC), latMax: -EXC, lonMin: -(180 - EXC), lonMax: -EXC },
  ];

  const features = countryDefs.map((def, idx) => {
    const ring = [
      [def.lonMin, def.latMin],
      [def.lonMax, def.latMin],
      [def.lonMax, def.latMax],
      [def.lonMin, def.latMax],
      [def.lonMin, def.latMin],
    ];
    return {
      type: 'Feature',
      properties: { name: def.name, countryCode: idx },
      geometry: { type: 'Polygon', coordinates: [ring] },
    };
  });

  await writeFile(
    path.join(targetDir, 'countries.geojson'),
    `${JSON.stringify({ type: 'FeatureCollection', features }, null, 2)}\n`,
    'utf8',
  );

  console.log(`Dataset exported to ${path.relative(rootDir, targetDir)}/`);
  console.log(`  cities.csv: ${dataset.cities.length} cities`);
  console.log(`  transport_network.csv: ${dataset.edges.length} edges`);
  console.log(`  population.csv: ${dataset.years.length} years`);
  console.log(`  countries.geojson: ${countryDefs.length} countries`);
}

async function main() {
  const dataset = generateSyntheticDataset(CITIES_PER_COUNTRY, MIN_EDGES_PER_CITY, MAX_EDGES_PER_CITY, AIR_EDGE_RATIO, DATASET_SEED);
  const roadAlphas = generateRoadAlphas(dataset.cities.length, dataset.years, DATASET_SEED);
  const _links = generateLinkAlphas(dataset.edges, roadAlphas, dataset.years);
  await exportDatasetToFiles(dataset, outDir);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
