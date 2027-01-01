/**
 * @module src/ui/generator-docs
 * Pure Markdown + inline SVG parser for generator scientific documentation
 * provided by `DagSnapshotNode.documentationContent`.
 */

export interface GeneratorDocEntry {
  readonly id: string;
  readonly summary: string;
  readonly html: string;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function formatInline(text: string): string {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\$([^$]+)\$/g, '<span class="sw-doc-math">$1</span>');
}

function extractSummary(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const picked: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("<svg")) continue;
    picked.push(line);
    if (picked.length >= 2) break;
  }
  return picked.join(" ");
}

function markdownToHtml(markdown: string): string {
  const svgBlocks: string[] = [];
  const withPlaceholders = markdown.replace(/<svg[\s\S]*?<\/svg>/g, (match) => {
    const idx = svgBlocks.length;
    svgBlocks.push(match);
    return `\n@@SVG_${idx}@@\n`;
  });

  const out: string[] = [];
  for (const rawLine of withPlaceholders.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const svgMatch = /^@@SVG_(\d+)@@$/.exec(line);
    if (svgMatch) {
      out.push(
        `<div class="sw-doc-svg">${svgBlocks[Number(svgMatch[1])]}</div>`,
      );
      continue;
    }
    if (line.startsWith("## ")) {
      out.push(`<h4>${formatInline(line.slice(3))}</h4>`);
    } else if (line.startsWith("# ")) {
      out.push(`<h3>${formatInline(line.slice(2))}</h3>`);
    } else if (line.startsWith("- ")) {
      out.push(`<p class="sw-doc-li">• ${formatInline(line.slice(2))}</p>`);
    } else {
      out.push(`<p>${formatInline(line)}</p>`);
    }
  }
  return out.join("\n");
}

/** Parses Markdown + inline SVG documentation for a generator node. */
export function parseGeneratorDoc(
  id: string,
  markdown?: string,
): GeneratorDocEntry | null {
  if (!markdown) return null;
  return {
    id,
    summary: extractSummary(markdown),
    html: markdownToHtml(markdown),
  };
}
