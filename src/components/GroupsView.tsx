import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FolderPlus,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { AuthUser } from '../lib/auth';
import {
  ContactsAuthExpiredError,
  fetchGoogleContactGroups,
  fetchGoogleContacts,
  fetchGoogleGroupMembers,
  type GoogleContact,
  type GoogleContactGroup,
} from '../lib/contacts';
import {
  addGroupTask,
  addMemberToGroup,
  buildGroupInviteMailto,
  buildGroupSharePack,
  createStudyGroup,
  deleteGroupTask,
  formatGroupMembersCsv,
  GROUP_COLORS,
  removeMemberFromGroup,
  toggleGroupLinkedDoc,
  toggleGroupTask,
  updateMemberRole,
  validateGroupSharePack,
} from '../lib/groups';
import type {
  GroupSharePack,
  StudyDocument,
  StudyGroup,
  StudyGroupRole,
} from '../types';

type GroupDetailTab = 'members' | 'notes' | 'tasks' | 'contacts';

interface GroupsViewProps {
  user: AuthUser;
  accessToken: string | null;
  onRequestGoogleAccess: () => Promise<string | null>;
  onTokenExpired: () => void;
  groups: StudyGroup[];
  documents: StudyDocument[];
  onCreateGroup: (group: StudyGroup) => void;
  onUpdateGroup: (group: StudyGroup) => void;
  onDeleteGroup: (groupId: string) => void;
  onImportSharePack: (pack: GroupSharePack) => void;
}

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function GroupsView({
  user,
  accessToken,
  onRequestGoogleAccess,
  onTokenExpired,
  groups,
  documents,
  onCreateGroup,
  onUpdateGroup,
  onDeleteGroup,
  onImportSharePack,
}: GroupsViewProps) {
  const importPackInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedGroupId, setSelectedGroupId] = useState<string>(groups[0]?.id ?? '');
  const [groupSearch, setGroupSearch] = useState('');
  const [detailTab, setDetailTab] = useState<GroupDetailTab>('members');

  // Create group form
  const [showCreateForm, setShowCreateForm] = useState(groups.length === 0);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newColor, setNewColor] = useState<string>(GROUP_COLORS[0]);

  // Inline edit selected group
  const [isEditingMeta, setIsEditingMeta] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');

  // Confirmations
  const [confirmDeleteGroupId, setConfirmDeleteGroupId] = useState<string | null>(null);
  const [confirmRemoveMemberId, setConfirmRemoveMemberId] = useState<string | null>(null);

  // Manual member add
  const [manualName, setManualName] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualRole, setManualRole] = useState<StudyGroupRole>('editor');

  // Tasks
  const [taskTitle, setTaskTitle] = useState('');
  const [taskAssignee, setTaskAssignee] = useState('');

  // Status feedback
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [copiedEmails, setCopiedEmails] = useState(false);

  // Live Google Contacts state
  const [contacts, setContacts] = useState<GoogleContact[]>([]);
  const [contactGroups, setContactGroups] = useState<GoogleContactGroup[]>([]);
  const [isLoadingContacts, setIsLoadingContacts] = useState(false);
  const [hasLoadedContacts, setHasLoadedContacts] = useState(false);
  const [contactsError, setContactsError] = useState<string | null>(null);
  const [contactsNeedsAuth, setContactsNeedsAuth] = useState(false);
  const [contactSearch, setContactSearch] = useState('');
  const [importingContactGroupId, setImportingContactGroupId] = useState<string | null>(null);

  const selectedGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) ?? groups[0] ?? null,
    [groups, selectedGroupId],
  );

  useEffect(() => {
    if (!selectedGroup && groups.length > 0) {
      setSelectedGroupId(groups[0].id);
    }
  }, [groups, selectedGroup]);

  useEffect(() => {
    if (!selectedGroup) return;
    setEditName(selectedGroup.name);
    setEditDescription(selectedGroup.description);
    setIsEditingMeta(false);
    setConfirmDeleteGroupId(null);
    setConfirmRemoveMemberId(null);
  }, [selectedGroup?.id]);

  const filteredGroups = useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q) ||
        g.members.some(
          (m) => m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q),
        ),
    );
  }, [groups, groupSearch]);

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) => c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q),
    );
  }, [contacts, contactSearch]);

  const loadGoogleContacts = useCallback(
    async (tokenOverride?: string | null) => {
      const token = tokenOverride ?? accessToken;
      if (!token) {
        setContactsNeedsAuth(true);
        setContactsError(
          'Connect Google Contacts to browse your saved contacts and contact groups.',
        );
        return;
      }

      setIsLoadingContacts(true);
      setContactsError(null);
      setContactsNeedsAuth(false);
      try {
        const [loadedContacts, loadedGroups] = await Promise.all([
          fetchGoogleContacts(token),
          fetchGoogleContactGroups(token),
        ]);
        setContacts(loadedContacts);
        setContactGroups(loadedGroups);
        setHasLoadedContacts(true);
      } catch (err: unknown) {
        if (err instanceof ContactsAuthExpiredError) {
          setContactsNeedsAuth(true);
          setContactsError(err.message);
          onTokenExpired();
        } else {
          setContactsError(
            err instanceof Error ? err.message : 'Could not load Google Contacts right now.',
          );
        }
      } finally {
        setIsLoadingContacts(false);
      }
    },
    [accessToken, onTokenExpired],
  );

  useEffect(() => {
    if (detailTab === 'contacts' && !hasLoadedContacts && !isLoadingContacts && !contactsNeedsAuth) {
      if (accessToken) {
        void loadGoogleContacts(accessToken);
      } else {
        setContactsNeedsAuth(true);
      }
    }
  }, [detailTab, hasLoadedContacts, isLoadingContacts, contactsNeedsAuth, accessToken, loadGoogleContacts]);

  const handleConnectContacts = async () => {
    setContactsError(null);
    setErrorMessage('');
    try {
      const token = await onRequestGoogleAccess();
      if (token) {
        await loadGoogleContacts(token);
      } else {
        setContactsNeedsAuth(true);
        setContactsError('No access token was returned. Allow popups and try again.');
      }
    } catch (err: unknown) {
      setContactsNeedsAuth(true);
      setContactsError(
        err instanceof Error ? err.message : 'Could not connect Google Contacts right now.',
      );
    }
  };

  const flashStatus = (msg: string) => {
    setErrorMessage('');
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((cur) => (cur === msg ? '' : cur));
    }, 3000);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setErrorMessage('Enter a name for your study group.');
      return;
    }
    const created = createStudyGroup({
      name: trimmed,
      description: newDescription,
      color: newColor,
      ownerName: user.displayName || user.email || 'You',
      ownerEmail: user.email || '',
      ownerPhotoUrl: user.photoURL ?? undefined,
    });
    onCreateGroup(created);
    setSelectedGroupId(created.id);
    setNewName('');
    setNewDescription('');
    setShowCreateForm(false);
    setDetailTab('members');
    flashStatus(`Created group "${created.name}".`);
  };

  const handleSaveMeta = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroup) return;
    const trimmed = editName.trim();
    if (!trimmed) {
      setErrorMessage('Group name cannot be empty.');
      return;
    }
    onUpdateGroup({
      ...selectedGroup,
      name: trimmed.slice(0, 80),
      description: editDescription.trim().slice(0, 280),
      updatedAt: new Date().toISOString(),
    });
    setIsEditingMeta(false);
    flashStatus('Updated group details.');
  };

  const handleAddManualMember = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroup) return;
    const email = manualEmail.trim();
    if (!email || !email.includes('@')) {
      setErrorMessage('Enter a valid collaborator email address.');
      return;
    }
    const updated = addMemberToGroup(selectedGroup, {
      name: manualName.trim() || email.split('@')[0] || 'Member',
      email,
      role: manualRole,
      source: 'manual',
    });
    if (updated === selectedGroup) {
      setErrorMessage('That email address is already in this group.');
      return;
    }
    onUpdateGroup(updated);
    setManualName('');
    setManualEmail('');
    flashStatus(`Added ${email} to "${selectedGroup.name}".`);
  };

  const handleAddGoogleContactToGroup = (contact: GoogleContact) => {
    if (!selectedGroup) {
      const created = createStudyGroup({
        name: 'New Study Group',
        description: `Created with ${contact.name}`,
        ownerName: user.displayName || user.email || 'You',
        ownerEmail: user.email || '',
        ownerPhotoUrl: user.photoURL ?? undefined,
        initialMembers: [
          {
            id: `mem-${Date.now().toString(36)}`,
            name: contact.name,
            email: contact.email,
            photoUrl: contact.photoUrl,
            role: 'editor',
            addedAt: new Date().toISOString(),
            source: 'google-contacts',
          },
        ],
      });
      onCreateGroup(created);
      setSelectedGroupId(created.id);
      flashStatus(`Created group with ${contact.name}.`);
      return;
    }

    const updated = addMemberToGroup(selectedGroup, {
      name: contact.name,
      email: contact.email,
      photoUrl: contact.photoUrl,
      role: 'editor',
      source: 'google-contacts',
    });
    if (updated === selectedGroup) {
      flashStatus(`${contact.name} is already in "${selectedGroup.name}".`);
      return;
    }
    onUpdateGroup(updated);
    flashStatus(`Added ${contact.name} from Google Contacts.`);
  };

  const handleImportContactGroup = async (
    cGroup: GoogleContactGroup,
    mode: 'new-group' | 'add-to-selected',
  ) => {
    if (!accessToken) {
      setContactsNeedsAuth(true);
      setContactsError('Reconnect Google Contacts to import group members.');
      return;
    }
    setImportingContactGroupId(cGroup.resourceName);
    setContactsError(null);
    try {
      const members = await fetchGoogleGroupMembers(accessToken, cGroup.resourceName, contacts);
      if (members.length === 0) {
        flashStatus(`"${cGroup.name}" has no contacts with email addresses.`);
        return;
      }

      if (mode === 'add-to-selected' && selectedGroup) {
        let next = selectedGroup;
        let added = 0;
        for (const m of members) {
          const candidate = addMemberToGroup(next, {
            name: m.name,
            email: m.email,
            photoUrl: m.photoUrl,
            role: 'editor',
            source: 'google-group',
          });
          if (candidate !== next) {
            next = candidate;
            added++;
          }
        }
        onUpdateGroup(next);
        flashStatus(`Added ${added} member(s) from Google Contact group "${cGroup.name}".`);
      } else {
        const created = createStudyGroup({
          name: cGroup.name,
          description: `Imported from Google Contacts group "${cGroup.name}"`,
          color: GROUP_COLORS[groups.length % GROUP_COLORS.length],
          ownerName: user.displayName || user.email || 'You',
          ownerEmail: user.email || '',
          ownerPhotoUrl: user.photoURL ?? undefined,
          sourceGoogleGroupResourceName: cGroup.resourceName,
          initialMembers: members.map((m) => ({
            id: `mem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            name: m.name,
            email: m.email,
            photoUrl: m.photoUrl,
            role: 'editor' as const,
            addedAt: new Date().toISOString(),
            source: 'google-group' as const,
          })),
        });
        onCreateGroup(created);
        setSelectedGroupId(created.id);
        setDetailTab('members');
        flashStatus(`Imported "${cGroup.name}" (${created.members.length} members).`);
      }
    } catch (err: unknown) {
      if (err instanceof ContactsAuthExpiredError) {
        setContactsNeedsAuth(true);
        setContactsError(err.message);
        onTokenExpired();
      } else {
        setContactsError(
          err instanceof Error ? err.message : 'Could not import that contact group.',
        );
      }
    } finally {
      setImportingContactGroupId(null);
    }
  };

  const handleExportSharePack = () => {
    if (!selectedGroup) return;
    const pack = buildGroupSharePack(selectedGroup, documents);
    const slug =
      selectedGroup.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'study-group';
    downloadTextFile(
      `studysage-group-${slug}.json`,
      JSON.stringify(pack, null, 2),
      'application/json',
    );
    flashStatus(`Exported share pack with ${pack.documents.length} linked note(s).`);
  };

  const handleExportRosterCsv = () => {
    if (!selectedGroup) return;
    const slug =
      selectedGroup.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'study-group';
    downloadTextFile(
      `studysage-roster-${slug}.csv`,
      formatGroupMembersCsv(selectedGroup),
      'text/csv;charset=utf-8',
    );
    flashStatus('Exported group roster CSV.');
  };

  const handleCopyEmails = async () => {
    if (!selectedGroup) return;
    const emails = selectedGroup.members.map((m) => m.email).filter(Boolean).join(', ');
    if (!emails) return;
    try {
      await navigator.clipboard.writeText(emails);
      setCopiedEmails(true);
      setTimeout(() => setCopiedEmails(false), 1800);
    } catch {
      setErrorMessage('Clipboard access was blocked by your browser.');
    }
  };

  const handleImportPackFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const result = validateGroupSharePack(parsed);
      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }
      onImportSharePack(result.pack);
      setSelectedGroupId(result.pack.group.id);
      setDetailTab('members');
      flashStatus(
        `Imported "${result.pack.group.name}" with ${result.pack.documents.length} shared note(s).`,
      );
    } catch {
      setErrorMessage('Selected file is not a valid StudySage group share pack JSON.');
    }
  };

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroup) return;
    if (!taskTitle.trim()) return;
    onUpdateGroup(addGroupTask(selectedGroup, taskTitle, taskAssignee || undefined));
    setTaskTitle('');
  };

  const linkedDocSet = useMemo(
    () => new Set(selectedGroup?.linkedDocIds ?? []),
    [selectedGroup?.linkedDocIds],
  );
  const memberEmailSet = useMemo(
    () => new Set((selectedGroup?.members ?? []).map((m) => m.email.toLowerCase())),
    [selectedGroup?.members],
  );

  return (
    <div className="mx-auto max-w-[1360px] space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
            Study groups &amp; contacts
          </h1>
          <p className="max-w-2xl text-[15px] text-ink-secondary">
            Pick collaborators from your Google Contacts, organize roles and study tasks, and share
            note packs—stored privately in your browser and personal Google Drive app folder.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={importPackInputRef}
            type="file"
            accept=".json"
            onChange={(e) => void handleImportPackFile(e)}
            className="sr-only"
            aria-label="Import StudySage group share pack"
          />
          <button
            type="button"
            onClick={() => importPackInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Import pack</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setDetailTab('contacts');
              if (!hasLoadedContacts) {
                void loadGoogleContacts();
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-spruce-border bg-spruce-soft px-3 py-2 text-xs font-medium text-spruce transition-colors hover:bg-spruce hover:text-white"
          >
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Google Contacts</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-spruce px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-spruce-hover"
          >
            <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New group</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-emerald-300/60 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
        >
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {errorMessage}
          </span>
          <button
            type="button"
            onClick={() => setErrorMessage('')}
            aria-label="Dismiss error"
            className="rounded p-0.5 hover:bg-red-200/50 dark:hover:bg-red-900/40"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Main two-column layout */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[310px_minmax(0,1fr)]">
        {/* Left sidebar: groups list + create form */}
        <aside className="space-y-4 rounded-xl border border-line bg-surface p-4">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={groupSearch}
              onChange={(e) => setGroupSearch(e.target.value)}
              placeholder="Search groups or members..."
              aria-label="Search groups"
              className="w-full rounded-lg border border-line bg-surface-subtle/50 py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
            />
          </div>

          {showCreateForm && (
            <form
              onSubmit={handleCreateSubmit}
              className="space-y-3 rounded-lg border border-spruce-border bg-spruce-soft/40 p-3"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-ink">Create study group</h2>
                {groups.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(false)}
                    aria-label="Close create group form"
                    className="rounded p-0.5 text-ink-muted hover:text-ink"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                maxLength={80}
                placeholder="e.g. Organic Chemistry Midterm"
                className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none"
              />
              <textarea
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                rows={2}
                maxLength={280}
                placeholder="Short goal or exam schedule..."
                className="w-full resize-none rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none"
              />
              <div className="flex items-center gap-1.5">
                {GROUP_COLORS.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setNewColor(swatch)}
                    aria-label={`Select color ${swatch}`}
                    className={`h-5 w-5 rounded-full border-2 transition-transform ${
                      newColor === swatch ? 'scale-110 border-ink' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: swatch }}
                  />
                ))}
              </div>
              <button
                type="submit"
                className="w-full rounded-md bg-spruce px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-spruce-hover"
              >
                Create group
              </button>
            </form>
          )}

          {filteredGroups.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line-strong px-3 py-6 text-center text-xs text-ink-muted">
              {groups.length === 0
                ? 'No study groups yet. Create one above or import a group from Google Contacts.'
                : 'No groups match your search.'}
            </div>
          ) : (
            <ul className="space-y-1.5">
              {filteredGroups.map((g) => {
                const isSelected = selectedGroup?.id === g.id;
                const openTasks = g.tasks.filter((t) => !t.completed).length;
                return (
                  <li key={g.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedGroupId(g.id)}
                      className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${
                        isSelected
                          ? 'border-spruce bg-spruce-soft text-ink'
                          : 'border-line bg-surface text-ink hover:border-line-strong'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: g.color }}
                          aria-hidden="true"
                        />
                        <span className="truncate text-sm font-medium">{g.name}</span>
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-ink-muted tabular-nums">
                        <span>{g.members.length} members</span>
                        <span>·</span>
                        <span>{g.linkedDocIds.length} notes</span>
                        {openTasks > 0 && (
                          <>
                            <span>·</span>
                            <span>{openTasks} open</span>
                          </>
                        )}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        {/* Right panel: group management & live Google Contacts */}
        <section className="rounded-xl border border-line bg-surface p-5">
          {selectedGroup && (
            <div className="border-b border-line pb-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  {isEditingMeta ? (
                    <form onSubmit={handleSaveMeta} className="space-y-2">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        maxLength={80}
                        className="w-full max-w-md rounded-md border border-spruce bg-surface px-2.5 py-1 text-sm font-semibold text-ink focus:outline-none"
                      />
                      <input
                        type="text"
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                        maxLength={280}
                        placeholder="Description..."
                        className="w-full max-w-md rounded-md border border-line bg-surface px-2.5 py-1 text-xs text-ink focus:border-spruce focus:outline-none"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          className="rounded-md bg-spruce px-2.5 py-1 text-xs font-medium text-white hover:bg-spruce-hover"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsEditingMeta(false)}
                          className="rounded-md border border-line px-2.5 py-1 text-xs font-medium text-ink-secondary hover:text-ink"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="h-3 w-3 shrink-0 rounded-full"
                          style={{ backgroundColor: selectedGroup.color }}
                          aria-hidden="true"
                        />
                        <h2 className="truncate font-display text-xl font-semibold text-ink">
                          {selectedGroup.name}
                        </h2>
                        <button
                          type="button"
                          onClick={() => setIsEditingMeta(true)}
                          className="text-xs font-medium text-spruce hover:underline"
                        >
                          Edit
                        </button>
                      </div>
                      {selectedGroup.description && (
                        <p className="mt-1 text-sm text-ink-secondary">
                          {selectedGroup.description}
                        </p>
                      )}
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyEmails()}
                    className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1.5 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
                  >
                    {copiedEmails ? <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-300" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                    <span>{copiedEmails ? 'Copied emails' : 'Copy emails'}</span>
                  </button>
                  <a
                    href={buildGroupInviteMailto(selectedGroup, selectedGroup.linkedDocIds.length)}
                    className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1.5 text-xs font-medium text-ink-secondary hover:border-spruce-border hover:text-spruce"
                  >
                    <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Email invite</span>
                  </a>
                  <button
                    type="button"
                    onClick={handleExportSharePack}
                    className="inline-flex items-center gap-1 rounded-md border border-spruce-border bg-spruce-soft px-2.5 py-1.5 text-xs font-medium text-spruce hover:bg-spruce hover:text-white"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Share pack</span>
                  </button>

                  {confirmDeleteGroupId === selectedGroup.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteGroup(selectedGroup.id);
                          setConfirmDeleteGroupId(null);
                          flashStatus(`Deleted group "${selectedGroup.name}".`);
                        }}
                        className="rounded-md bg-red-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-red-800"
                      >
                        Confirm delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteGroupId(null)}
                        className="rounded-md border border-line px-2 py-1.5 text-xs font-medium text-ink-secondary hover:text-ink"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteGroupId(selectedGroup.id)}
                      aria-label={`Delete group ${selectedGroup.name}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-line text-ink-muted hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:hover:border-red-700 dark:hover:bg-red-950/40 dark:hover:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Sub-navigation */}
          <div className="mt-4 flex flex-wrap items-center gap-1 rounded-lg bg-surface-subtle p-1">
            {(
              [
                { id: 'members', label: `Members${selectedGroup ? ` (${selectedGroup.members.length})` : ''}` },
                { id: 'notes', label: `Shared notes${selectedGroup ? ` (${selectedGroup.linkedDocIds.length})` : ''}` },
                { id: 'tasks', label: `Tasks${selectedGroup ? ` (${selectedGroup.tasks.length})` : ''}` },
                { id: 'contacts', label: 'Google Contacts' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDetailTab(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  detailTab === tab.id
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Tab content */}
          {detailTab === 'contacts' ? (
            <div className="mt-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-ink">Live Google Contacts</h3>
                  <p className="text-xs text-ink-muted">
                    Read-only connection to your own Google account. Contacts are never stored on a central server.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleConnectContacts()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-spruce-border bg-spruce-soft px-3 py-1.5 text-xs font-medium text-spruce hover:bg-spruce hover:text-white"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isLoadingContacts ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>{contactsNeedsAuth || !hasLoadedContacts ? 'Connect Contacts' : 'Refresh'}</span>
                  </button>
                </div>
              </div>

              {contactsError && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300/70 bg-amber-50 p-3.5 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-100">
                  <span>{contactsError}</span>
                  <button
                    type="button"
                    onClick={() => void handleConnectContacts()}
                    className="rounded-md bg-spruce px-3 py-1.5 text-xs font-semibold text-white hover:bg-spruce-hover"
                  >
                    Reconnect Google
                  </button>
                </div>
              )}

              {isLoadingContacts ? (
                <div className="flex items-center gap-2 py-8 text-xs text-ink-muted">
                  <Loader2 className="h-4 w-4 animate-spin text-spruce" aria-hidden="true" />
                  <span>Loading your Google Contacts and contact groups...</span>
                </div>
              ) : contactsNeedsAuth && !hasLoadedContacts ? (
                <div className="rounded-xl border border-dashed border-line-strong bg-surface-subtle/40 px-5 py-8 text-center">
                  <Users className="mx-auto h-7 w-7 text-spruce" aria-hidden="true" />
                  <h4 className="mt-2.5 text-sm font-semibold text-ink">
                    Connect Google Contacts
                  </h4>
                  <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-ink-secondary">
                    Grant read-only access to view your contacts and labels so you can quickly add classmates or import existing Google Contact groups.
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleConnectContacts()}
                    className="mt-4 inline-flex items-center gap-2 rounded-lg bg-spruce px-4 py-2 text-xs font-semibold text-white hover:bg-spruce-hover"
                  >
                    <Users className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Connect Google Contacts</span>
                  </button>
                </div>
              ) : (
                <>
                  {/* Contact Groups from Google */}
                  {contactGroups.length > 0 && (
                    <div className="space-y-2.5">
                      <h4 className="text-xs font-semibold text-ink">
                        Your Google Contact groups ({contactGroups.length})
                      </h4>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {contactGroups.map((cg) => {
                          const isBusy = importingContactGroupId === cg.resourceName;
                          return (
                            <div
                              key={cg.resourceName}
                              className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface-subtle/40 p-3"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-ink">{cg.name}</p>
                                <p className="text-[11px] text-ink-muted tabular-nums">
                                  {cg.memberCount} contacts
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                {selectedGroup && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleImportContactGroup(cg, 'add-to-selected')}
                                    className="rounded-md border border-line bg-surface px-2 py-1 text-[11px] font-medium text-ink-secondary hover:border-spruce-border hover:text-spruce disabled:opacity-50"
                                  >
                                    Add to group
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleImportContactGroup(cg, 'new-group')}
                                  className="rounded-md bg-spruce px-2.5 py-1 text-[11px] font-medium text-white hover:bg-spruce-hover disabled:opacity-50"
                                >
                                  {isBusy ? 'Importing...' : 'Import'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Individual Contacts */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold text-ink">
                        Contacts ({filteredContacts.length})
                      </h4>
                      <div className="relative w-full sm:w-64">
                        <Search
                          className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
                          aria-hidden="true"
                        />
                        <input
                          type="search"
                          value={contactSearch}
                          onChange={(e) => setContactSearch(e.target.value)}
                          placeholder="Filter by name or email..."
                          aria-label="Filter Google Contacts"
                          className="w-full rounded-lg border border-line bg-surface py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none"
                        />
                      </div>
                    </div>

                    {filteredContacts.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-xs text-ink-muted">
                        {contacts.length === 0
                          ? 'No Google Contacts with email addresses were found on this account.'
                          : 'No contacts match that filter.'}
                      </p>
                    ) : (
                      <ul className="max-h-[360px] divide-y divide-line overflow-y-auto rounded-lg border border-line">
                        {filteredContacts.map((contact) => {
                          const alreadyIn = memberEmailSet.has(contact.email.toLowerCase());
                          return (
                            <li
                              key={contact.resourceName}
                              className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                {contact.photoUrl ? (
                                  <img
                                    src={contact.photoUrl}
                                    alt=""
                                    referrerPolicy="no-referrer"
                                    className="h-7 w-7 shrink-0 rounded-full object-cover"
                                  />
                                ) : (
                                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-spruce-soft text-xs font-semibold text-spruce">
                                    {contact.name.charAt(0).toUpperCase()}
                                  </span>
                                )}
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-medium text-ink">{contact.name}</p>
                                  <p className="truncate text-[11px] text-ink-muted">{contact.email}</p>
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={alreadyIn}
                                onClick={() => handleAddGoogleContactToGroup(contact)}
                                className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                  alreadyIn
                                    ? 'bg-surface-subtle text-ink-muted'
                                    : 'border border-spruce-border bg-spruce-soft text-spruce hover:bg-spruce hover:text-white'
                                }`}
                              >
                                {alreadyIn ? (
                                  <>
                                    <Check className="h-3 w-3" aria-hidden="true" />
                                    <span>In group</span>
                                  </>
                                ) : (
                                  <>
                                    <Plus className="h-3 w-3" aria-hidden="true" />
                                    <span>{selectedGroup ? 'Add' : 'Start group'}</span>
                                  </>
                                )}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : !selectedGroup ? (
            <div className="mt-6 rounded-xl border border-dashed border-line-strong px-5 py-10 text-center">
              <Users className="mx-auto h-7 w-7 text-spruce" aria-hidden="true" />
              <h3 className="mt-2.5 text-sm font-semibold text-ink">Select or create a group</h3>
              <p className="mx-auto mt-1 max-w-md text-xs text-ink-secondary">
                Create a study group on the left or switch to the Google Contacts tab to import your existing contact groups.
              </p>
            </div>
          ) : detailTab === 'members' ? (
            <div className="mt-5 space-y-5">
              {/* Manual add member form */}
              <form
                onSubmit={handleAddManualMember}
                className="flex flex-col gap-2 rounded-lg border border-line bg-surface-subtle/50 p-3 sm:flex-row"
              >
                <input
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="Name (optional)"
                  aria-label="Collaborator name"
                  className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none"
                />
                <input
                  type="email"
                  value={manualEmail}
                  onChange={(e) => setManualEmail(e.target.value)}
                  placeholder="collaborator@example.com"
                  aria-label="Collaborator email"
                  required
                  className="min-w-0 flex-[1.4] rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none"
                />
                <select
                  value={manualRole}
                  onChange={(e) => setManualRole(e.target.value as StudyGroupRole)}
                  aria-label="Member role"
                  className="rounded-md border border-line bg-surface px-2 py-1.5 text-xs text-ink focus:border-spruce focus:outline-none"
                >
                  <option value="editor">Editor</option>
                  <option value="viewer">Viewer</option>
                  <option value="owner">Owner</option>
                </select>
                <button
                  type="submit"
                  className="inline-flex shrink-0 items-center justify-center gap-1 rounded-md bg-spruce px-3 py-1.5 text-xs font-semibold text-white hover:bg-spruce-hover"
                >
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add</span>
                </button>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-ink-muted tabular-nums">
                  {selectedGroup.members.length} member(s) in this group
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDetailTab('contacts')}
                    className="text-xs font-medium text-spruce hover:underline"
                  >
                    + Pick from Google Contacts
                  </button>
                  <span aria-hidden="true" className="text-ink-muted">·</span>
                  <button
                    type="button"
                    onClick={handleExportRosterCsv}
                    className="text-xs font-medium text-ink-secondary hover:text-ink"
                  >
                    Export CSV
                  </button>
                </div>
              </div>

              <ul className="divide-y divide-line rounded-lg border border-line">
                {selectedGroup.members.map((member) => (
                  <li
                    key={member.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {member.photoUrl ? (
                        <img
                          src={member.photoUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-8 w-8 shrink-0 rounded-full object-cover"
                        />
                      ) : (
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-spruce-soft text-xs font-semibold text-spruce">
                          {member.name.charAt(0).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">{member.name}</p>
                        <p className="truncate text-xs text-ink-muted">
                          {member.email} ·{' '}
                          {member.source === 'google-contacts'
                            ? 'Google Contacts'
                            : member.source === 'google-group'
                              ? 'Contact Group'
                              : 'Added manually'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <select
                        value={member.role}
                        onChange={(e) =>
                          onUpdateGroup(
                            updateMemberRole(
                              selectedGroup,
                              member.id,
                              e.target.value as StudyGroupRole,
                            ),
                          )
                        }
                        aria-label={`Role for ${member.name}`}
                        className="rounded-md border border-line bg-surface px-2 py-1 text-xs text-ink focus:border-spruce focus:outline-none"
                      >
                        <option value="owner">Owner</option>
                        <option value="editor">Editor</option>
                        <option value="viewer">Viewer</option>
                      </select>

                      {confirmRemoveMemberId === member.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateGroup(removeMemberFromGroup(selectedGroup, member.id));
                              setConfirmRemoveMemberId(null);
                              flashStatus(`Removed ${member.name} from the group.`);
                            }}
                            className="rounded bg-red-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-red-800"
                          >
                            Remove
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveMemberId(null)}
                            className="rounded border border-line px-1.5 py-1 text-[11px] text-ink-secondary hover:text-ink"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveMemberId(member.id)}
                          aria-label={`Remove ${member.name}`}
                          className="rounded p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-red-700 dark:hover:text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : detailTab === 'notes' ? (
            <div className="mt-5 space-y-3">
              <p className="text-xs text-ink-secondary">
                Choose which indexed notes belong to <strong>{selectedGroup.name}</strong>. Linked
                notes are automatically included when you export a <strong>Share pack</strong>.
              </p>
              {documents.length === 0 ? (
                <div className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-xs text-ink-muted">
                  No documents indexed yet. Add PDFs or notes in the Notes tab first.
                </div>
              ) : (
                <ul className="divide-y divide-line rounded-lg border border-line">
                  {documents.map((doc) => {
                    const checked = linkedDocSet.has(doc.id);
                    return (
                      <li key={doc.id} className="flex items-center justify-between gap-3 px-3.5 py-3">
                        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => onUpdateGroup(toggleGroupLinkedDoc(selectedGroup, doc.id))}
                            className="h-4 w-4 shrink-0 cursor-pointer rounded border-line-strong accent-spruce"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-ink">{doc.title}</p>
                            <p className="truncate text-xs text-ink-muted tabular-nums">
                              {doc.filename} · {doc.pages.length} pages · {doc.chunkCount} chunks
                            </p>
                          </div>
                        </label>
                        <BookOpen className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              <form onSubmit={handleAddTask} className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  maxLength={160}
                  placeholder="Add study task (e.g. Summarize Chapter 4 equations)..."
                  aria-label="New group study task"
                  className="min-w-0 flex-1 rounded-md border border-line bg-surface px-3 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none"
                />
                <select
                  value={taskAssignee}
                  onChange={(e) => setTaskAssignee(e.target.value)}
                  aria-label="Assign task to member"
                  className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-spruce focus:outline-none"
                >
                  <option value="">Unassigned</option>
                  {selectedGroup.members.map((m) => (
                    <option key={m.id} value={m.email}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="inline-flex shrink-0 items-center justify-center gap-1 rounded-md bg-spruce px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-spruce-hover"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add task</span>
                </button>
              </form>

              {selectedGroup.tasks.length === 0 ? (
                <div className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-xs text-ink-muted">
                  No tasks yet. Break down chapters, quizzes, or flashcards to split work across your group.
                </div>
              ) : (
                <ul className="divide-y divide-line rounded-lg border border-line">
                  {selectedGroup.tasks.map((task) => {
                    const assignee = selectedGroup.members.find(
                      (m) => m.email.toLowerCase() === task.assigneeEmail?.toLowerCase(),
                    );
                    return (
                      <li
                        key={task.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                      >
                        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                          <input
                            type="checkbox"
                            checked={task.completed}
                            onChange={() => onUpdateGroup(toggleGroupTask(selectedGroup, task.id))}
                            className="h-4 w-4 shrink-0 cursor-pointer rounded border-line-strong accent-spruce"
                          />
                          <div className="min-w-0">
                            <p
                              className={`truncate text-sm ${
                                task.completed ? 'text-ink-muted line-through' : 'font-medium text-ink'
                              }`}
                            >
                              {task.title}
                            </p>
                            {task.assigneeEmail && (
                              <p className="truncate text-[11px] text-ink-muted">
                                Assigned to {assignee?.name ?? task.assigneeEmail}
                              </p>
                            )}
                          </div>
                        </label>
                        <button
                          type="button"
                          onClick={() => onUpdateGroup(deleteGroupTask(selectedGroup, task.id))}
                          aria-label={`Delete task ${task.title}`}
                          className="rounded p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-red-700 dark:hover:text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
