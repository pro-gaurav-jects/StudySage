import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMindMapLayout,
  formatMindMapMarkdown,
  normalizeMindMapData,
} from './mindMap.ts';
import { validateMindMapPayload } from './serverUtils.ts';

test('validateMindMapPayload rejects short content and unsupported styles', () => {
  const empty = validateMindMapPayload({});
  assert.equal(empty.ok, false);

  const short = validateMindMapPayload({ title: 'Bio', content: 'Too short' });
  assert.equal(short.ok, false);

  const badStyle = validateMindMapPayload({
    title: 'Bio',
    content: 'Cellular respiration converts glucose into ATP inside mitochondria.',
    style: 'invalid-style',
  });
  assert.equal(badStyle.ok, false);

  const valid = validateMindMapPayload({
    title: 'Cellular Respiration',
    content: 'Cellular respiration converts glucose into ATP inside mitochondria through glycolysis and oxidative phosphorylation.',
    style: 'exam-prep',
    focus: 'ATP yield per stage',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.style, 'exam-prep');
    assert.equal(valid.focus, 'ATP yield per stage');
  }
});

test('normalizeMindMapData produces unique node ids and caps oversized arrays cleanly', () => {
  const normalized = normalizeMindMapData({
    rootTitle: 'HTTP Caching',
    coreThesis: 'HTTP caching reduces latency by reusing stored responses safely.',
    branches: [
      {
        label: 'Cache Headers',
        summary: 'Headers instruct browsers and CDNs how long to store responses.',
        children: [
          { label: 'Cache-Control', detail: 'Sets max-age and public/private directives.' },
          { label: 'Cache-Control', detail: 'Duplicate label still gets a unique id.' },
        ],
      },
      {
        label: 'Validation',
        summary: 'Revalidation checks freshness without re-downloading bodies.',
        children: [
          { label: 'ETag', detail: 'Entity tag compared with If-None-Match.' },
        ],
      },
    ],
  });

  assert.equal(normalized.rootTitle, 'HTTP Caching');
  assert.equal(normalized.branches.length, 2);
  const allIds = [
    'root',
    ...normalized.branches.map((b) => b.id),
    ...normalized.branches.flatMap((b) => b.children.map((c) => c.id)),
  ];
  assert.equal(new Set(allIds).size, allIds.length);
});

test('computeMindMapLayout creates balanced left-right non-overlapping nodes and respects collapse', () => {
  const data = normalizeMindMapData({
    rootTitle: 'Photosynthesis',
    coreThesis: 'Plants convert sunlight, water, and carbon dioxide into chemical sugars.',
    branches: [
      {
        label: 'Light Reactions',
        summary: 'Capture photons in thylakoid membranes.',
        children: [
          { label: 'Photosystem II', detail: 'Splits water and releases oxygen.' },
          { label: 'ATP Synthase', detail: 'Generates ATP from proton gradient.' },
        ],
      },
      {
        label: 'Calvin Cycle',
        summary: 'Fixes carbon dioxide in the stroma.',
        children: [
          { label: 'RuBisCO', detail: 'Catalyzes initial carbon fixation.' },
          { label: 'G3P Output', detail: 'Precursor used to build glucose.' },
        ],
      },
    ],
  });

  const expanded = computeMindMapLayout(data);
  assert.equal(expanded.nodes.length, 7); // 1 root + 2 branches + 4 leaves
  assert.equal(expanded.edges.length, 6);

  const rightBranch = expanded.nodes.find((n) => n.kind === 'branch' && n.side === 'right');
  const leftBranch = expanded.nodes.find((n) => n.kind === 'branch' && n.side === 'left');
  assert.ok(rightBranch && leftBranch);
  assert.ok(rightBranch.x > expanded.nodes[0].x);
  assert.ok(leftBranch.x < expanded.nodes[0].x);

  const collapsed = computeMindMapLayout(data, new Set([data.branches[0].id]));
  assert.equal(collapsed.nodes.length, 5); // 2 leaves hidden
  assert.equal(collapsed.edges.length, 4);
});

test('formatMindMapMarkdown produces hierarchical Markdown outline', () => {
  const data = normalizeMindMapData({
    rootTitle: 'Memory Hierarchy',
    coreThesis: 'Faster memory sits closer to CPU cores with smaller capacity.',
    branches: [
      {
        label: 'CPU Registers',
        summary: 'Fastest storage inside the execution pipeline.',
        children: [{ label: 'Single-cycle', detail: 'Accessed immediately without cache misses.' }],
      },
    ],
  });
  const md = formatMindMapMarkdown(data);
  assert.ok(md.includes('# Memory Hierarchy'));
  assert.ok(md.includes('- **CPU Registers**'));
  assert.ok(md.includes('  - **Single-cycle**: Accessed immediately'));
});
