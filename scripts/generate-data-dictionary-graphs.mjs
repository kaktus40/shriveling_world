#!/usr/bin/env node
/**
 * Generate flow diagrams for the data-dictionary using Graphviz.
 * Reads the data-dictionary.md, extracts dataset/buffer metadata,
 * and produces 4 PNGs:
 *   - data-dictionary-flow.png (global)
 *   - flow-cones.png
 *   - flow-courbes.png
 *   - flow-pays.png
 *
 * Color coding by lifetime:
 *   - dataset (blue)    : per-dataset, never changes
 *   - topology (green)  : per-topology, changes when topology changes
 *   - per-year (orange) : re-computed per year
 *   - per-dispatch (yellow)
 *   - on-demand (pink)
 *   - sources (gray)
 */

import { execSync } from 'child_process';
import { readFileSync, writeFileSync, statSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const rootDir = join(__dirname, '..');
const mdPath = join(rootDir, 'docs', 'data-dictionary', 'data-dictionary.md');
const outDir = join(rootDir, 'docs', 'data-dictionary');

console.log('Reading data-dictionary.md...');
const md = readFileSync(mdPath, 'utf-8');

/**
 * Hard-coded dataset/buffer catalog (extracted from data-dictionary §CURVE_HEIGHT_KERNEL etc.).
 * Lifetime colors:
 *   dataset   -> #93c5fd (light blue)
 *   topology  -> #86efac (light green)
 *   per-year  -> #fdba74 (orange)
 *   dispatch  -> #fde68a (yellow)
 *   ondemand  -> #f9a8d4 (pink)
 *   source    -> #d4d4d8 (gray)
 */

const COLORS = {
  dataset: '#bfdbfe',
  topology: '#bbf7d0',
  'per-year': '#fed7aa',
  dispatch: '#fef3c7',
  ondemand: '#fbcfe8',
  source: '#e4e4e7',
};

const ALL = {
  // ===== DATASET =====
  'World cities':         { kind: 'dataset',  fam: 'shared' },
  'TPays City Data':      { kind: 'dataset',  fam: 'pays' },
  'TPays Contour Meta':   { kind: 'dataset',  fam: 'pays' },
  'TPays Contour NVectors': { kind: 'dataset', fam: 'pays' },
  'Contour Precompute':   { kind: 'dataset',  fam: 'pays' },
  'Cone N-vectors':       { kind: 'dataset',  fam: 'cones' },
  'Cone arcs':            { kind: 'dataset',  fam: 'cones' },
  'World edges':          { kind: 'dataset',  fam: 'courbes' },
  'Topo Chunks':          { kind: 'dataset',  fam: 'courbes' },
  'Geo countries':        { kind: 'source',   fam: 'pays' },

  // ===== TOPOLOGY =====
  'edge_index_per_chunk': { kind: 'topology', fam: 'courbes' },
  'curve_invariants':     { kind: 'topology', fam: 'courbes' },
  'City matrices':        { kind: 'topology', fam: 'pays' },
  'Country contour':      { kind: 'topology', fam: 'pays' },

  // ===== PER-YEAR =====
  'Vmax (year)':          { kind: 'per-year', fam: 'courbes' },
  'Vmode (year)':         { kind: 'per-year', fam: 'courbes' },
  'yearly_edge_samples':  { kind: 'per-year', fam: 'courbes' },
  'curve_controls':       { kind: 'per-year', fam: 'courbes' },
  'vmodeBuffer':          { kind: 'per-year', fam: 'courbes' },
  'hBuffer':              { kind: 'per-year', fam: 'courbes' },
  'Year cones':           { kind: 'per-year', fam: 'cones' },

  // ===== PER-DISPATCH =====
  'tCones Output':        { kind: 'dispatch', fam: 'cones' },
  'Tpays Output':         { kind: 'dispatch', fam: 'pays' },

  // ===== ON-DEMAND =====
  'final-curves':         { kind: 'ondemand', fam: 'courbes' },
  'final-countries':      { kind: 'ondemand', fam: 'pays' },
  'Country Ray Cast':     { kind: 'ondemand', fam: 'pays' },
  'CURVE_CONTROL_POINTS': { kind: 'ondemand', fam: 'courbes' },
  'CURVE_HEIGHT_KERNEL':  { kind: 'ondemand', fam: 'courbes' },
};

const EDGES = [
  // sources
  ['Geo countries', 'TPays Contour NVectors'],
  ['World cities', 'TPays City Data'],
  ['World cities', 'City matrices'],
  ['World edges', 'edge_index_per_chunk'],
  ['World edges', 'Topo Chunks'],
  ['World cities', 'Cone N-vectors'],

  // topology
  ['TPays City Data', 'TPays Contour Meta'],
  ['TPays Contour Meta', 'TPays Contour NVectors'],
  ['City matrices', 'Tpays Output'],
  ['TPays City Data', 'Tpays Output'],
  ['TPays Contour NVectors', 'Tpays Output'],
  ['TPays Output', 'final-countries'],
  ['TPays Output', 'Country Ray Cast'],
  ['Country Ray Cast', 'final-countries'],

  ['edge_index_per_chunk', 'curve_invariants'],
  ['curve_invariants', 'yearly_edge_samples'],
  ['yearly_edge_samples', 'curve_controls'],
  ['Topo Chunks', 'curve_invariants'],
  ['Vmax (year)', 'CURVE_HEIGHT_KERNEL'],
  ['Vmode (year)', 'vmodeBuffer'],
  ['curve_controls', 'CURVE_HEIGHT_KERNEL'],
  ['vmodeBuffer', 'CURVE_HEIGHT_KERNEL'],
  ['CURVE_HEIGHT_KERNEL', 'hBuffer'],
  ['hBuffer', 'final-curves'],
  ['curve_controls', 'CURVE_CONTROL_POINTS'],
  ['CURVE_CONTROL_POINTS', 'final-curves'],

  // cones
  ['Cone N-vectors', 'Cone arcs'],
  ['Cone arcs', 'Year cones'],
  ['Year cones', 'tCones Output'],
  ['tCones Output', 'final-countries'],
];

function dotFor(family, title) {
  const nodes = Object.entries(ALL).filter(([_, v]) =>
    family === 'global' || v.fam === family
  );
  const ids = new Set(nodes.map(([k]) => k));
  const edges = EDGES.filter(([a, b]) => ids.has(a) && ids.has(b));

  const cluster = family === 'global' ? '' : `
  subgraph cluster_fam {
    style=filled;
    color="#f8fafc";
    label="${title}";
    fontname="Inter,Helvetica";
    fontsize=12;
    labelloc=t;
  `;
  const clusterClose = family === 'global' ? '' : '  }';

  let body = cluster;
  for (const [name, info] of nodes) {
    const c = COLORS[info.kind] || '#ffffff';
    const safe = name.replace(/[^a-zA-Z0-9_]/g, '_');
    body += `    "${safe}" [label="${name}", style="filled,rounded", fillcolor="${c}", fontname="Inter,Helvetica", fontsize=10, shape=box];\n`;
  }
  body += clusterClose + '\n';

  for (const [a, b] of edges) {
    body += `    "${a.replace(/[^a-zA-Z0-9_]/g, '_')}" -> "${b.replace(/[^a-zA-Z0-9_]/g, '_')}";\n`;
  }

  return `digraph data_dict_${family} {
  rankdir=LR;
  splines=true;
  overlap=false;
  nodesep=0.4;
  ranksep=0.8;
  fontname="Inter,Helvetica";
  fontsize=14;
  label="${title}";
  labelloc=t;
  bgcolor="white";
  edge [color="#64748b", arrowsize=0.7, penwidth=1.2];
${body}
}`;
}

function render(family, outFile) {
  const title = {
    global: 'Data Dictionary — All Buffers & Kernels',
    cones: 'Family: Cones (tCones, final-countries)',
    courbes: 'Family: Courbes (CURVE_CONTROL_POINTS, CURVE_HEIGHT_KERNEL, final-curves)',
    pays: 'Family: Pays (country-ray-cast, final-countries)',
  }[family];

  const dot = dotFor(family, title);
  const dotFile = outFile.replace(/\.png$/, '.dot');
  writeFileSync(dotFile, dot);

  const out = join(outDir, outFile);
  execSync(`dot -Tpng "${dotFile}" -o "${out}" -Gdpi=150`, { stdio: 'inherit' });
  const sz = statSync(out).size;
  console.log(`  ${outFile}: ${(sz / 1024).toFixed(1)} KB`);
}

console.log('Generating PNGs with Graphviz...');
render('global', 'data-dictionary-flow.png');
render('cones',  'flow-cones.png');
render('courbes','flow-courbes.png');
render('pays',   'flow-pays.png');
console.log('\n✅ All diagrams generated.');
