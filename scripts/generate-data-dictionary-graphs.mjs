#!/usr/bin/env node
/**
 * Generate flow diagrams for the data-dictionary using Graphviz.
 *
 * Colors by lifetime scope:
 *   source    (#e5e7eb) : external datasets
 *   dataset   (#93c5fd) : dataset-scoped (never changes)
 *   topology  (#86efac) : topology-scoped
 *   per-year  (#fdba74) : per-year
 *   dispatch  (#fde68a) : per-dispatch
 *   ondemand  (#f9a8d4) : on-demand
 */

import { execSync } from 'child_process';
import { readFileSync, writeFileSync, statSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const rootDir = join(__dirname, '..');
const mdPath = join(rootDir, 'docs', 'data-dictionary', 'data-dictionary.md');
const outDir = join(rootDir, 'docs', 'data-dictionary');

// ─── Palette ────────────────────────────────────────────────────────────────
const C = {
  source:   '#f3f4f6',
  dataset:  '#dbeafe',
  topology: '#dcfce7',
  'per-year': '#ffedd5',
  dispatch: '#fef9c3',
  ondemand: '#fce7f3',
  kernel:   '#f1f5f9',
};
const FONT = '"Inter,Helvetica,Arial,sans-serif"';

// ─── Catalog ────────────────────────────────────────────────────────────────
//  [label,                   kind,        family]
const NODES = [
  // ── Sources ──
  ['World Cities',              'source',    'all'],
  ['World Edges',              'source',    'all'],
  ['Geo Countries',             'source',    'all'],
  ['Cone N-vectors',           'source',    'all'],
  ['Transport Network',         'source',    'all'],
  ['Timeline',                  'source',    'all'],
  ['Transport Modes',           'source',    'all'],

  // ── Dataset-scoped ──
  ['cityNed2EcefMatrices',     'dataset',   'all'],
  ['pairwiseTable',            'dataset',   'all'],
  ['overlapCandidates',        'dataset',   'all'],
  ['City Matrices',            'dataset',   'all'],
  ['Curve Control Points\n(kernels)',    'kernel',    'all'],
  ['curveControlPointsEcef',   'dataset',   'all'],
  ['curveInvariantAtlas',      'dataset',   'all'],

  // ── Topology-scoped ──
  ['EdgeAlphaAtlas',           'topology',  'all'],
  ['ModeAlphaTable',           'topology',  'all'],
  ['EdgeAlphaPhaseOutput',     'topology',  'all'],
  ['tPays',                    'topology',  'all'],
  ['Country Contour\nPrecompute', 'topology', 'all'],
  ['Tpays City Data',          'topology',  'pays'],
  ['Tpays Contour Meta',       'topology',  'pays'],
  ['Tpays Contour\nNVectors',  'topology',  'pays'],

  // ── Per-year ──
  ['AnnualConeSamples',         'per-year',  'all'],
  ['ConeLinks',                'per-year',  'all'],
  ['FilterOutputBuffers',      'per-year',  'all'],
  ['Vmax (year)',              'per-year',  'courbes'],
  ['Vmode (year)',             'per-year',  'courbes'],
  ['yearlyEdgeSamples',        'per-year',  'courbes'],
  ['AnnualCurveCacheEntry',    'per-year',  'courbes'],
  ['AnnualCurveSamples',       'per-year',  'courbes'],
  ['Year Cones',               'per-year',  'cones'],
  ['curveControls',            'per-year',  'courbes'],
  ['vmodeBuffer',              'per-year',  'courbes'],
  ['hBuffer',                  'per-year',  'courbes'],
  ['speedRatio',               'per-year',  'courbes'],

  // ── Per-dispatch ──
  ['Raw Cones Uniforms',       'dispatch',  'all'],
  ['Raw Rim ECEF',             'dispatch',  'all'],
  ['Filter Uniforms',          'dispatch',  'all'],
  ['Cone Intersection\nUniforms', 'dispatch', 'all'],
  ['Fused Cones Output',       'dispatch',  'all'],
  ['Combined Raw+Final\nUniforms', 'dispatch', 'all'],
  ['CurveUniforms',            'dispatch',  'courbes'],
  ['Tpays Uniforms',           'dispatch',  'pays'],

  // ── On-demand ──
  ['Country Ray Cast',         'ondemand',  'pays'],
  ['Tpays Output',             'ondemand',  'all'],
  ['CURVE_HEIGHT_KERNEL',      'ondemand',  'all'],
  ['CURVE_CONTROL_POINTS',     'ondemand',  'all'],
  ['Final Cone Geometry',       'ondemand',  'all'],
  ['Final Cone UVs',           'ondemand',  'all'],
  ['final-countries',          'ondemand',  'all'],
  ['final-curves',             'ondemand',  'all'],
  ['Babylon Mesh\n(rendering)', 'ondemand', 'all'],
];

// ─── Edges ─────────────────────────────────────────────────────────────────
//  [from, to, label?]
const EDGES = [
  // ── Sources → dataset ──
  ['World Cities',            'cityNed2EcefMatrices',    'lon/lat → NED→ECEF'],
  ['World Cities',            'Cone N-vectors',          'positions ECEF'],
  ['World Cities',            'Tpays City Data',          'lon/lat'],
  ['Geo Countries',           'Country Contour\nPrecompute', 'country shapes'],
  ['Country Contour\nPrecompute', 'Tpays Contour Meta',  ''],
  ['Country Contour\nPrecompute', 'Tpays Contour\nNVectors', ''],
  ['World Edges',             'pairwiseTable',            'cross/dot ECEF'],
  ['World Edges',             'curveInvariantAtlas',      'edges (curve)'],
  ['Transport Network',       'curveInvariantAtlas',      'edges (curve)'],
  ['Transport Network',       'EdgeAlphaAtlas',            'edges (alpha)'],
  ['Timeline',                'ModeAlphaTable',            'alpha per year'],
  ['Timeline',                'EdgeAlphaPhaseOutput',      'alpha per year'],
  ['Transport Modes',         'ModeAlphaTable',            'mode → denseIndex'],
  ['Transport Modes',         'EdgeAlphaAtlas',            'mode codes'],

  // ── Dataset → topology ──
  ['cityNed2EcefMatrices',    'pairwiseTable',            'azimuth/dist'],
  ['cityNed2EcefMatrices',    'curveInvariantAtlas',      'A/B ECEF'],
  ['cityNed2EcefMatrices',    'City Matrices',            'readback'],
  ['pairwiseTable',           'EdgeAlphaAtlas',            'azimuthBits'],
  ['pairwiseTable',           'curveInvariantAtlas',      'distance'],

  // ── Kernels (dataset/topology) ──
  ['cityNed2EcefMatrices',    'Curve Control Points\n(kernels)', 'A/B ECEF'],
  ['Curve Control Points\n(kernels)', 'curveControlPointsEcef', 'A,P,Q,B'],
  ['curveControlPointsEcef',  'curveInvariantAtlas',      'readback'],

  // ── Topology → per-year ──
  ['EdgeAlphaAtlas',          'EdgeAlphaPhaseOutput',     'alpha atlas'],
  ['ModeAlphaTable',          'EdgeAlphaPhaseOutput',     'alpha table'],
  ['EdgeAlphaPhaseOutput',    'AnnualConeSamples',        'per year'],
  ['AnnualConeSamples',       'ConeLinks',                'links (az/α)'],
  ['EdgeAlphaPhaseOutput',    'FilterOutputBuffers',      'GPU filter'],
  ['AnnualConeSamples',       'AnnualCurveSamples',        'curve samples'],
  ['cityNed2EcefMatrices',    'Tpays City Data',          'city data'],
  ['Tpays City Data',         'Country Ray Cast',          ''],
  ['Tpays Contour Meta',      'Country Ray Cast',          ''],
  ['Tpays Contour\nNVectors', 'Country Ray Cast',          ''],
  ['Tpays Uniforms',           'Country Ray Cast',          ''],

  // ── Per-year → per-dispatch ──
  ['ConeLinks',               'Raw Rim ECEF',             'raw cones'],
  ['FilterOutputBuffers',     'Raw Rim ECEF',             'GPU filter'],
  ['Filter Uniforms',         'FilterOutputBuffers',       'GPU filter'],
  ['Raw Rim ECEF',            'Fused Cones Output',       'intersection'],
  ['cityNed2EcefMatrices',    'Fused Cones Output',       'sommet ECEF'],
  ['Cone Intersection\nUniforms', 'Fused Cones Output',   ''],

  // ── Per-year courbes ──
  ['curveInvariantAtlas',     'yearlyEdgeSamples',         'curve data'],
  ['curveInvariantAtlas',     'curveControls',             'A,P,Q,B'],
  ['cityNed2EcefMatrices',    'yearlyEdgeSamples',         'city positions'],
  ['pairwiseTable',           'AnnualCurveCacheEntry',    'distance θ'],
  ['Timeline',                'AnnualCurveCacheEntry',    'modelledSpeed'],
  ['AnnualCurveCacheEntry',   'curveControls',            'per year'],
  ['AnnualCurveCacheEntry',   'speedRatio',               'per year'],
  ['yearlyEdgeSamples',       'AnnualCurveSamples',        'per year'],
  ['AnnualCurveSamples',      'curveControls',            'per year'],
  ['Vmax (year)',             'CURVE_HEIGHT_KERNEL',       'Vmax'],
  ['Vmode (year)',            'vmodeBuffer',              'Vmode'],
  ['vmodeBuffer',            'CURVE_HEIGHT_KERNEL',       'Vmode per edge'],
  ['curveControls',           'CURVE_HEIGHT_KERNEL',       'A,P₀,Q₀,B'],
  ['CURVE_HEIGHT_KERNEL',     'hBuffer',                  'A,P,Q,B (elevated)'],
  ['hBuffer',                 'final-curves',              'elevated P,Q'],
  ['curveControls',           'CURVE_CONTROL_POINTS',     'A,P,Q,B'],
  ['CURVE_CONTROL_POINTS',    'final-curves',              'curve geometry'],
  ['speedRatio',              'final-curves',              'speedRatio'],
  ['CurveUniforms',           'final-curves',              'projection params'],

  // ── Per-year cones ──
  ['Cone N-vectors',          'Year Cones',               'cone arcs'],
  ['Year Cones',              'tPays',                    ''],

  // ── Dispatch → on-demand ──
  ['Fused Cones Output',      'Final Cone Geometry',       'final-cones'],
  ['Fused Cones Output',      'Final Cone UVs',           'UV coords'],
  ['Fused Cones Output',      'Tpays Output',            'rim ECEF'],
  ['tPays',                   'Final Cone Geometry',       'restriction mode 2/3'],
  ['cityNed2EcefMatrices',    'Final Cone Geometry',       'sommet ECEF'],
  ['Combined Raw+Final\nUniforms', 'Final Cone Geometry',  'projection'],
  ['Tpays Output',            'final-countries',           ''],
  ['Country Ray Cast',        'final-countries',           'country clip'],
  ['curveControls',           'final-curves',              'curveControls'],
  ['speedRatio',              'final-curves',              'speedRatio'],

  // ── Final pipelines → mesh ──
  ['Final Cone Geometry',     'Babylon Mesh\n(rendering)', 'cone mesh'],
  ['Final Cone UVs',          'Babylon Mesh\n(rendering)', 'UVs'],
  ['final-curves',            'Babylon Mesh\n(rendering)', 'curve mesh'],
  ['final-countries',         'Babylon Mesh\n(rendering)', 'country mesh'],
];

// ─── Helpers ────────────────────────────────────────────────────────────────
function nodeId(name) {
  return name.replace(/[^a-zA-Z0-9]/g, '_').replace(/\n/g, '_');
}

function nodeLabel(name) {
  return name.replace(/\n/g, '\\n');
}

function nodeStyle(name, kind) {
  const fillcolor = C[kind] || '#ffffff';
  const isKernel = kind === 'kernel';
  const shape = isKernel ? 'box3d' : 'box';
  const pen = isKernel ? '2' : '1';
  const extra = isKernel ? ',style=filled' : '';
  return `fillcolor="${fillcolor}" shape=${shape} style="filled,rounded" penwidth="${pen}"${extra}`;
}

// ─── DOT generator ─────────────────────────────────────────────────────────
function generateDot(family, title) {
  const nodes = NODES.filter(([, , fam]) => fam === 'all' || fam === family);
  const nodeSet = new Set(nodes.map(([n]) => n));
  const edges = EDGES.filter(([a, b]) => nodeSet.has(a) && nodeSet.has(b));

  let body = `  // ── Title ──\n  labelloc=t;\n  fontsize=16;\n  fontname=${FONT};\n  label="${title.replace(/"/g, '\\"')}";\n\n  // ── Nodes ──\n`;
  for (const [name, kind] of nodes) {
    const id = nodeId(name);
    const style = nodeStyle(name, kind);
    body += `  "${id}" [label="${nodeLabel(name)}" fontname=${FONT} fontsize=9 ${style} fontcolor="#374151"];\n`;
  }

  body += '\n  // ── Edges ──\n';
  for (const [from, to, label] of edges) {
    const fid = nodeId(from);
    const tid = nodeId(to);
    const labelAttr = label ? `xlabel="${label}" labelfontname=${FONT} labelfontsize=7` : '';
    body += `  "${fid}" -> "${tid}" [color="#64748b" arrowsize=0.65 penwidth=1.2 ${labelAttr}];\n`;
  }

  return `digraph G {
  rankdir=LR;
  splines=polyline;
  overlap=false;
  nodesep=0.35;
  ranksep=0.65;
  bgcolor="white";
  fontname=${FONT};
  node [margin="0.15,0.1"];
  edge [color="#64748b"];
${body}
}`;
}

// ─── Render ─────────────────────────────────────────────────────────────────
const DIAGRAMS = [
  { family: 'all',     title: 'Data Dictionary — Complete Data Flow',              file: 'data-dictionary-flow.png' },
  { family: 'cones',   title: 'Family: Cones — raw → fused → final',              file: 'flow-cones.png'          },
  { family: 'courbes', title: 'Family: Courbes — edge-alpha → curves → final',    file: 'flow-courbes.png'        },
  { family: 'pays',    title: 'Family: Pays — country-ray-cast → final-countries', file: 'flow-pays.png'           },
];

console.log('Generating flow diagrams with Graphviz...\n');
for (const { family, title, file } of DIAGRAMS) {
  const dot = generateDot(family, title);
  const dotFile = join(outDir, file.replace(/\.png$/, '.dot'));
  const outFile = join(outDir, file);
  writeFileSync(dotFile, dot);
  execSync(`dot -Tpng "${dotFile}" -o "${outFile}" -Gdpi=150`, { stdio: 'inherit' });
  const sz = statSync(outFile).size;
  const count = NODES.filter(([, , f]) => f === 'all' || f === family).length;
  console.log(`  ${file.padEnd(30)} ${(sz / 1024).toFixed(1).padStart(6)} KB  (${count} nodes)`);
}

console.log('\n✅ All diagrams generated in docs/data-dictionary/');
