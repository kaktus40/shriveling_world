#!/usr/bin/env node
/**
 * Generate PDF from data-dictionary.md using weasyprint
 * Produces a clean, airy PDF with compact typography
 */

import { execSync } from 'child_process';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join, basename } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const rootDir = join(__dirname, '..');
const mdPath = join(rootDir, 'docs', 'data-dictionary', 'data-dictionary.md');
const htmlPath = join(rootDir, 'docs', 'data-dictionary', 'data-dictionary-pdf.html');
const pdfPath = join(rootDir, 'docs', 'data-dictionary', 'data-dictionary.pdf');
const cssPath = join(rootDir, 'docs', 'data-dictionary', 'pdf-style.css');

const css = `
@import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500&family=Inter:wght@300;400;500;600&display=swap');

@page {
  size: A4;
  margin: 1.5cm 2cm;
  @bottom-center {
    content: counter(page);
    font-size: 8pt;
    color: #888;
  }
}

body {
  font-family: 'Inter', 'DejaVu Sans', sans-serif;
  font-size: 9pt;
  line-height: 1.5;
  color: #2c2c2c;
  margin: 0;
  padding: 0;
}

h1 {
  font-size: 18pt;
  font-weight: 600;
  color: #1a1a1a;
  border-bottom: 2px solid #2563eb;
  padding-bottom: 8px;
  margin: 0 0 20px 0;
  page-break-after: avoid;
}

h2 {
  font-size: 13pt;
  font-weight: 600;
  color: #1e40af;
  margin: 24px 0 8px 0;
  page-break-after: avoid;
}

h3 {
  font-size: 10.5pt;
  font-weight: 500;
  color: #374151;
  margin: 16px 0 6px 0;
  page-break-after: avoid;
}

h4 {
  font-size: 9.5pt;
  font-weight: 500;
  color: #4b5563;
  margin: 12px 0 4px 0;
  page-break-after: avoid;
}

p {
  margin: 0 0 8px 0;
  orphans: 3;
  widows: 3;
}

ul, ol {
  margin: 6px 0 10px 0;
  padding-left: 20px;
}

li {
  margin-bottom: 3px;
  line-height: 1.4;
}

table {
  width: 100%;
  border-collapse: collapse;
  margin: 12px 0;
  font-size: 8.5pt;
  page-break-inside: avoid;
}

th {
  background: #f1f5f9;
  font-weight: 600;
  text-align: left;
  padding: 5px 8px;
  border: 1px solid #cbd5e1;
  font-size: 8pt;
}

td {
  padding: 4px 8px;
  border: 1px solid #e2e8f0;
  vertical-align: top;
}

tr:nth-child(even) {
  background: #fafafa;
}

code {
  font-family: 'JetBrains Mono', 'DejaVu Sans Mono', monospace;
  font-size: 8pt;
  background: #f1f5f9;
  padding: 1px 4px;
  border-radius: 3px;
  color: #475569;
}

pre {
  font-family: 'JetBrains Mono', 'DejaVu Sans Mono', monospace;
  font-size: 7.5pt;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 4px;
  padding: 10px;
  overflow-x: auto;
  margin: 10px 0;
  line-height: 1.4;
}

pre code {
  background: none;
  padding: 0;
  font-size: inherit;
}

blockquote {
  border-left: 3px solid #93c5fd;
  margin: 10px 0;
  padding: 6px 12px;
  background: #f0f9ff;
  font-style: italic;
}

hr {
  border: none;
  border-top: 1px solid #e2e8f0;
  margin: 16px 0;
}

strong {
  font-weight: 600;
  color: #1f2937;
}

em {
  font-style: italic;
}

/* TOC styling */
.toc {
  background: #fafafa;
  border: 1px solid #e2e8f0;
  border-radius: 4px;
  padding: 12px 16px;
  margin: 16px 0;
  page-break-after: always;
}

.toc h2 {
  margin: 0 0 10px 0;
  font-size: 11pt;
}

.toc ul {
  margin: 0;
  padding-left: 16px;
}

.toc li {
  margin-bottom: 4px;
}

.toc a {
  color: #2563eb;
  text-decoration: none;
}

/* Section headers with icons */
h2::before {
  content: '';
  display: inline-block;
  width: 4px;
  height: 14px;
  background: #2563eb;
  margin-right: 8px;
  border-radius: 2px;
  vertical-align: middle;
}

/* Code blocks in tables */
td code {
  font-size: 7.5pt;
}

/* Links */
a {
  color: #2563eb;
  text-decoration: none;
}

/* Page breaks */
.page-break {
  page-break-before: always;
}

/* Lists in tables */
td ul, td ol {
  margin: 2px 0;
  padding-left: 14px;
}

td li {
  margin-bottom: 1px;
}
`;

async function generatePdf() {
  console.log('Generating PDF with weasyprint (airy style)...');

  // Generate HTML from markdown using pandoc
  console.log('Step 1: Convert MD → HTML...');
  const htmlCmd = `pandoc "${mdPath}" -o "${htmlPath}" --standalone --toc --toc-depth=3 -V geometry:margin=1.5cm -V fontsize=9pt --metadata=date:"2026-09-01"`;
  execSync(htmlCmd, { stdio: 'pipe', cwd: rootDir });

  // Read the generated HTML and inject our CSS
  let html = readFileSync(htmlPath, 'utf-8');

  // Inject CSS before </head>
  html = html.replace('</head>', `<style>${css}</style></head>`);

  // Remove inline styles that might conflict
  html = html.replace(/style="[^"]*"/g, '');

  // Improve table structure
  html = html.replace(/<table>/g, '<table class="pdf-table">');
  html = html.replace(/<blockquote>/g, '<blockquote class="pdf-blockquote">');

  writeFileSync(htmlPath, html);
  console.log(`  HTML: ${(readFileSync(htmlPath).length / 1024).toFixed(1)} KB`);

  // Generate PDF with weasyprint (Python CLI — the npm 'weasyprint' package does not exist)
  console.log('Step 2: Convert HTML → PDF (python3 -m weasyprint)...');
  execSync(`python3 -m weasyprint "${htmlPath}" "${pdfPath}"`, { stdio: 'pipe', cwd: rootDir });

  const stats = statSync(pdfPath);
  console.log(`\n✅ PDF generated: ${(stats.size / 1024).toFixed(1)} KB`);
  console.log(`Output: ${pdfPath}`);
}

generatePdf().catch(err => {
  console.error('\n❌ Error:', err.message);
  process.exit(1);
});
