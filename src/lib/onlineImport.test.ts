import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDriveFilesQuery,
  extractReadableTextFromHtml,
  extractYouTubeCaptionUrl,
  isPrivateOrLocalIp,
  parseYouTubeTimedTextXml,
  rewriteOnlineSourceUrl,
  validateOnlineUrl,
} from './onlineImport.ts';

test('isPrivateOrLocalIp blocks loopback, private, metadata, and ULA/link-local IPs', () => {
  assert.equal(isPrivateOrLocalIp('127.0.0.1'), true);
  assert.equal(isPrivateOrLocalIp('10.0.0.5'), true);
  assert.equal(isPrivateOrLocalIp('172.16.4.12'), true);
  assert.equal(isPrivateOrLocalIp('192.168.1.25'), true);
  assert.equal(isPrivateOrLocalIp('169.254.169.254'), true);
  assert.equal(isPrivateOrLocalIp('::1'), true);
  assert.equal(isPrivateOrLocalIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrLocalIp('fe80::1'), true);
  assert.equal(isPrivateOrLocalIp('fc00::1'), true);

  assert.equal(isPrivateOrLocalIp('8.8.8.8'), false);
  assert.equal(isPrivateOrLocalIp('1.1.1.1'), false);
  assert.equal(isPrivateOrLocalIp('2606:4700:4700::1111'), false);
});

test('validateOnlineUrl enforces scheme, port, credentials, and host safety', () => {
  assert.equal(validateOnlineUrl('http://127.0.0.1:3000/api/health').ok, false);
  assert.equal(validateOnlineUrl('http://localhost/notes').ok, false);
  assert.equal(validateOnlineUrl('http://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(validateOnlineUrl('file:///etc/passwd').ok, false);
  assert.equal(validateOnlineUrl('https://user:pass@example.com/notes').ok, false);
  assert.equal(validateOnlineUrl('https://example.com:8080/notes').ok, false);

  const valid = validateOnlineUrl('https://en.wikipedia.org/wiki/Spaced_repetition');
  assert.equal(valid.ok, true);
});

test('rewriteOnlineSourceUrl normalizes GitHub, arXiv, Google Docs, YouTube, and Wikipedia URLs', () => {
  const gh = rewriteOnlineSourceUrl(
    new URL('https://github.com/octocat/Spoon-Knife/blob/main/README.md'),
  );
  assert.equal(gh.sourceKind, 'github');
  assert.equal(gh.fetchUrl, 'https://raw.githubusercontent.com/octocat/Spoon-Knife/main/README.md');

  const arxiv = rewriteOnlineSourceUrl(new URL('https://arxiv.org/abs/1706.03762'));
  assert.equal(arxiv.sourceKind, 'arxiv');
  assert.equal(arxiv.fetchUrl, 'https://arxiv.org/pdf/1706.03762.pdf');

  const gdoc = rewriteOnlineSourceUrl(
    new URL('https://docs.google.com/document/d/abc123XYZ/edit'),
  );
  assert.equal(gdoc.sourceKind, 'google-docs');
  assert.equal(gdoc.fetchUrl, 'https://docs.google.com/document/d/abc123XYZ/export?format=txt');

  const yt = rewriteOnlineSourceUrl(new URL('https://youtu.be/dQw4w9WgXcQ'));
  assert.equal(yt.sourceKind, 'youtube');
  assert.equal(yt.fetchUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
});

test('extractReadableTextFromHtml removes scripts/nav boilerplate and keeps title + text', () => {
  const html = `
    <html>
      <head><title>Spaced Repetition - Wikipedia</title><style>.x{color:red}</style></head>
      <body>
        <nav>Skip navigation</nav>
        <main>
          <h1>Spaced repetition</h1>
          <p>Spaced repetition is an evidence-based learning technique &amp; memory aid.</p>
        </main>
        <script>console.log("ignore");</script>
      </body>
    </html>
  `;
  const result = extractReadableTextFromHtml(html);
  assert.equal(result.title, 'Spaced Repetition');
  assert.ok(result.text.includes('evidence-based learning technique & memory aid.'));
  assert.ok(!result.text.includes('Skip navigation'));
  assert.ok(!result.text.includes('console.log'));
});

test('YouTube caption extractor and timedtext parser decode lecture transcripts cleanly', () => {
  const html = `
    <html><head><title>MIT 6.006 Lecture - YouTube</title></head>
    <body>"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?v=123","languageCode":"en"}],"isLive":false</body></html>
  `;
  const { captionUrl, title } = extractYouTubeCaptionUrl(html);
  assert.equal(title, 'MIT 6.006 Lecture');
  assert.equal(captionUrl, 'https://www.youtube.com/api/timedtext?v=123');

  const xml = `<transcript><text start="0">Hello &amp; welcome</text><text start="3">to algorithms.</text></transcript>`;
  assert.equal(parseYouTubeTimedTextXml(xml), 'Hello & welcome to algorithms.');
});

test('buildDriveFilesQuery escapes single quotes and restricts to study file types', () => {
  const q = buildDriveFilesQuery("Bio's Notes");
  assert.ok(q.includes("trashed=false"));
  assert.ok(q.includes("application/vnd.google-apps.document"));
  assert.ok(q.includes("name contains 'Bio\\'s Notes'"));
});
