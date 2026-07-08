/// <reference lib="deno.ns" />

const TWO_PI = Math.PI * 2;
const EARTH_RADIUS_METERS = 6_378_137;

export interface SyntheticCity {
  readonly index: number;
  readonly code: string;
  readonly name: string;
  readonly latitudeRadians: number;
  readonly longitudeRadians: number;
}

export interface SyntheticEdge {
  readonly originIndex: number;
  readonly destinationIndex: number;
  readonly transportModeCode: number;
  readonly yearBegin: number;
  readonly yearEnd: number;
}

export interface SyntheticDataset {
  readonly cities: readonly SyntheticCity[];
  readonly edges: readonly SyntheticEdge[];
  readonly years: readonly number[];
  readonly yearCount: number;
}

// ── Deterministic PRNG (mulberry32) ───────────────────────────────────────────

function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Quadrant helpers ──────────────────────────────────────────────────────────

const EXCLUDE_LAT_DEG = 0.5;
const EXCLUDE_LON_DEG = 0.5;

function excludeBandLat(): number {
  return (EXCLUDE_LAT_DEG * Math.PI) / 180;
}

function excludeBandLon(): number {
  return (EXCLUDE_LON_DEG * Math.PI) / 180;
}

function randomInQuadrant(
  rng: () => number,
  latSign: 1 | -1,
  lonSign: 1 | -1,
): { lat: number; lon: number } {
  const latBand = (Math.PI / 2) - excludeBandLat();
  const lat = latSign * (excludeBandLat() + rng() * latBand);
  const lonRange = Math.PI - excludeBandLon();
  const lon = lonSign * (excludeBandLon() + rng() * lonRange);
  return { lat, lon };
}

// ── Generation ────────────────────────────────────────────────────────────────

const YEAR_BEGIN = 2000;
const YEAR_END = 2019;
const YEARS: number[] = [];
for (let y = YEAR_BEGIN; y <= YEAR_END; y++) YEARS.push(y);

type EdgeTarget = { cityIndex: number; distance: number };

