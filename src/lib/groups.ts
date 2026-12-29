import type {
  GroupSharePack,
  StudyDocument,
  StudyGroup,
  StudyGroupMember,
  StudyGroupRole,
  StudyGroupTask,
} from '../types';

export const GROUP_COLORS = [
  '#0F5C52', // Spruce
  '#1D4ED8', // Cobalt
  '#7C3AED', // Violet
  '#B45309', // Amber
  '#BE123C', // Rose
  '#0F766E', // Teal
] as const;

export function createStudyGroup(params: {
  name: string;
  description?: string;
  color?: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhotoUrl?: string;
  sourceGoogleGroupResourceName?: string;
  initialMembers?: StudyGroupMember[];
}): StudyGroup {
  const now = new Date().toISOString();
  const cleanOwnerEmail = params.ownerEmail.trim().toLowerCase();
  const owner: StudyGroupMember = {
    id: `mem-${Date.now().toString(36)}-owner`,
    name: params.ownerName.trim() || cleanOwnerEmail || 'Group Owner',
    email: params.ownerEmail.trim(),
    photoUrl: params.ownerPhotoUrl,
    role: 'owner',
    addedAt: now,
    source: 'manual',
  };

  const members: StudyGroupMember[] = cleanOwnerEmail ? [owner] : [];
  const seen = new Set(cleanOwnerEmail ? [cleanOwnerEmail] : []);

  for (const m of params.initialMembers ?? []) {
    const key = m.email.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    members.push({ ...m, email: m.email.trim(), addedAt: m.addedAt || now });
  }

  return {
    id: `grp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: params.name.trim().slice(0, 80) || 'Untitled Study Group',
    description: (params.description ?? '').trim().slice(0, 280),
    color: params.color && GROUP_COLORS.includes(params.color as (typeof GROUP_COLORS)[number])
      ? params.color
      : GROUP_COLORS[0],
    createdAt: now,
    updatedAt: now,
    createdByEmail: params.ownerEmail.trim(),
    sourceGoogleGroupResourceName: params.sourceGoogleGroupResourceName,
    members,
    linkedDocIds: [],
    tasks: [],
  };
}

export function addMemberToGroup(
  group: StudyGroup,
  member: Omit<StudyGroupMember, 'id' | 'addedAt'>,
): StudyGroup {
  const emailKey = member.email.trim().toLowerCase();
  if (!emailKey || !emailKey.includes('@')) return group;
  if (group.members.some((m) => m.email.trim().toLowerCase() === emailKey)) {
    return group;
  }
  const now = new Date().toISOString();
  const nextMember: StudyGroupMember = {
    ...member,
    id: `mem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: member.name.trim() || member.email.trim().split('@')[0] || 'Member',
    email: member.email.trim(),
    addedAt: now,
  };
  return {
    ...group,
    updatedAt: now,
    members: [...group.members, nextMember],
  };
}

export function updateMemberRole(
  group: StudyGroup,
  memberId: string,
  role: StudyGroupRole,
): StudyGroup {
  const now = new Date().toISOString();
  return {
    ...group,
    updatedAt: now,
    members: group.members.map((m) => (m.id === memberId ? { ...m, role } : m)),
  };
}

export function removeMemberFromGroup(group: StudyGroup, memberId: string): StudyGroup {
  const now = new Date().toISOString();
  return {
    ...group,
    updatedAt: now,
    members: group.members.filter((m) => m.id !== memberId),
  };
}

export function toggleGroupLinkedDoc(group: StudyGroup, docId: string): StudyGroup {
  const now = new Date().toISOString();
  const exists = group.linkedDocIds.includes(docId);
  return {
    ...group,
    updatedAt: now,
    linkedDocIds: exists
      ? group.linkedDocIds.filter((id) => id !== docId)
      : [...group.linkedDocIds, docId],
  };
}

