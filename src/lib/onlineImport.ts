export type OnlineSourceKind =
  | 'github'
  | 'arxiv'
  | 'wikipedia'
  | 'google-docs'
  | 'youtube'
  | 'pdf'
  | 'web';

export interface ResolvedSourceTarget {
  fetchUrl: string;
  sourceKind: OnlineSourceKind;
  suggestedTitle?: string;
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
}

export const SUPPORTED_DRIVE_MIME_TYPES = [
  'application/vnd.google-apps.document',
  'application/vnd.google-apps.presentation',
  'application/pdf',
  'text/plain',
  'text/markdown',
] as const;

export function buildDriveFilesQuery(searchQuery: string): string {
  const mimeClause = SUPPORTED_DRIVE_MIME_TYPES.map((m) => `mimeType='${m}'`).join(' or ');
  const cleaned = searchQuery
    .trim()
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .slice(0, 80);

  if (!cleaned) {
    return `trashed=false and (${mimeClause})`;
  }
  return `trashed=false and (${mimeClause}) and name contains '${cleaned}'`;
}

export function isDriveExportableDoc(mimeType: string): boolean {
  return (
    mimeType === 'application/vnd.google-apps.document' ||
    mimeType === 'application/vnd.google-apps.presentation'
  );
}

export function formatDriveMimeLabel(mimeType: string): string {
  if (mimeType === 'application/vnd.google-apps.document') return 'Google Doc';
  if (mimeType === 'application/vnd.google-apps.presentation') return 'Google Slides';
  if (mimeType === 'application/pdf') return 'PDF';
  if (mimeType === 'text/markdown') return 'Markdown';
  return 'Text';
}

function ipv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    value = (value << 8) | n;
  }
  return value >>> 0;
}

function inCidr4(ipInt: number, base: string, maskBits: number): boolean {
  const baseInt = ipv4ToUint32(base);
  if (baseInt === null) return false;
  const mask = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

export function isPrivateOrLocalIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  // Strip IPv6 zone ID if present (e.g. fe80::1%eth0)
  const zoneFree = ip.split('%')[0];

  const v4 = ipv4ToUint32(zoneFree);
  if (v4 !== null) {
    return (
      inCidr4(v4, '0.0.0.0', 8) ||
      inCidr4(v4, '10.0.0.0', 8) ||
      inCidr4(v4, '100.64.0.0', 10) ||
      inCidr4(v4, '127.0.0.0', 8) ||
      inCidr4(v4, '169.254.0.0', 16) ||
      inCidr4(v4, '172.16.0.0', 12) ||
      inCidr4(v4, '192.0.0.0', 24) ||
      inCidr4(v4, '192.168.0.0', 16) ||
      inCidr4(v4, '198.18.0.0', 15) ||
      inCidr4(v4, '224.0.0.0', 4) ||
      inCidr4(v4, '240.0.0.0', 4)
    );
  }

  // IPv6 loopback, unspecified, ULA (fc00::/7), link-local (fe80::/10), IPv4-mapped (::ffff:a.b.c.d)
  if (zoneFree === '::' || zoneFree === '::1') return true;
  if (zoneFree.startsWith('::ffff:')) {
    const mappedV4 = zoneFree.slice('::ffff:'.length);
    return isPrivateOrLocalIp(mappedV4);
  }
  if (/^f[cd][0-9a-f]{2}:/i.test(zoneFree)) return true;
  if (/^fe[89ab][0-9a-f]:/i.test(zoneFree)) return true;

  return false;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

export function validateOnlineUrl(rawInput: string):
  | { ok: true; url: URL }
  | { ok: false; error: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste a public web, arXiv, GitHub, Wikipedia, or YouTube URL.' };
  }
  if (trimmed.length > 2048) {
    return { ok: false, error: 'URL is too long (maximum 2048 characters).' };
  }

  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed);
  const withScheme = hasScheme ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { ok: false, error: 'Enter a valid web address starting with https:// or http://.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only public http:// and https:// URLs are supported.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URLs containing embedded credentials are not allowed.' };
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    return { ok: false, error: 'Only standard web ports (80 and 443) are supported.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return { ok: false, error: 'Local or private network addresses cannot be imported.' };
  }

  // If hostname looks like an IP literal (IPv4 or bracketed IPv6), validate range immediately
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) {
    if (isPrivateOrLocalIp(host)) {
      return { ok: false, error: 'Private or loopback IP addresses cannot be imported.' };
    }
  }

  return { ok: true, url: parsed };
}

