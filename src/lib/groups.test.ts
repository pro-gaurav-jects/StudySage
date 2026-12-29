import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addGroupTask,
  addMemberToGroup,
  buildGroupInviteMailto,
  buildGroupSharePack,
  createStudyGroup,
  deleteGroupTask,
  formatGroupMembersCsv,
  GROUP_COLORS,
  mergeGroups,
  removeMemberFromGroup,
  toggleGroupLinkedDoc,
  toggleGroupTask,
  updateMemberRole,
  validateGroupSharePack,
} from './groups';
import type { StudyDocument } from '../types';

const sampleDoc: StudyDocument = {
  id: 'doc-1',
  title: 'Organic Chemistry',
  filename: 'orgo.pdf',
  format: 'pdf',
  pages: [{ pageNumber: 1, text: 'Alkanes are saturated hydrocarbons.' }],
  wordCount: 4,
  chunkCount: 1,
  uploadedAt: '2026-12-29T10:00:00.000Z',
  enabled: true,
};

describe('groups', () => {
  it('creates a study group with owner and deduplicated initial members', () => {
    const group = createStudyGroup({
      name: '  Midterm Bio Squad  ',
      description: 'Chapter 1-5 review',
      color: GROUP_COLORS[1],
      ownerName: 'Ada',
      ownerEmail: 'ada@example.com',
      initialMembers: [
        {
          id: 'm1',
          name: 'Ada Dup',
          email: 'ADA@example.com',
          role: 'editor',
          addedAt: '2026-12-29T10:00:00.000Z',
          source: 'google-contacts',
        },
        {
          id: 'm2',
          name: 'Grace',
          email: 'grace@example.com',
          role: 'editor',
          addedAt: '2026-12-29T10:00:00.000Z',
          source: 'google-contacts',
        },
      ],
    });

    assert.equal(group.name, 'Midterm Bio Squad');
    assert.equal(group.color, GROUP_COLORS[1]);
    assert.equal(group.members.length, 2);
    assert.equal(group.members[0]?.role, 'owner');
    assert.equal(group.members[1]?.email, 'grace@example.com');
  });

  it('adds, updates role, and removes members while ignoring duplicates and invalid emails', () => {
    let group = createStudyGroup({
      name: 'Lab Team',
      ownerName: 'Ada',
      ownerEmail: 'ada@example.com',
    });

    // Invalid email ignored
    assert.equal(
      addMemberToGroup(group, { name: 'Bad', email: 'not-an-email', role: 'viewer', source: 'manual' }).members.length,
      1,
    );

    group = addMemberToGroup(group, {
      name: 'Grace',
      email: 'grace@example.com',
      role: 'viewer',
      source: 'manual',
    });
    assert.equal(group.members.length, 2);

    // Duplicate email (case-insensitive) ignored
    assert.equal(
      addMemberToGroup(group, { name: 'Grace 2', email: 'GRACE@example.com', role: 'editor', source: 'manual' }).members.length,
      2,
    );

    const graceId = group.members[1]!.id;
    group = updateMemberRole(group, graceId, 'editor');
    assert.equal(group.members[1]?.role, 'editor');

    group = removeMemberFromGroup(group, graceId);
    assert.equal(group.members.length, 1);
  });

  it('toggles linked docs and manages group tasks', () => {
    let group = createStudyGroup({
      name: 'Calc Group',
      ownerName: 'Ada',
      ownerEmail: 'ada@example.com',
    });

    group = toggleGroupLinkedDoc(group, 'doc-1');
    assert.deepEqual(group.linkedDocIds, ['doc-1']);
    group = toggleGroupLinkedDoc(group, 'doc-1');
    assert.deepEqual(group.linkedDocIds, []);

    group = addGroupTask(group, '   ');
    assert.equal(group.tasks.length, 0);

    group = addGroupTask(group, 'Summarize chapter 3', 'ada@example.com');
    assert.equal(group.tasks.length, 1);
    const taskId = group.tasks[0]!.id;
    assert.equal(group.tasks[0]?.completed, false);

    group = toggleGroupTask(group, taskId);
    assert.equal(group.tasks[0]?.completed, true);

    group = deleteGroupTask(group, taskId);
    assert.equal(group.tasks.length, 0);
  });

  it('merges groups by keeping the newer updatedAt version and preserving offline groups', () => {
    const base = createStudyGroup({
      name: 'Old Name',
      ownerName: 'Ada',
      ownerEmail: 'ada@example.com',
    });
    const remote = [
      { ...base, name: 'Remote Newer', updatedAt: '2026-12-29T12:00:00.000Z' },
      { ...base, id: 'grp-remote-only', name: 'Remote Only', updatedAt: '2026-12-29T11:00:00.000Z' },
    ];
    const local = [
      { ...base, name: 'Local Older', updatedAt: '2026-12-29T10:00:00.000Z' },
      { ...base, id: 'grp-local-only', name: 'Local Only', updatedAt: '2026-12-29T13:00:00.000Z' },
    ];

    const merged = mergeGroups(local, remote);
    assert.equal(merged.length, 3);
    assert.equal(merged[0]?.id, 'grp-local-only');
    assert.equal(merged.find((g) => g.id === base.id)?.name, 'Remote Newer');
    assert.ok(merged.some((g) => g.id === 'grp-remote-only'));
  });

  it('builds and validates GroupSharePack JSON payloads', () => {
    let group = createStudyGroup({
      name: 'Orgo Review',
      ownerName: 'Ada',
      ownerEmail: 'ada@example.com',
    });
    group = toggleGroupLinkedDoc(group, sampleDoc.id);

    const pack = buildGroupSharePack(group, [
      sampleDoc,
      { ...sampleDoc, id: 'doc-unlinked', title: 'Private' },
    ]);
    assert.equal(pack.documents.length, 1);
    assert.equal(pack.documents[0]?.id, 'doc-1');

    const ok = validateGroupSharePack(pack);
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.pack.group.name, 'Orgo Review');
      assert.equal(ok.pack.documents.length, 1);
    }

    assert.equal(validateGroupSharePack(null).ok, false);
    assert.equal(validateGroupSharePack({ schemaVersion: 2, kind: 'other' }).ok, false);
    assert.equal(
      validateGroupSharePack({ schemaVersion: 1, kind: 'studysage-group-pack', group: {} }).ok,
      false,
    );
  });

  it('builds mailto invites and neutralizes CSV formula characters', () => {
    let group = createStudyGroup({
      name: 'Exam Crew',
      description: 'Final review',
      ownerName: '=HYPERLINK("https://evil.test")',
      ownerEmail: 'ada@example.com',
    });
    group = addMemberToGroup(group, {
      name: 'Grace',
      email: 'grace@example.com',
      role: 'editor',
      source: 'google-contacts',
    });

    const mailto = buildGroupInviteMailto(group, 2);
    assert.ok(mailto.startsWith('mailto:ada%40example.com,grace%40example.com?subject='));
    assert.ok(decodeURIComponent(mailto).includes('Exam Crew'));
    assert.ok(decodeURIComponent(mailto).includes('Shared notes attached separately: 2'));

    const csv = formatGroupMembersCsv(group);
    const lines = csv.split('\n');
    assert.equal(lines[0], 'Name,Email,Role,Source,Added At');
    assert.ok(lines[1]?.startsWith(`"'=HYPERLINK(""https://evil.test"")"`));
  });
});
