import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import MarkdownIt from 'markdown-it';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const mdFile = path.join(root, 'docs/data-dictionary/data-dictionary.md');
const htmlFile = path.join(root, 'docs/data-dictionary/data-dictionary.html');
const pdfFile = path.join(root, 'docs/data-dictionary/data-dictionary.pdf');

const md = fs.readFileSync(mdFile, 'utf-8');
const mdIt = new MarkdownIt({ html: true, linkify: true, typographer: true });
const bodyHtml = mdIt.render(md);

const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<title>Data Dictionary — Shriveling World Fluidity Rebuild</title>
<style>
  @page {
    size: A4;
    margin: 2cm;
    @bottom-center {
      content: counter(page);
      font-family: Arial, sans-serif;
      font-size: 10pt;
      color: #333;
    }
  }
  body {
    font-family: Arial, sans-serif;
    font-size: 11pt;
    line-height: 1.5;
    color: #222;
  }
  h1 {
    font-size: 20pt;
    margin-bottom: 0.5em;
    border-bottom: 2px solid #333;
    padding-bottom: 0.2em;
    page-break-after: avoid;
  }
  h2 {
    font-size: 16pt;
    margin-top: 1.2em;
    margin-bottom: 0.5em;
    border-bottom: 1px solid #ccc;
    padding-bottom: 0.2em;
    page-break-after: avoid;
  }
  h3 {
    font-size: 13pt;
    margin-top: 1em;
    margin-bottom: 0.4em;
    page-break-after: avoid;
  }
  h4 {
    font-size: 12pt;
    margin-top: 0.8em;
    margin-bottom: 0.3em;
    page-break-after: avoid;
  }
  ul, ol {
    margin-top: 0.3em;
    margin-bottom: 0.8em;
    padding-left: 1.5em;
  }
  li {
    margin-bottom: 0.2em;
  }
  code {
    font-family: Consolas, Monaco, monospace;
    font-size: 10pt;
    background: #f4f4f4;
    padding: 0.1em 0.3em;
    border-radius: 3px;
  }
  pre {
    background: #f4f4f4;
    padding: 0.8em;
    border-radius: 4px;
    overflow-x: auto;
    font-size: 10pt;
    line-height: 1.4;
  }
  blockquote {
    margin: 1em 0;
    padding: 0.5em 1em;
    border-left: 4px solid #ddd;
    background: #fafafa;
    page-break-inside: avoid;
  }
  table {
    border-collapse: collapse;
    width: 100%;
    margin: 1em 0;
    font-size: 10pt;
    page-break-inside: avoid;
  }
  th, td {
    border: 1px solid #ccc;
    padding: 0.4em 0.6em;
    text-align: left;
    vertical-align: top;
  }
  th {
    background: #f0f0f0;
    font-weight: bold;
  }
  img {
    max-width: 100%;
    height: auto;
    display: block;
    margin: 1em auto;
    page-break-inside: avoid;
  }
  a {
    color: #333;
    text-decoration: none;
  }
  hr {
    border: none;
    border-top: 1px solid #ccc;
    margin: 2em 0;
    page-break-after: avoid;
  }
  .page-break {
    page-break-before: always;
  }
</style>
</head>
<body>
${bodyHtml}
</body>
</html>`;

fs.writeFileSync(htmlFile, html, 'utf-8');
console.log(`HTML written to ${htmlFile}`);

// Generate PDF using Chromium headless
const chromiumPath = '/usr/bin/chromium';
const cmd = `"${chromiumPath}" --headless --disable-gpu --print-to-pdf="${pdfFile}" --print-to-pdf-no-header "file://${htmlFile}"`;

import { execSync } from 'child_process';
execSync(cmd, { stdio: 'inherit' });
console.log(`PDF written to ${pdfFile}`);
