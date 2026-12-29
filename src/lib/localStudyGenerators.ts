import { normalizeMindMapData, type MindMapData } from './mindMap';
import { splitSentences, tokenize } from './rag';
import type { EnhanceMode, MindMapStyle } from './serverUtils';

function titleCase(str: string): string {
  return str
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/**
 * Generates a free, deterministic concept mind map directly in the browser
 * with zero server requests or API token costs.
 */
export function buildLocalMindMap(
  title: string,
  content: string,
  style: MindMapStyle = 'overview',
): MindMapData {
  const cleanTitle = (title || 'Study Notes').trim().slice(0, 60);
  const sentences = splitSentences(content.replace(/#+/g, ' ').replace(/\s+/g, ' ').trim());
  const coreThesis =
    sentences.slice(0, 2).join(' ').slice(0, 260) ||
    `Key ideas extracted locally from ${cleanTitle}.`;

  // Collect frequent meaningful terms as branch anchors
  const freq = new Map<string, number>();
  for (const token of tokenize(content)) {
    if (token.length < 4) continue;
    freq.set(token, (freq.get(token) ?? 0) + 1);
  }
  const topTerms = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([term]) => term);

  const branches = topTerms.map((term, idx) => {
    const matching = sentences
      .filter((s) => s.toLowerCase().includes(term.toLowerCase()))
      .slice(0, 3);
    const labelPrefix =
      style === 'exam-prep' ? 'Key Term: ' : style === 'process' ? `Step ${idx + 1}: ` : '';
    const children = matching.map((sentence, cIdx) => {
      const words = sentence.split(/\s+/).slice(0, 4).join(' ').replace(/[.,;:!?]+$/, '');
      return {
        label: words || `Detail ${cIdx + 1}`,
        detail: sentence.slice(0, 200),
      };
    });
    if (children.length === 0) {
      children.push({
        label: 'Study note',
        detail: `Review passages mentioning ${term} in ${cleanTitle}.`,
      });
    }
    return {
      label: `${labelPrefix}${titleCase(term)}`.slice(0, 36),
      summary: (matching[0] ?? `Core concept related to ${term}.`).slice(0, 220),
      children,
    };
  });

  if (branches.length < 2) {
    const fallbackChunks = sentences.slice(0, 4);
    for (let i = 0; i < Math.max(2, fallbackChunks.length); i++) {
      const s = fallbackChunks[i] ?? coreThesis;
      branches.push({
        label: `Section ${i + 1}`,
        summary: s.slice(0, 180),
        children: [{ label: 'Key takeaway', detail: s.slice(0, 220) }],
      });
    }
  }

  return normalizeMindMapData(
    {
      rootTitle: cleanTitle,
      coreThesis,
      branches: branches.slice(0, 6),
    },
    cleanTitle,
  );
}

/**
 * Cleans and reorganizes notes directly in the browser with zero API calls.
 */
export function buildLocalEnhancedNotes(
  title: string,
  content: string,
  mode: EnhanceMode,
): { enhancedTitle: string; summary: string; editedText: string } {
  const cleanTitle = (title || 'Study Notes').trim();
  const paragraphs = content
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p.length > 0);
  const sentences = splitSentences(paragraphs.join(' '));

  const freq = new Map<string, number>();
  for (const token of tokenize(content)) {
    if (token.length < 4) continue;
    freq.set(token, (freq.get(token) ?? 0) + 1);
  }
  const keyTerms = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([t]) => titleCase(t));

  const lines: string[] = [`# ${cleanTitle}`, ''];

  if (mode === 'exam-notes') {
    lines.push('## High-Yield Key Terms');
    for (const term of keyTerms) {
      lines.push(`- **${term}**`);
    }
    lines.push('', '## Core Takeaways');
    for (const s of sentences.slice(0, 14)) {
      lines.push(`- ${s}`);
    }
  } else if (mode === 'simplify') {
    lines.push('## Plain-Language Overview');
    lines.push(sentences.slice(0, 2).join(' '), '');
    lines.push('## Quick Study Points');
    for (const s of sentences.slice(2, 16)) {
      lines.push(`- ${s}`);
    }
  } else {
    lines.push('## Structured Notes');
    paragraphs.slice(0, 24).forEach((para, idx) => {
      if (para.startsWith('#') || para.startsWith('- ')) {
        lines.push(para, '');
      } else {
        if (paragraphs.length > 2 && idx % 3 === 0) {
          lines.push(`### Section ${Math.floor(idx / 3) + 1}`);
        }
        lines.push(para, '');
      }
    });
  }

  return {
    enhancedTitle: cleanTitle,
    summary: `Formatted locally in your browser (${keyTerms.length} key terms highlighted, ${sentences.length} sentences organized) with zero cloud API usage.`,
    editedText: lines.join('\n').trim(),
  };
}
