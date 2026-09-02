#!/usr/bin/env node
/**
 * Generate PDF from data-dictionary.md using weasyprint (no pandoc).
 * Pipeline:
 *   1. markdown-it : MD  → HTML body (with TOC generation)
 *   2. inline CSS  : style for an airy, compact A4 PDF
 *   3. weasyprint  : HTML → PDF (python3 CLI; the npm 'weasyprint' doesn't exist)
 *
 * Requirements: python3 with weasyprint installed (pip install weasyprint).
 */

import { execSync } from 'child_process';
import { readFileSync, writeFileSync, statSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import MarkdownIt from 'markdown-it';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const rootDir = join(__dirname, '..');
const mdPath = join(rootDir, 'docs', 'data-dictionary', 'data-dictionary.md');
const htmlPath = join(rootDir, 'docs', 'data-dictionary', 'data-dictionary-pdf.html');
const pdfPath = join(rootDir, 'docs', 'data-dictionary', 'data-dictionary.pdf');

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
  page-break-inside: avoid;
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

a {
  color: #2563eb;
  text-decoration: none;
}
`;

/**
 * Convert markdown to standalone HTML with a TOC.
 * Returns the full HTML document ready for weasyprint.
 */
function markdownToHtml(source, title) {
  const md = new MarkdownIt({ html: true, linkify: true, typographer: false });

  const tokens = md.parse(source, {});
  const toc = [];
  const counters = { 1: 0, 2: 0, 3: 0 };

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === 'heading_open' && ['h1', 'h2', 'h3'].includes(token.tag)) {
      counters[token.tag[1]] += 1;
      for (const level of [1, 2, 3]) {
        if (level > Number(token.tag[1])) counters[level] = 0;
      }
      const id = Object.entries(counters)
        .filter(([level]) => level <= token.tag[1])
        .map(([, count]) => count)
        .join('-');
      token.attrSet('id', `sec-${id}`);
      const inline = tokens[i + 1];
      const text = inline && inline.type === 'inline' ? inline.content : '';
      toc.push({ level: Number(token.tag[1]), id, text });
    }
  }

  const body = md.renderer.render(tokens, md.options, {});
  const tocHtml = `
  <div class="toc">
    <h2>Table des matières</h2>
    <ul>
      ${toc.map(({ level, id, text }) => `<li style="padding-left:${(level - 1) * 12}px"><a href="#${id}">${text}</a></li>`).join('\n      ')}
    </ul>
  </div>`;

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=yes" />
  <title>${title}</title>
  <style>${css}</style>
</head>
<body>
  ${tocHtml}
  ${body}
</body>
</html>
`;
}

function generatePdf() {
  console.log('Generating PDF with weasyprint (no pandoc)...');

  console.log('Step 1: Convert MD → HTML (markdown-it)...');
  const source = readFileSync(mdPath, 'utf-8');
  const title = source.split('\n').find((line) => line.startsWith('# '))?.slice(2).trim() ?? 'data-dictionary';
  const html = markdownToHtml(source, title);
  writeFileSync(htmlPath, html);
  console.log(`  HTML: ${(readFileSync(htmlPath).length / 1024).toFixed(1)} KB`);

  console.log('Step 2: Convert HTML → PDF (python3 -m weasyprint)...');
  execSync(`python3 -m weasyprint "${htmlPath}" "${pdfPath}"`, { stdio: 'pipe', cwd: rootDir });

  const stats = statSync(pdfPath);
  console.log(`\n✅ PDF generated: ${(stats.size / 1024).toFixed(1)} KB`);
  console.log(`Output: ${pdfPath}`);
}

generatePdf();