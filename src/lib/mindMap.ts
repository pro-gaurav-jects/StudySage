export interface MindMapLeaf {
  id: string;
  label: string;
  detail: string;
}

export interface MindMapBranch {
  id: string;
  label: string;
  summary: string;
  children: MindMapLeaf[];
}

export interface MindMapData {
  rootTitle: string;
  coreThesis: string;
  branches: MindMapBranch[];
}

export interface MindMapPalette {
  id: string;
  stroke: string;
  fill: string;
  border: string;
  badgeText: string;
  leafFill: string;
  darkStroke: string;
  darkFill: string;
  darkBorder: string;
  darkBadgeText: string;
  darkLeafFill: string;
}

export const MIND_MAP_PALETTES: MindMapPalette[] = [
  {
    id: 'spruce',
    stroke: '#0F5C52',
    fill: '#E8F3F1',
    border: '#72B8AD',
    badgeText: '#0B463E',
    leafFill: '#F6FBFA',
    darkStroke: '#2DD4BF',
    darkFill: '#132E2B',
    darkBorder: '#24665E',
    darkBadgeText: '#99F6E4',
    darkLeafFill: '#142225',
  },
  {
    id: 'azure',
    stroke: '#0284C7',
    fill: '#E0F2FE',
    border: '#7DD3FC',
    badgeText: '#075985',
    leafFill: '#F5FAFF',
    darkStroke: '#38BDF8',
    darkFill: '#12283A',
    darkBorder: '#25587B',
    darkBadgeText: '#BAE6FD',
    darkLeafFill: '#14202D',
  },
  {
    id: 'amber',
    stroke: '#B45309',
    fill: '#FEF3C7',
    border: '#FCD34D',
    badgeText: '#92400E',
    leafFill: '#FFFDF5',
    darkStroke: '#FBBF24',
    darkFill: '#2E2311',
    darkBorder: '#6B4E1A',
    darkBadgeText: '#FDE68A',
    darkLeafFill: '#211C14',
  },
  {
    id: 'indigo',
    stroke: '#4338CA',
    fill: '#E0E7FF',
    border: '#A5B4FC',
    badgeText: '#3730A3',
    leafFill: '#F7F8FF',
    darkStroke: '#818CF8',
    darkFill: '#1B203E',
    darkBorder: '#3B4485',
    darkBadgeText: '#C7D2FE',
    darkLeafFill: '#171B2E',
  },
  {
    id: 'rose',
    stroke: '#BE123C',
    fill: '#FFE4E6',
    border: '#FDA4AF',
    badgeText: '#9F1239',
    leafFill: '#FFF7F8',
    darkStroke: '#FB7185',
    darkFill: '#331722',
    darkBorder: '#742B43',
    darkBadgeText: '#FECDD3',
    darkLeafFill: '#24161D',
  },
  {
    id: 'emerald',
    stroke: '#047857',
    fill: '#D1FAE5',
    border: '#6EE7B7',
    badgeText: '#065F46',
    leafFill: '#F4FCF8',
    darkStroke: '#34D399',
    darkFill: '#112E24',
    darkBorder: '#236950',
    darkBadgeText: '#A7F3D0',
    darkLeafFill: '#13231E',
  },
];

function slugifyId(text: string, fallback: string): string {
  const clean = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  return clean || fallback;
}

export function normalizeMindMapData(raw: unknown, fallbackTitle = 'Study Notes'): MindMapData {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Mind map data must be a JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  const rootTitleRaw = typeof obj.rootTitle === 'string' ? obj.rootTitle.trim() : '';
  const rootTitle = (rootTitleRaw || fallbackTitle).slice(0, 90);
  const coreThesisRaw = typeof obj.coreThesis === 'string' ? obj.coreThesis.trim() : '';
  const coreThesis =
    coreThesisRaw.slice(0, 420) ||
    `Core concept map summarizing the key pillars and relationships in ${rootTitle}.`;

  const rawBranches = Array.isArray(obj.branches) ? obj.branches : [];
  const usedIds = new Set<string>(['root']);

  const ensureUniqueId = (base: string): string => {
    let candidate = base;
    let suffix = 2;
    while (usedIds.has(candidate)) {
      candidate = `${base}-${suffix++}`;
    }
    usedIds.add(candidate);
    return candidate;
  };

  const branches: MindMapBranch[] = [];
  for (let i = 0; i < rawBranches.length && branches.length < 7; i++) {
    const b = rawBranches[i] as Record<string, unknown> | null;
    if (!b || typeof b !== 'object') continue;
    const label = typeof b.label === 'string' ? b.label.trim().slice(0, 64) : '';
    if (!label) continue;
    const summary =
      typeof b.summary === 'string' && b.summary.trim()
        ? b.summary.trim().slice(0, 320)
        : `Key concepts grouped under ${label}.`;

    const branchId = ensureUniqueId(slugifyId(label, `branch-${i + 1}`));
    const rawChildren = Array.isArray(b.children) ? b.children : [];
    const children: MindMapLeaf[] = [];

    for (let j = 0; j < rawChildren.length && children.length < 5; j++) {
      const c = rawChildren[j] as Record<string, unknown> | null;
      if (!c || typeof c !== 'object') continue;
      const childLabel = typeof c.label === 'string' ? c.label.trim().slice(0, 64) : '';
      if (!childLabel) continue;
      const detail =
        typeof c.detail === 'string' && c.detail.trim()
          ? c.detail.trim().slice(0, 320)
          : `${childLabel} connects directly to ${label}.`;

      children.push({
        id: ensureUniqueId(`${branchId}-${slugifyId(childLabel, `item-${j + 1}`)}`),
        label: childLabel,
        detail,
      });
    }

    branches.push({
      id: branchId,
      label,
      summary,
      children,
    });
  }

  if (branches.length === 0) {
    throw new Error('Mind map did not contain any valid concept branches.');
  }

  return {
    rootTitle,
    coreThesis,
    branches,
  };
}

