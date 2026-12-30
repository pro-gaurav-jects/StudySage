import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  APP_DATA_FILE_NAME,
  buildDriveBundle,
  deleteAppDataFile,
  DriveAuthExpiredError,
  findAppDataFile,
  formatBytes,
  mergeDriveBundles,
  uploadAppDataFile,
} from './driveSync';
import type { AnswerRecord, StudyDocument } from '../types';

const sampleDoc: StudyDocument = {
  id: 'doc-1',
  title: 'Biology Ch 1',
  filename: 'bio.pdf',
  format: 'pdf',
  pages: [{ pageNumber: 1, text: 'Cells are the basic unit of life.' }],
  wordCount: 7,
  chunkCount: 1,
  uploadedAt: '2026-12-29T10:00:00.000Z',
  enabled: true,
};

const sampleAnswer: AnswerRecord = {
  id: 'ans-1',
  question: 'What is a cell?',
  answer: 'Basic unit of life.',
  status: 'grounded',
  providerUsed: 'ollama',
  citations: [
    {
      id: 'c1',
      docId: 'doc-1',
      docTitle: 'Biology Ch 1',
      filename: 'bio.pdf',
      pageNumber: 1,
      chunkIndex: 0,
      text: 'Cells are the basic unit of life.',
      embedding: [0.1, 0.2, 0.3],
      cosine: 0.9,
      bm25: 1.1,
      score: 0.85,
    },
  ],
  citedIndices: [1],
  thresholdUsed: 0.16,
  createdAt: '2026-12-29T10:05:00.000Z',
};

describe('driveSync', () => {
  it('formats byte counts cleanly', () => {
    assert.equal(formatBytes(0), '0 B');
    assert.equal(formatBytes(512), '512 B');
    assert.equal(formatBytes(2048), '2.0 KB');
    assert.equal(formatBytes(15 * 1024 * 1024 * 1024), '15 GB');
  });

  it('strips recomputable embeddings in buildDriveBundle', () => {
    const bundle = buildDriveBundle({
      theme: 'light',
      selectedProvider: 'ollama',
      minRelevance: 0.16,
      usage: { date: '2026-12-29', uploads: 1, questions: 2 },
      activityLog: { '2026-12-29': 120 },
      documents: [sampleDoc],
      history: [sampleAnswer],
      memoryCards: [],
      customCards: [],
      feedback: [],
      mindMaps: {},
    });
    assert.equal(bundle.schemaVersion, 1);
    assert.equal(bundle.selectedProvider, 'ollama');
    assert.deepEqual(bundle.history[0]?.citations[0]?.embedding, []);
  });

  it('merges local non-sample notes with remote bundle without losing data', () => {
    const today = new Date().toISOString().slice(0, 10);
    const remote = buildDriveBundle({
      theme: 'dark',
      selectedProvider: 'extractive',
      minRelevance: 0.2,
      usage: { date: today, uploads: 1, questions: 3 },
      activityLog: { '2026-12-28': 300, '2026-12-29': 60 },
      documents: [sampleDoc],
      history: [sampleAnswer],
      memoryCards: [],
      customCards: [],
      feedback: [],
      mindMaps: {},
      groups: [
        {
          id: 'grp-shared',
          name: 'Remote Group Name',
          description: '',
          color: '#0F5C52',
          createdAt: '2026-12-29T09:00:00.000Z',
          updatedAt: '2026-12-29T12:00:00.000Z',
          createdByEmail: 'ada@example.com',
          members: [],
          linkedDocIds: [],
          tasks: [],
        },
      ],
    });

    const local = buildDriveBundle({
      theme: 'light',
      selectedProvider: 'extractive',
      minRelevance: 0.16,
      usage: { date: today, uploads: 2, questions: 1 },
      activityLog: { '2026-12-29': 180 },
      documents: [
        { ...sampleDoc, id: 'doc-local-offline', title: 'Offline Notes', isSample: false },
        { ...sampleDoc, id: 'doc-sample-1', title: 'Sample', isSample: true },
      ],
      history: [],
      memoryCards: [],
      customCards: [],
      feedback: [],
      mindMaps: {},
      groups: [
        {
          id: 'grp-shared',
          name: 'Older Local Name',
          description: '',
          color: '#0F5C52',
          createdAt: '2026-12-29T09:00:00.000Z',
          updatedAt: '2026-12-29T10:00:00.000Z',
          createdByEmail: 'ada@example.com',
          members: [],
          linkedDocIds: [],
          tasks: [],
        },
        {
          id: 'grp-local-only',
          name: 'Offline Group',
          description: '',
          color: '#1D4ED8',
          createdAt: '2026-12-29T11:00:00.000Z',
          updatedAt: '2026-12-29T13:00:00.000Z',
          createdByEmail: 'ada@example.com',
          members: [],
          linkedDocIds: [],
          tasks: [],
        },
      ],
    });

    const merged = mergeDriveBundles(local, remote);
    assert.equal(merged.theme, 'dark');
    assert.deepEqual(
      merged.documents.map((d) => d.id).sort(),
      ['doc-1', 'doc-local-offline'],
    );
    assert.equal(merged.activityLog['2026-12-29'], 180);
    assert.equal(merged.activityLog['2026-12-28'], 300);
    assert.equal(merged.usage.uploads, 2);
    assert.equal(merged.usage.questions, 3);
    assert.equal(merged.groups?.length, 2);
    assert.equal(merged.groups?.find((g) => g.id === 'grp-shared')?.name, 'Remote Group Name');
    assert.ok(merged.groups?.some((g) => g.id === 'grp-local-only'));
  });

  it('calls Drive appDataFolder endpoints and throws DriveAuthExpiredError on 401', async () => {
    const calls: string[] = [];
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${String(input)}`);
      const url = String(input);
      if (url.includes('spaces=appDataFolder')) {
        return new Response(JSON.stringify({ files: [{ id: 'file-1', size: '420' }] }), { status: 200 });
      }
      if (url.includes('uploadType=multipart')) {
        assert.ok(String(init?.body).includes(APP_DATA_FILE_NAME));
        assert.ok(String(init?.body).includes('appDataFolder'));
        return new Response(JSON.stringify({ id: 'file-new', size: '512' }), { status: 200 });
      }
      return new Response(null, { status: 204 });
    }) as typeof fetch;

    const found = await findAppDataFile('tok', mockFetch);
    assert.equal(found?.id, 'file-1');

    const bundle = buildDriveBundle({
      theme: 'light',
      selectedProvider: 'extractive',
      minRelevance: 0.16,
      usage: { date: '2026-12-29', uploads: 0, questions: 0 },
      activityLog: {},
      documents: [],
      history: [],
      memoryCards: [],
      customCards: [],
      feedback: [],
      mindMaps: {},
    });
    const uploaded = await uploadAppDataFile('tok', bundle, null, mockFetch);
    assert.equal(uploaded.id, 'file-new');

    await deleteAppDataFile('tok', 'file-1', mockFetch);
    assert.equal(calls.length, 3);

    const unauthFetch = (async () => new Response('unauthorized', { status: 401 })) as typeof fetch;
    await assert.rejects(() => findAppDataFile('bad', unauthFetch), DriveAuthExpiredError);
  });
});