export function generateSyntheticDataset(
  citiesPerCountry: number,
  minEdgesPerCity: number,
  maxEdgesPerCity: number,
  airEdgeRatio: number,
  seed: number,
): SyntheticDataset {
  const totalCities = citiesPerCountry * 4;
  const rng = mulberry32(seed);

  // Generate city positions
  const cities: SyntheticCity[] = [];
  const lonLats: { lat: number; lon: number }[] = [];
  const ecef: [number, number, number][] = [];

  for (let country = 0; country < 4; country++) {
    const latSign: 1 | -1 = country < 2 ? 1 : -1;
    const lonSign: 1 | -1 = country % 2 === 0 ? 1 : -1;

    for (let i = 0; i < citiesPerCountry; i++) {
      const { lat, lon } = randomInQuadrant(rng, latSign, lonSign);
      const idx = cities.length;
      const code = `C${String(idx).padStart(5, '0')}`;
      const name = `City-${idx}`;
      cities.push({ index: idx, code, name, latitudeRadians: lat, longitudeRadians: lon });
      lonLats.push({ lat, lon });
      ecef.push(latLonToEcef(lat, lon));
    }
  }

  // Generate edges: for each city, pick 20-50 random targets
  const allEdges: SyntheticEdge[] = [];
  const edgeSet = new Set<string>();

  function edgeKey(a: number, b: number): string {
    return a < b ? `${a}-${b}` : `${b}-${a}`;
  }

  function latLonToEcef(lat: number, lon: number): [number, number, number] {
    const cosLat = Math.cos(lat);
    return [
      EARTH_RADIUS_METERS * cosLat * Math.cos(lon),
      EARTH_RADIUS_METERS * cosLat * Math.sin(lon),
      EARTH_RADIUS_METERS * Math.sin(lat),
    ];
  }

  function greatCircleDistance(
    a: [number, number, number],
    b: [number, number, number],
  ): number {
    const dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2];
    return Math.hypot(dx, dy, dz);
  }

  // Precompute distances for all city pairs
  const distances: number[][] = [];
  for (let a = 0; a < totalCities; a++) {
    distances[a] = [];
    for (let b = 0; b < totalCities; b++) {
      distances[a][b] = a === b ? Infinity : greatCircleDistance(ecef[a], ecef[b]);
    }
  }

  for (let originIdx = 0; originIdx < totalCities; originIdx++) {
    const edgeCount = minEdgesPerCity + Math.floor(rng() * (maxEdgesPerCity - minEdgesPerCity + 1));
    const airCount = Math.round(edgeCount * airEdgeRatio);
    const landCount = edgeCount - airCount;

    // Build candidate lists
    const sameCountryLand: EdgeTarget[] = [];
    const otherCountryAir: EdgeTarget[] = [];

    for (let destIdx = 0; destIdx < totalCities; destIdx++) {
      if (destIdx === originIdx) continue;
      const d = distances[originIdx][destIdx];
      if (edgeSet.has(edgeKey(originIdx, destIdx))) continue;

      const originCountry = Math.floor(originIdx / citiesPerCountry);
      const destCountry = Math.floor(destIdx / citiesPerCountry);

      if (originCountry === destCountry) {
        sameCountryLand.push({ cityIndex: destIdx, distance: d });
      } else {
        otherCountryAir.push({ cityIndex: destIdx, distance: d });
      }
    }

    // Sort by distance (closest first for land, farthest first for air)
    sameCountryLand.sort((a, b) => a.distance - b.distance);
    otherCountryAir.sort((a, b) => b.distance - a.distance);

    // Pick land edges (closest), assigned transport modes by distance
    const landPick = Math.min(landCount, sameCountryLand.length);
    for (let i = 0; i < landPick; i++) {
      const target = sameCountryLand[i];
      edgeSet.add(edgeKey(originIdx, target.cityIndex));
      const distKm = target.distance / 1000;
      let modeCode: number;
      if (distKm < 500) {
        modeCode = rng() < 0.6 ? 7 : 3; // Road (60%) or Train (40%)
      } else if (distKm < 2000) {
        modeCode = rng() < 0.5 ? 3 : 31; // Train (50%) or HST (50%)
      } else {
        modeCode = 31; // HST for long terrestrial routes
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
    }

    // Pick air edges (farthest)
    const remainingEdgeCount = edgeCount - landPick;
    const airPick = Math.min(remainingEdgeCount, otherCountryAir.length);
    for (let i = 0; i < airPick; i++) {
      const target = otherCountryAir[i];
      edgeSet.add(edgeKey(originIdx, target.cityIndex));
      const distKm = target.distance / 1000;
      const modeCode = distKm > 4000 && rng() < 0.2 ? 11 : 1; // Supersonic for very long (20%), else Aircraft
      const yb = YEAR_BEGIN + Math.floor(rng() * 3);
      const ye = YEAR_END - Math.floor(rng() * 2);
      allEdges.push({
        originIndex: originIdx,
        destinationIndex: target.cityIndex,
        transportModeCode: modeCode,
        yearBegin: yb,
        yearEnd: Math.max(yb, ye),
      });
    }
  }

  return {
    cities,
    edges: allEdges,
    years: YEARS,
    yearCount: YEARS.length,
  };
}

// ── Road alpha generation ─────────────────────────────────────────────────────

export function generateRoadAlphas(
  cityCount: number,
  years: readonly number[],
  seed: number,
): Float32Array {
  const rng = mulberry32(seed + 999);
  const alphas = new Float32Array(cityCount * years.length);
  for (let ci = 0; ci < cityCount; ci++) {
    const base = 3 + rng() * 4; // 3-7° base road alpha
    for (let yi = 0; yi < years.length; yi++) {
      const yearProgress = yi / years.length;
      const yearlyIncrease = yearProgress * (1 + rng() * 2); // +1-3° over 20 years
      const noise = (rng() - 0.5) * 0.5; // ±0.25° noise
      alphas[ci * years.length + yi] = base + yearlyIncrease + noise;
    }
  }
  return alphas;
}