export function extractYouTubeVideoId(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'youtu.be') {
    const id = url.pathname.replace(/^\/+/, '').split('/')[0];
    return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
  }
  if (host === 'youtube.com' || host === 'm.youtube.com') {
    if (url.pathname === '/watch') {
      const id = url.searchParams.get('v') ?? '';
      return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
    }
    const shortsOrLive = url.pathname.match(/^\/(?:shorts|live|embed)\/([A-Za-z0-9_-]{6,20})/);
    if (shortsOrLive) return shortsOrLive[1];
  }
  return null;
}

export function rewriteOnlineSourceUrl(url: URL): ResolvedSourceTarget {
  const host = url.hostname.toLowerCase().replace(/^www\./, '');

  // GitHub file -> raw.githubusercontent.com
  if (host === 'github.com') {
    const blobMatch = url.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
    if (blobMatch) {
      const [, owner, repo, rest] = blobMatch;
      return {
        fetchUrl: `https://raw.githubusercontent.com/${owner}/${repo}/${rest}`,
        sourceKind: 'github',
        suggestedTitle: decodeURIComponent(rest.split('/').pop() ?? `${owner}/${repo}`)
          .replace(/\.(md|txt)$/i, '')
          .replace(/[-_]+/g, ' '),
      };
    }
    return { fetchUrl: url.toString(), sourceKind: 'github' };
  }

  if (host === 'raw.githubusercontent.com' || host === 'gist.githubusercontent.com') {
    return {
      fetchUrl: url.toString(),
      sourceKind: 'github',
      suggestedTitle: decodeURIComponent(url.pathname.split('/').pop() ?? 'GitHub Notes')
        .replace(/\.(md|txt)$/i, '')
        .replace(/[-_]+/g, ' '),
    };
  }

  if (host === 'gist.github.com') {
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length >= 2) {
      return {
        fetchUrl: `https://gist.githubusercontent.com/${parts[0]}/${parts[1]}/raw`,
        sourceKind: 'github',
      };
    }
  }

  // arXiv paper abstract or PDF -> direct PDF
  if (host === 'arxiv.org') {
    const match = url.pathname.match(/^\/(?:abs|pdf|html)\/(.+?)(?:\.pdf)?$/i);
    if (match) {
      const paperId = match[1];
      return {
        fetchUrl: `https://arxiv.org/pdf/${paperId}.pdf`,
        sourceKind: 'arxiv',
        suggestedTitle: `arXiv ${paperId}`,
      };
    }
  }

  // Google Docs or Slides public share URL -> plain text export
  if (host === 'docs.google.com') {
    const docMatch = url.pathname.match(/^\/document\/d\/([A-Za-z0-9_-]+)/);
    if (docMatch) {
      return {
        fetchUrl: `https://docs.google.com/document/d/${docMatch[1]}/export?format=txt`,
        sourceKind: 'google-docs',
      };
    }
    const slidesMatch = url.pathname.match(/^\/presentation\/d\/([A-Za-z0-9_-]+)/);
    if (slidesMatch) {
      return {
        fetchUrl: `https://docs.google.com/presentation/d/${slidesMatch[1]}/export/txt`,
        sourceKind: 'google-docs',
      };
    }
  }

  // YouTube
  const ytId = extractYouTubeVideoId(url);
  if (ytId) {
    return {
      fetchUrl: `https://www.youtube.com/watch?v=${ytId}`,
      sourceKind: 'youtube',
    };
  }

  // Wikipedia
  if (host.endsWith('wikipedia.org')) {
    const rawSlug = url.pathname.replace(/^\/wiki\//, '').split('/')[0];
    return {
      fetchUrl: url.toString(),
      sourceKind: 'wikipedia',
      suggestedTitle: rawSlug ? decodeURIComponent(rawSlug).replace(/_/g, ' ') : undefined,
    };
  }

  if (url.pathname.toLowerCase().endsWith('.pdf')) {
    return {
      fetchUrl: url.toString(),
      sourceKind: 'pdf',
      suggestedTitle: decodeURIComponent(url.pathname.split('/').pop() ?? 'Imported PDF')
        .replace(/\.pdf$/i, '')
        .replace(/[-_]+/g, ' '),
    };
  }

  return { fetchUrl: url.toString(), sourceKind: 'web' };
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 && n < 0x10ffff ? String.fromCodePoint(n) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const n = Number.parseInt(hex, 16);
      return Number.isFinite(n) && n > 0 && n < 0x10ffff ? String.fromCodePoint(n) : '';
    });
}

