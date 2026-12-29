import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  computeMindMapLayout,
  formatMindMapMarkdown,
  MIND_MAP_PALETTES,
  type LayoutNode,
  type MindMapData,
} from '../lib/mindMap';

interface MindMapCanvasProps {
  data: MindMapData;
  onAskQuestion: (question: string) => void;
}

function wrapLabelLines(text: string, maxCharsPerLine: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (`${current} ${word}`.length <= maxCharsPerLine) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
    if (lines.length === 2 && current) {
      break;
    }
  }
  if (current && lines.length < 2) {
    lines.push(current);
  }
  if (lines.length === 2 && words.join(' ').length > lines.join(' ').length + 2) {
    lines[1] = lines[1].length > maxCharsPerLine - 1
      ? `${lines[1].slice(0, maxCharsPerLine - 2)}…`
      : `${lines[1]}…`;
  }
  return lines;
}

export function MindMapCanvas({ data, onAskQuestion }: MindMapCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
  }>({
    active: false,
    startClientX: 0,
    startClientY: 0,
    startPanX: 0,
    startPanY: 0,
    moved: false,
  });

  const [selectedId, setSelectedId] = useState<string>('root');
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isExpandedModal, setIsExpandedModal] = useState<boolean>(false);
  const [copiedOutline, setCopiedOutline] = useState<boolean>(false);
  const [exportStatus, setExportStatus] = useState<string>('');
  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncTheme = () => {
      setIsDark(document.documentElement.classList.contains('dark'));
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setSelectedId('root');
    setCollapsedIds(new Set());
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setExportStatus('');
  }, [data]);

  useEffect(() => {
    if (!isExpandedModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsExpandedModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isExpandedModal]);

  const layout = useMemo(
    () => computeMindMapLayout(data, collapsedIds),
    [data, collapsedIds],
  );

  const selectedNode: LayoutNode = useMemo(() => {
    const found = layout.nodes.find((n) => n.id === selectedId);
    if (found) return found;
    return layout.nodes[0];
  }, [layout.nodes, selectedId]);

  const toggleCollapse = (branchId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(branchId)) next.delete(branchId);
      else next.add(branchId);
      return next;
    });
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const viewWidth = layout.width / zoom;
  const viewHeight = layout.height / zoom;
  const viewX = (layout.width - viewWidth) / 2 + pan.x;
  const viewY = (layout.height - viewHeight) / 2 + pan.y;

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).closest('[data-mindmap-interactive="true"]')) return;
    dragStateRef.current = {
      active: true,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
      moved: false,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragStateRef.current;
    if (!drag.active || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dxPx = e.clientX - drag.startClientX;
    const dyPx = e.clientY - drag.startClientY;
    if (Math.abs(dxPx) > 3 || Math.abs(dyPx) > 3) {
      drag.moved = true;
    }

    const scaleX = viewWidth / rect.width;
    const scaleY = viewHeight / rect.height;
    setPan({
      x: drag.startPanX - dxPx * scaleX,
      y: drag.startPanY - dyPx * scaleY,
    });
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragStateRef.current.active) return;
    dragStateRef.current.active = false;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // ignore if pointer capture wasn't active
    }
  };

  const buildStandaloneSvgMarkup = (): string | null => {
    const svgEl = svgRef.current;
    if (!svgEl) return null;
    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(layout.width));
    clone.setAttribute('height', String(layout.height));
    clone.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);

    const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bgRect.setAttribute('x', '0');
    bgRect.setAttribute('y', '0');
    bgRect.setAttribute('width', String(layout.width));
    bgRect.setAttribute('height', String(layout.height));
    bgRect.setAttribute('fill', isDark ? '#0D1117' : '#F8FAFC');
    clone.insertBefore(bgRect, clone.firstChild);

    return new XMLSerializer().serializeToString(clone);
  };

  const slugName =
    data.rootTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'mind-map';

  const handleDownloadSvg = () => {
    const markup = buildStandaloneSvgMarkup();
    if (!markup) return;
    const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slugName}-mind-map.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setExportStatus('Downloaded vector SVG mind map.');
  };

  const handleDownloadPng = async () => {
    const markup = buildStandaloneSvgMarkup();
    if (!markup) return;
    try {
      const svgBlob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
      const svgUrl = URL.createObjectURL(svgBlob);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Could not load SVG into canvas'));
        img.src = svgUrl;
      });
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(layout.width * scale);
      canvas.height = Math.round(layout.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(svgUrl);
        return;
      }
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, layout.width, layout.height);
      URL.revokeObjectURL(svgUrl);

      const pngUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = pngUrl;
      link.download = `${slugName}-mind-map.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setExportStatus('Downloaded high-resolution PNG mind map.');
    } catch {
      setExportStatus('Could not export PNG in this browser — try SVG download.');
    }
  };

  const handleCopyOutline = async () => {
    try {
      await navigator.clipboard.writeText(formatMindMapMarkdown(data));
      setCopiedOutline(true);
      setExportStatus('Copied Markdown concept outline.');
      setTimeout(() => setCopiedOutline(false), 1800);
    } catch {
      setExportStatus('Clipboard permission blocked in this browser.');
    }
  };

  const renderCanvasBody = (expanded: boolean) => (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.2).toFixed(2))))}
            aria-label="Zoom in mind map"
            className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Zoom in</span>
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.2).toFixed(2))))}
            aria-label="Zoom out mind map"
            className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Zoom out</span>
          </button>
          <button
            type="button"
            onClick={resetView}
            className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Fit ({Math.round(zoom * 100)}%)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (collapsedIds.size > 0) {
                setCollapsedIds(new Set());
              } else {
                setCollapsedIds(new Set(data.branches.map((b) => b.id)));
              }
            }}
            className="rounded-md border border-line bg-surface px-2 py-1 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
          >
            {collapsedIds.size > 0 ? 'Expand all' : 'Collapse branches'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopyOutline()}
            className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
          >
            {copiedOutline ? (
              <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{copiedOutline ? 'Copied' : 'Outline .md'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadSvg}
            className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>SVG</span>
          </button>
          <button
            type="button"
            onClick={() => void handleDownloadPng()}
            className="inline-flex items-center gap-1 rounded-md border border-spruce-border bg-spruce-soft px-2.5 py-1 text-xs font-semibold text-spruce hover:bg-spruce hover:text-white"
          >
            <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download PNG</span>
          </button>
          <button
            type="button"
            onClick={() => setIsExpandedModal(!expanded)}
            aria-label={expanded ? 'Exit fullscreen mind map' : 'Expand mind map fullscreen'}
            className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
          >
            {expanded ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {exportStatus && (
        <p role="status" className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
          {exportStatus}
        </p>
      )}

      {/* Interactive SVG Map Viewport */}
      <div
        className={`relative overflow-hidden rounded-xl border border-line bg-surface-subtle/50 select-none ${
          expanded ? 'h-[58vh] min-h-[380px]' : 'h-[360px] sm:h-[420px]'
        }`}
      >
        <svg
          ref={svgRef}
          viewBox={`${viewX} ${viewY} ${viewWidth} ${viewHeight}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          role="img"
          aria-label={`Interactive concept mind map for ${data.rootTitle}`}
          className="h-full w-full cursor-grab active:cursor-grabbing"
        >
          <defs>
            <pattern id="mindmap-dot-grid" width="28" height="28" patternUnits="userSpaceOnUse">
              <circle
                cx="14"
                cy="14"
                r="1"
                fill={isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(100, 116, 139, 0.18)'}
              />
            </pattern>
          </defs>

          <rect
            x={viewX - 400}
            y={viewY - 400}
            width={viewWidth + 800}
            height={viewHeight + 800}
            fill="url(#mindmap-dot-grid)"
          />

          {/* Connecting Curves */}
          <g fill="none">
            {layout.edges.map((edge) => {
              const pal = MIND_MAP_PALETTES[edge.paletteIndex % MIND_MAP_PALETTES.length];
              const isHighlighted =
                selectedId === edge.toId ||
                selectedId === edge.fromId ||
                selectedNode?.parentId === edge.fromId;
              return (
                <path
                  key={edge.id}
                  d={edge.d}
                  stroke={isDark ? pal.darkStroke : pal.stroke}
                  strokeWidth={edge.fromId === 'root' ? (isHighlighted ? 3.2 : 2.4) : isHighlighted ? 2.4 : 1.7}
                  strokeOpacity={isHighlighted ? 0.95 : 0.62}
                  strokeLinecap="round"
                />
              );
            })}
          </g>

          {/* Concept Nodes */}
          <g>
            {layout.nodes.map((node) => {
              const pal = MIND_MAP_PALETTES[node.paletteIndex % MIND_MAP_PALETTES.length];
              const isSelected = selectedId === node.id;
              const left = node.x - node.width / 2;
              const top = node.y - node.height / 2;

              const fill =
                node.kind === 'root'
                  ? isDark
                    ? '#143B37'
                    : '#0F5C52'
                  : node.kind === 'branch'
                    ? isDark
                      ? pal.darkFill
                      : pal.fill
                    : isDark
                      ? pal.darkLeafFill
                      : pal.leafFill;

              const stroke =
                node.kind === 'root'
                  ? isDark
                    ? '#2DD4BF'
                    : '#0B463E'
                  : isSelected
                    ? isDark
                      ? pal.darkStroke
                      : pal.stroke
                    : isDark
                      ? pal.darkBorder
                      : pal.border;

              const textColor =
                node.kind === 'root'
                  ? '#FFFFFF'
                  : node.kind === 'branch'
                    ? isDark
                      ? pal.darkBadgeText
                      : pal.badgeText
                    : isDark
                      ? '#E2E8F0'
                      : '#1E293B';

              const lines = wrapLabelLines(
                node.label,
                node.kind === 'root' ? 24 : node.kind === 'branch' ? 22 : 23,
              );

              const toggleBtnX = node.side === 'left' ? left + 12 : left + node.width - 12;

              return (
                <g key={node.id} data-mindmap-interactive="true">
                  {isSelected && (
                    <rect
                      x={left - 4}
                      y={top - 4}
                      width={node.width + 8}
                      height={node.height + 8}
                      rx={node.kind === 'root' ? 18 : 14}
                      fill="none"
                      stroke={isDark ? '#2DD4BF' : '#0F5C52'}
                      strokeWidth={2}
                      strokeDasharray="4 3"
                    />
                  )}
                  <g
                    role="button"
                    tabIndex={0}
                    aria-label={`${node.label}. Click to inspect concept details.`}
                    onClick={() => setSelectedId(node.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedId(node.id);
                      }
                    }}
                    className="cursor-pointer outline-none"
                  >
                    <rect
                      x={left}
                      y={top}
                      width={node.width}
                      height={node.height}
                      rx={node.kind === 'root' ? 14 : 10}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={isSelected ? 2.2 : 1.4}
                    />
                    <text
                      x={
                        node.kind === 'branch' && node.childCount > 0
                          ? node.side === 'left'
                            ? node.x + 8
                            : node.x - 8
                          : node.x
                      }
                      y={lines.length === 1 ? node.y + 4 : node.y - 4}
                      textAnchor="middle"
                      fill={textColor}
                      fontSize={node.kind === 'root' ? 13.5 : node.kind === 'branch' ? 12 : 11.5}
                      fontWeight={node.kind === 'leaf' ? 500 : 600}
                      fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                    >
                      {lines.map((line, lineIdx) => (
                        <tspan
                          key={lineIdx}
                          x={
                            node.kind === 'branch' && node.childCount > 0
                              ? node.side === 'left'
                                ? node.x + 8
                                : node.x - 8
                              : node.x
                          }
                          dy={lineIdx === 0 ? 0 : 14}
                        >
                          {line}
                        </tspan>
                      ))}
                    </text>
                  </g>

                  {/* Branch collapse/expand button */}
                  {node.kind === 'branch' && node.childCount > 0 && (
                    <g
                      role="button"
                      tabIndex={0}
                      aria-label={
                        node.collapsed
                          ? `Expand ${node.label} (${node.childCount} sub-concepts)`
                          : `Collapse ${node.label}`
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleCollapse(node.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          toggleCollapse(node.id);
                        }
                      }}
                      className="cursor-pointer outline-none"
                    >
                      <circle
                        cx={toggleBtnX}
                        cy={node.y}
                        r={8.5}
                        fill={isDark ? '#0F172A' : '#FFFFFF'}
                        stroke={isDark ? pal.darkStroke : pal.stroke}
                        strokeWidth={1.3}
                      />
                      <text
                        x={toggleBtnX}
                        y={node.y + 3.5}
                        textAnchor="middle"
                        fill={isDark ? pal.darkStroke : pal.stroke}
                        fontSize={11}
                        fontWeight={700}
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        {node.collapsed ? `+` : '−'}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>
        </svg>

        <span className="pointer-events-none absolute bottom-2.5 left-3 rounded-md bg-surface/85 px-2 py-0.5 text-[11px] text-ink-muted backdrop-blur-sm">
          Drag background to pan · Click any concept to inspect · Use + / − to fold branches
        </span>
      </div>

      {/* Selected Concept Inspector */}
      {selectedNode && (
        <div className="rounded-xl border border-line bg-surface-subtle/60 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-mono text-[10px] font-medium uppercase tracking-wider text-spruce">
                {selectedNode.kind === 'root'
                  ? 'Core Thesis'
                  : selectedNode.kind === 'branch'
                    ? `Main Pillar · ${selectedNode.childCount} sub-concepts`
                    : `Sub-concept · under ${selectedNode.parentLabel ?? 'Branch'}`}
              </p>
              <h5 className="text-sm font-semibold text-ink">{selectedNode.label}</h5>
              <p className="text-xs leading-relaxed text-ink-secondary">
                {selectedNode.description}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsExpandedModal(false);
                onAskQuestion(
                  selectedNode.kind === 'root'
                    ? `Summarize the core ideas of ${selectedNode.label}.`
                    : `Explain "${selectedNode.label}"${selectedNode.parentLabel ? ` in the context of ${selectedNode.parentLabel}` : ''} using my notes.`,
                );
              }}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-spruce px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-spruce-hover"
            >
              <span>Ask in Ask</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      {renderCanvasBody(false)}

      {isExpandedModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Expanded mind map for ${data.rootTitle}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-6xl rounded-2xl border border-line bg-surface p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between gap-4 border-b border-line pb-3">
              <div className="min-w-0">
                <h3 className="truncate text-base font-semibold text-ink">
                  {data.rootTitle}
                </h3>
                <p className="truncate text-xs text-ink-muted">
                  Interactive AI concept map · Press Esc to close
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsExpandedModal(false)}
                className="rounded-lg border border-line bg-surface-subtle px-3 py-1.5 text-xs font-medium text-ink hover:border-line-strong"
              >
                Close
              </button>
            </div>
            {renderCanvasBody(true)}
          </div>
        </div>
      )}
    </>
  );
}