// ── Transport link alpha generation ───────────────────────────────────────────

export function generateLinkAlphas(
  edges: readonly SyntheticEdge[],
  roadAlphas: Float32Array,
  years: readonly number[],
): { citiesDict: Float32Array; cityLinks: Float32Array } {
  const cityCount = edges.length > 0 ? Math.max(...edges.map(e => Math.max(e.originIndex, e.destinationIndex))) + 1 : 0;
  const yearCount = years.length;

  // Count edges per city per year
  const edgeCounts = new Uint32Array(cityCount);
  for (const edge of edges) {
    edgeCounts[edge.originIndex]++;
  }

  const totalEdges = edges.length;
  const citiesDict = new Float32Array(cityCount * 2);
  const cityLinks = new Float32Array(totalEdges * yearCount * 2);

  let cursor = 0;
  for (let ci = 0; ci < cityCount; ci++) {
    if (edgeCounts[ci] === 0) {
      citiesDict[ci * 2] = -1;
      citiesDict[ci * 2 + 1] = -1;
    } else {
      citiesDict[ci * 2] = cursor;
      citiesDict[ci * 2 + 1] = cursor + edgeCounts[ci] - 1;
      cursor += edgeCounts[ci];
    }
  }

  // For simplicity, use a single link alpha per edge (based on transport mode)
  // In reality this would vary per year, but for the benchmark it's fine
  const edgeAlpha: number[] = [];
  for (const edge of edges) {
    // Smaller alpha = faster transport (narrower cone)
    switch (edge.transportModeCode) {
      case 11: edgeAlpha.push(0.005); break; // Supersonic
      case 1:  edgeAlpha.push(0.015); break; // Aircraft
      case 31: edgeAlpha.push(0.02);  break; // HST
      case 3:  edgeAlpha.push(0.035); break; // Train
      default: edgeAlpha.push(0.05);  break; // Road
    }
  }

  for (let yi = 0; yi < yearCount; yi++) {
    const yearOffset = yi * totalEdges;
    for (let ei = 0; ei < edges.length; ei++) {
      const alpha = edgeAlpha[ei];
      const roadAlpha = roadAlphas[edges[ei].originIndex * yearCount + yi];
      const linkAlpha = Math.min(alpha, roadAlpha);
      // Azimuth will be filled later (requires geometry)
      cityLinks[(yearOffset + ei) * 2] = 0; // placeholder
      cityLinks[(yearOffset + ei) * 2 + 1] = linkAlpha;
    }
  }

  return { citiesDict, cityLinks };
}

// ── Export dataset to CSV + GeoJSON ────────────────────────────────────────────

function rad2deg(r: number): number {
  return (r * 180) / Math.PI;
}