export interface LayoutNode {
  id: string;
  kind: 'root' | 'branch' | 'leaf';
  label: string;
  description: string;
  parentId?: string;
  parentLabel?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  side: 'center' | 'left' | 'right';
  paletteIndex: number;
  childCount: number;
  collapsed: boolean;
}

export interface LayoutEdge {
  id: string;
  fromId: string;
  toId: string;
  d: string;
  paletteIndex: number;
  dashed?: boolean;
}

export interface MindMapLayout {
  width: number;
  height: number;
  nodes: LayoutNode[];
  edges: LayoutEdge[];
}

function estimateNodeWidth(label: string, kind: 'root' | 'branch' | 'leaf'): number {
  if (kind === 'root') {
    return Math.min(248, Math.max(170, Math.round(label.length * 7.8 + 52)));
  }
  if (kind === 'branch') {
    return Math.min(216, Math.max(142, Math.round(label.length * 7.1 + 48)));
  }
  return Math.min(206, Math.max(128, Math.round(label.length * 6.5 + 34)));
}

function buildCurvePath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = x2 - x1;
  const c1x = x1 + dx * 0.48;
  const c2x = x2 - dx * 0.48;
  return `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`;
}

export function computeMindMapLayout(
  data: MindMapData,
  collapsedBranchIds: ReadonlySet<string> = new Set(),
): MindMapLayout {
  const leafHeight = 40;
  const leafGap = 14;
  const branchMinHeight = 52;
  const branchGap = 28;
  const paddingX = 48;
  const paddingY = 44;

  const rightBranches: Array<{ branch: MindMapBranch; paletteIndex: number }> = [];
  const leftBranches: Array<{ branch: MindMapBranch; paletteIndex: number }> = [];

  data.branches.forEach((branch, idx) => {
    if (idx % 2 === 0) {
      rightBranches.push({ branch, paletteIndex: idx % MIND_MAP_PALETTES.length });
    } else {
      leftBranches.push({ branch, paletteIndex: idx % MIND_MAP_PALETTES.length });
    }
  });

  const measureBranchBlock = (branch: MindMapBranch): number => {
    const collapsed = collapsedBranchIds.has(branch.id);
    if (collapsed || branch.children.length === 0) {
      return branchMinHeight;
    }
    const childrenHeight =
      branch.children.length * leafHeight + (branch.children.length - 1) * leafGap;
    return Math.max(branchMinHeight, childrenHeight);
  };

  const sumSideHeight = (items: Array<{ branch: MindMapBranch }>): number => {
    if (items.length === 0) return 140;
    let total = 0;
    items.forEach((item, i) => {
      total += measureBranchBlock(item.branch);
      if (i > 0) total += branchGap;
    });
    return total;
  };

  const rightTotalH = sumSideHeight(rightBranches);
  const leftTotalH = sumSideHeight(leftBranches);
  const contentHeight = Math.max(320, rightTotalH, leftTotalH);
  const totalHeight = contentHeight + paddingY * 2;
  const centerY = totalHeight / 2;

  const rootWidth = estimateNodeWidth(data.rootTitle, 'root');
  const rootHeight = 68;
  const branchXOffset = 225;
  const leafXOffset = 225;

  const maxBranchW = Math.max(
    180,
    ...data.branches.map((b) => estimateNodeWidth(b.label, 'branch')),
  );
  const maxLeafW = Math.max(
    180,
    ...data.branches.flatMap((b) => b.children.map((c) => estimateNodeWidth(c.label, 'leaf'))),
  );

  const hasLeft = leftBranches.length > 0;
  const hasRight = rightBranches.length > 0;
  const leftReach = hasLeft ? rootWidth / 2 + branchXOffset + maxBranchW / 2 + leafXOffset + maxLeafW / 2 : rootWidth / 2 + 40;
  const rightReach = hasRight ? rootWidth / 2 + branchXOffset + maxBranchW / 2 + leafXOffset + maxLeafW / 2 : rootWidth / 2 + 40;

  const rootX = Math.round(paddingX + leftReach);
  const totalWidth = Math.round(paddingX * 2 + leftReach + rightReach);

  const nodes: LayoutNode[] = [
    {
      id: 'root',
      kind: 'root',
      label: data.rootTitle,
      description: data.coreThesis,
      x: rootX,
      y: centerY,
      width: rootWidth,
      height: rootHeight,
      side: 'center',
      paletteIndex: 0,
      childCount: data.branches.length,
      collapsed: false,
    },
  ];
  const edges: LayoutEdge[] = [];

  const placeSide = (
    items: Array<{ branch: MindMapBranch; paletteIndex: number }>,
    side: 'left' | 'right',
    sideTotalH: number,
  ) => {
    const dir = side === 'right' ? 1 : -1;
    let cursorY = centerY - sideTotalH / 2;

    for (const { branch, paletteIndex } of items) {
      const blockH = measureBranchBlock(branch);
      const branchCenterY = cursorY + blockH / 2;
      const branchW = estimateNodeWidth(branch.label, 'branch');
      const branchH = 48;
      const branchCenterX = rootX + dir * (rootWidth / 2 + branchXOffset * 0.68 + branchW / 2);
      const collapsed = collapsedBranchIds.has(branch.id);

      nodes.push({
        id: branch.id,
        kind: 'branch',
        label: branch.label,
        description: branch.summary,
        parentId: 'root',
        parentLabel: data.rootTitle,
        x: branchCenterX,
        y: branchCenterY,
        width: branchW,
        height: branchH,
        side,
        paletteIndex,
        childCount: branch.children.length,
        collapsed,
      });

      const rootAnchorX = rootX + dir * (rootWidth / 2);
      const branchInAnchorX = branchCenterX - dir * (branchW / 2);
      edges.push({
        id: `edge-root-${branch.id}`,
        fromId: 'root',
        toId: branch.id,
        d: buildCurvePath(rootAnchorX, centerY, branchInAnchorX, branchCenterY),
        paletteIndex,
      });

      if (!collapsed && branch.children.length > 0) {
        const childrenTotalH =
          branch.children.length * leafHeight + (branch.children.length - 1) * leafGap;
        let leafY = branchCenterY - childrenTotalH / 2;

        for (const leaf of branch.children) {
          const leafCenterY = leafY + leafHeight / 2;
          const leafW = estimateNodeWidth(leaf.label, 'leaf');
          const leafCenterX = branchCenterX + dir * (branchW / 2 + 86 + leafW / 2);

          nodes.push({
            id: leaf.id,
            kind: 'leaf',
            label: leaf.label,
            description: leaf.detail,
            parentId: branch.id,
            parentLabel: branch.label,
            x: leafCenterX,
            y: leafCenterY,
            width: leafW,
            height: leafHeight,
            side,
            paletteIndex,
            childCount: 0,
            collapsed: false,
          });

          const branchOutAnchorX = branchCenterX + dir * (branchW / 2);
          const leafInAnchorX = leafCenterX - dir * (leafW / 2);
          edges.push({
            id: `edge-${branch.id}-${leaf.id}`,
            fromId: branch.id,
            toId: leaf.id,
            d: buildCurvePath(branchOutAnchorX, branchCenterY, leafInAnchorX, leafCenterY),
            paletteIndex,
          });

          leafY += leafHeight + leafGap;
        }
      }

      cursorY += blockH + branchGap;
    }
  };

  placeSide(rightBranches, 'right', rightTotalH);
  placeSide(leftBranches, 'left', leftTotalH);

  return {
    width: totalWidth,
    height: totalHeight,
    nodes,
    edges,
  };
}

export function formatMindMapMarkdown(data: MindMapData): string {
  const lines: string[] = [`# ${data.rootTitle}`, '', `> ${data.coreThesis}`, ''];
  for (const branch of data.branches) {
    lines.push(`- **${branch.label}** — ${branch.summary}`);
    for (const child of branch.children) {
      lines.push(`  - **${child.label}**: ${child.detail}`);
    }
  }
  return lines.join('\n');
}