export function addGroupTask(
  group: StudyGroup,
  title: string,
  assigneeEmail?: string,
): StudyGroup {
  const cleanTitle = title.trim().slice(0, 160);
  if (!cleanTitle) return group;
  const now = new Date().toISOString();
  const task: StudyGroupTask = {
    id: `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: cleanTitle,
    assigneeEmail: assigneeEmail?.trim() || undefined,
    completed: false,
    createdAt: now,
  };
  return {
    ...group,
    updatedAt: now,
    tasks: [task, ...group.tasks],
  };
}

export function toggleGroupTask(group: StudyGroup, taskId: string): StudyGroup {
  const now = new Date().toISOString();
  return {
    ...group,
    updatedAt: now,
    tasks: group.tasks.map((t) => (t.id === taskId ? { ...t, completed: !t.completed } : t)),
  };
}

export function deleteGroupTask(group: StudyGroup, taskId: string): StudyGroup {
  const now = new Date().toISOString();
  return {
    ...group,
    updatedAt: now,
    tasks: group.tasks.filter((t) => t.id !== taskId),
  };
}

export function mergeGroups(local: StudyGroup[], remote: StudyGroup[]): StudyGroup[] {
  const map = new Map<string, StudyGroup>();
  for (const g of remote) {
    map.set(g.id, g);
  }
  for (const g of local) {
    const existing = map.get(g.id);
    if (!existing || g.updatedAt.localeCompare(existing.updatedAt) > 0) {
      map.set(g.id, g);
    }
  }
  return Array.from(map.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function buildGroupSharePack(
  group: StudyGroup,
  allDocuments: StudyDocument[],
): GroupSharePack {
  const idSet = new Set(group.linkedDocIds);
  const documents = allDocuments.filter((d) => idSet.has(d.id));
  return {
    schemaVersion: 1,
    kind: 'studysage-group-pack',
    exportedAt: new Date().toISOString(),
    group,
    documents,
  };
}

export function validateGroupSharePack(
  raw: unknown,
): { ok: true; pack: GroupSharePack } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Selected file is not a valid JSON object.' };
  }
  const v = raw as Partial<GroupSharePack>;
  if (v.schemaVersion !== 1 || v.kind !== 'studysage-group-pack' || !v.group || typeof v.group !== 'object') {
    return { ok: false, error: 'File is not a StudySage group share pack.' };
  }
  if (!v.group.id || !v.group.name || !Array.isArray(v.group.members)) {
    return { ok: false, error: 'Group share pack is missing required group details.' };
  }
  return {
    ok: true,
    pack: {
      schemaVersion: 1,
      kind: 'studysage-group-pack',
      exportedAt: typeof v.exportedAt === 'string' ? v.exportedAt : new Date().toISOString(),
      group: {
        ...v.group,
        linkedDocIds: Array.isArray(v.group.linkedDocIds) ? v.group.linkedDocIds : [],
        tasks: Array.isArray(v.group.tasks) ? v.group.tasks : [],
      },
      documents: Array.isArray(v.documents) ? v.documents : [],
    },
  };
}

export function buildGroupInviteMailto(group: StudyGroup, docCount: number): string {
  const recipients = group.members
    .map((m) => m.email.trim())
    .filter(Boolean)
    .join(',');
  const subject = encodeURIComponent(`Join StudySage group: ${group.name}`);
  const bodyLines = [
    `Hi everyone,`,
    ``,
    `I created a study group "${group.name}" in StudySage.`,
    group.description ? group.description : '',
    `Members: ${group.members.length} · Shared notes attached separately: ${docCount}`,
    ``,
    `Import the attached StudySage group pack JSON inside the Groups tab to collaborate.`,
  ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''));
  const body = encodeURIComponent(bodyLines.join('\n'));
  return `mailto:${encodeURIComponent(recipients).replace(/%2C/g, ',')}?subject=${subject}&body=${body}`;
}

function escapeCsvCell(raw: string): string {
  const trimmed = raw.replace(/\r?\n/g, ' ');
  const neutralized = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function formatGroupMembersCsv(group: StudyGroup): string {
  const header = ['Name', 'Email', 'Role', 'Source', 'Added At'].join(',');
  const rows = group.members.map((m) =>
    [m.name, m.email, m.role, m.source, m.addedAt].map(escapeCsvCell).join(','),
  );
  return [header, ...rows].join('\n');
}