export async function exportDatasetToFiles(
  dataset: SyntheticDataset,
  outDir: string,
): Promise<void> {
  await Deno.mkdir(outDir, { recursive: true });

  // ── cities.csv ────────────────────────────────────────────────────────────
  const cityLines = ['cityCode,cityName,latitude,longitude,radius'];
  for (const c of dataset.cities) {
    const lat = rad2deg(c.latitudeRadians).toFixed(6);
    const lon = rad2deg(c.longitudeRadians).toFixed(6);
    cityLines.push(`${c.index},${c.name},${lat},${lon},1`);
  }
  await Deno.writeTextFile(`${outDir}/cities.csv`, cityLines.join('\n') + '\n');

  // ── transport_modes.csv ──────────────────────────────────────────────────
  const modeLines = ['name,code,terrestrial'];
  modeLines.push('Road,7,1');
  modeLines.push('Train,3,1');
  modeLines.push('HST,31,1');
  modeLines.push('Aircraft,1,0');
  modeLines.push('Supersonic,11,0');
  await Deno.writeTextFile(`${outDir}/transport_modes.csv`, modeLines.join('\n') + '\n');

  // ── transport_mode_speed.csv ──────────────────────────────────────────────
  // Required columns: year,transportModeCode,speedKPH
  const speedLines = ['year,transportModeCode,speedKPH'];
  const modeSpeeds: Record<number, { base: number; max: number; growth: number }> = {
    1: { base: 100, max: 900, growth: 20 },    // Aircraft
    11: { base: 1200, max: 2200, growth: 20 },  // Supersonic
    3: { base: 40, max: 120, growth: 1.5 },     // Train
    31: { base: 80, max: 350, growth: 5 },      // HST
    7: { base: 30, max: 80, growth: 1 },        // Road
  };
  // Historical speeds (pre-2000) for backward compatibility
  for (let y = 1900; y < 2000; y += 10) {
    for (const [code, spec] of Object.entries(modeSpeeds)) {
      const speed = Math.min(spec.max, spec.base + ((y - 1900) / 100) * (spec.max - spec.base) * 0.3);
      speedLines.push(`${y},${code},${Math.round(speed)}`);
    }
  }
  // Dataset years (2000–2019)
  for (const y of dataset.years) {
    for (const [code, spec] of Object.entries(modeSpeeds)) {
      const yearProgress = (y - dataset.years[0]) / dataset.years.length;
      const speed = Math.min(spec.max, spec.growth > 0
        ? spec.base + (spec.max - spec.base) * (yearProgress * 0.5 + 0.5)
        : spec.base);
      speedLines.push(`${y},${code},${Math.round(speed)}`);
    }
  }
  await Deno.writeTextFile(`${outDir}/transport_mode_speed.csv`, speedLines.join('\n') + '\n');

  // ── transport_network.csv ─────────────────────────────────────────────────
  const netLines = ['transportModeCode,cityCodeOri,cityCodeDes,eYearBegin,eYearEnd'];
  for (const e of dataset.edges) {
    netLines.push(`${e.transportModeCode},${e.originIndex},${e.destinationIndex},${e.yearBegin},${e.yearEnd}`);
  }
  await Deno.writeTextFile(`${outDir}/transport_network.csv`, netLines.join('\n') + '\n');

  // ── population.csv ────────────────────────────────────────────────────────
  const popHeaders = ['cityCode', ...dataset.years.map(y => `pop${y}`)];
  const popLines = [popHeaders.join(',')];
  const rng = mulberry32(9999);
  for (const c of dataset.cities) {
    const basePop = 10000 + Math.floor(rng() * 5000000);
    const growthRate = 0.005 + rng() * 0.02;
    const pops = dataset.years.map((y, yi) => Math.round(basePop * (1 + growthRate) ** yi));
    popLines.push(`${c.index},${pops.join(',')}`);
  }
  await Deno.writeTextFile(`${outDir}/population.csv`, popLines.join('\n') + '\n');

  // ── countries.geojson ─────────────────────────────────────────────────────
  // 4 quadrants: NE, NW, SE, SW (each as a polygon covering valid lat/lon range minus exclusion bands)
  const EXC = 0.5;
  const countryDefs = [
    { name: 'Country-NE', latMin: EXC, latMax: 90, lonMin: EXC, lonMax: 180 - EXC },
    { name: 'Country-NW', latMin: EXC, latMax: 90, lonMin: -(180 - EXC), lonMax: -EXC },
    { name: 'Country-SE', latMin: -(90 - EXC), latMax: -EXC, lonMin: EXC, lonMax: 180 - EXC },
    { name: 'Country-SW', latMin: -(90 - EXC), latMax: -EXC, lonMin: -(180 - EXC), lonMax: -EXC },
  ];

  const features = countryDefs.map((def, idx) => {
    // Build a polygon ring (clockwise, exterior) for the rectangle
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

  const geojson = {
    type: 'FeatureCollection',
    features,
  };
  await Deno.writeTextFile(`${outDir}/countries.geojson`, JSON.stringify(geojson, null, 2) + '\n');

  console.log(`  Dataset exported to ${outDir}/`);
  console.log(`    cities.csv: ${dataset.cities.length} cities`);
  console.log(`    transport_network.csv: ${dataset.edges.length} edges`);
  console.log(`    population.csv: ${dataset.years.length} years`);
  console.log(`    countries.geojson: ${countryDefs.length} countries`);
}