/**
 * Strips scripts, navigation, and boilerplate tags from HTML and returns readable
 * plain text grouped into page-like sections separated by "---" for crisp StudySage citations.
 */
export function extractReadableTextFromHtml(
  html: string,
  fallbackTitle = 'Web Study Notes',
): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle = titleMatch ? decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, ' ').trim() : '';
  const cleanedTitle =
    rawTitle
      .replace(/\s*[-|–—]\s*Wikipedia\s*$/i, '')
      .replace(/\s*[-|–—]\s*YouTube\s*$/i, '')
      .slice(0, 120) || fallbackTitle;

  const wikiContentIdx = html.search(/id=["']mw-content-text["']/i);
  let sourceHtml = html;
  if (wikiContentIdx !== -1) {
    const tagStart = html.lastIndexOf('<div', wikiContentIdx);
    const startIdx = tagStart !== -1 ? tagStart : wikiContentIdx;
    const endMarkerIdx = html.indexOf('id="catlinks"', startIdx);
    sourceHtml =
      endMarkerIdx !== -1
        ? html.slice(startIdx, endMarkerIdx)
        : html.slice(startIdx);
  } else {
    const articleMatch =
      html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) ??
      html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
    if (articleMatch) {
      sourceHtml = articleMatch[1];
    }
  }

  const stripped = sourceHtml
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<sup\b[^>]*class=["'][^"']*reference[^"']*["'][^>]*>[\s\S]*?<\/sup>/gi, '')
    .replace(/<span\b[^>]*class=["'][^"']*mw-editsection[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, '')
    .replace(/<(?:nav|footer|aside|header)\b[\s\S]*?<\/(?:nav|footer|aside|header)>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|h[1-6]|li|tr|blockquote|section|pre)>/gi, '\n\n')
    .replace(/<li\b[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, ' ');

  const decoded = decodeHtmlEntities(stripped)
    .replace(/\[\s*edit\s*\]/gi, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  const lines = decoded
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && l !== '^');

  return {
    title: cleanedTitle,
    text: formatWithSectionBreaks(lines.join('\n\n')),
  };
}

export function formatWithSectionBreaks(rawText: string, wordsPerSection = 380): string {
  const cleaned = rawText.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return '';
  if (/^\s*---\s*$/m.test(cleaned)) {
    return cleaned;
  }

  const paragraphs = cleaned.split(/\n{2,}/).filter((p) => p.trim().length > 0);
  if (paragraphs.length <= 1) return cleaned;

  const output: string[] = [];
  let bucketWords = 0;

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).length;
    if (bucketWords > 0 && bucketWords + words > wordsPerSection) {
      output.push('---');
      bucketWords = 0;
    }
    output.push(para.trim());
    bucketWords += words;
  }

  return output.join('\n\n');
}

export function extractYouTubeCaptionUrl(html: string): {
  captionUrl: string | null;
  title: string;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title =
    (titleMatch ? decodeHtmlEntities(titleMatch[1]).replace(/\s*-\s*YouTube\s*$/i, '').trim() : '') ||
    'YouTube Lecture Notes';

  const tracksMatch = html.match(/"captionTracks"\s*:\s*(\[[\s\S]*?\])\s*,\s*"/);
  if (!tracksMatch) {
    return { captionUrl: null, title };
  }

  try {
    const tracks = JSON.parse(tracksMatch[1]) as Array<{
      baseUrl?: string;
      languageCode?: string;
      kind?: string;
    }>;
    if (!Array.isArray(tracks) || tracks.length === 0) {
      return { captionUrl: null, title };
    }
    const preferred =
      tracks.find((t) => t.languageCode?.startsWith('en') && t.kind !== 'asr') ??
      tracks.find((t) => t.languageCode?.startsWith('en')) ??
      tracks[0];
    return { captionUrl: preferred?.baseUrl ?? null, title };
  } catch {
    return { captionUrl: null, title };
  }
}

export function parseYouTubeTimedTextXml(xml: string): string {
  const matches = [...xml.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi)];
  if (matches.length === 0) return '';
  const sentences = matches
    .map((m) => decodeHtmlEntities(m[1]).replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  // Group every ~10 caption cues into coherent paragraphs
  const paragraphs: string[] = [];
  for (let i = 0; i < sentences.length; i += 10) {
    paragraphs.push(sentences.slice(i, i + 10).join(' '));
  }
  return formatWithSectionBreaks(paragraphs.join('\n\n'));
}
