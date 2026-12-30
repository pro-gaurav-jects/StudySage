import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Check,
  CheckSquare,
  ClipboardList,
  Copy,
  ExternalLink,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Square,
  Trash2,
  Video,
} from 'lucide-react';
import type { DocumentFormat, StudyGroup } from '../types';
import {
  ChatAppNotConfiguredError,
  createCalendarEvent,
  createGoogleForm,
  createMeetSpace,
  createTask,
  deleteCalendarEvent,
  deleteTask,
  formatClassroomItemAsNote,
  getGoogleForm,
  GOOGLE_CHAT_CONSOLE_URL,
  listCalendarEvents,
  listChatMessages,
  listChatSpaces,
  listClassroomAnnouncements,
  listClassroomCourses,
  listClassroomCourseWork,
  listClassroomMaterials,
  listDriveForms,
  listFormResponses,
  listTaskLists,
  listTasks,
  sendChatMessage,
  updateTaskStatus,
  WorkspaceAuthError,
  type CalendarEvent,
  type ChatMessage,
  type ChatSpace,
  type ClassroomCourse,
  type ClassroomItem,
  type DriveFormSummary,
  type GoogleFormDetails,
  type GoogleFormResponseSummary,
  type GoogleTaskItem,
  type GoogleTaskList,
  type MeetSpace,
} from '../lib/workspace';

type ServiceTab = 'calendar' | 'tasks' | 'meet' | 'chat' | 'forms' | 'classroom';

interface WorkspaceViewProps {
  accessToken: string | null;
  onRequestGoogleAccess: () => Promise<string | null>;
  onTokenExpired: () => void;
  groups: StudyGroup[];
  onAddDocument: (
    title: string,
    filename: string,
    format: DocumentFormat,
    text: string,
  ) => string | null;
}

interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void> | void;
}

const SERVICE_TABS: Array<{ id: ServiceTab; label: string; icon: typeof Calendar }> = [
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'meet', label: 'Meet', icon: Video },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'forms', label: 'Forms', icon: ClipboardList },
  { id: 'classroom', label: 'Classroom', icon: BookOpen },
];

function defaultStartEnd() {
  const start = new Date(Date.now() + 60 * 60 * 1000);
  start.setMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const toLocalInput = (d: Date) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  return { start: toLocalInput(start), end: toLocalInput(end) };
}

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return iso.length === 10
    ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
    : d.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
}

export function WorkspaceView({
  accessToken,
  onRequestGoogleAccess,
  onTokenExpired,
  groups,
  onAddDocument,
}: WorkspaceViewProps) {
  const [activeTab, setActiveTab] = useState<ServiceTab>('calendar');
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Calendar state
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [calLoading, setCalLoading] = useState(false);
  const [calSummary, setCalSummary] = useState('');
  const [calDescription, setCalDescription] = useState('');
  const [calLocation, setCalLocation] = useState('');
  const [calRange, setCalRange] = useState(defaultStartEnd);
  const [calGroupId, setCalGroupId] = useState('');
  const [calAttendees, setCalAttendees] = useState('');
  const [calBusy, setCalBusy] = useState(false);

  // Tasks state
  const [taskLists, setTaskLists] = useState<GoogleTaskList[]>([]);
  const [selectedListId, setSelectedListId] = useState<string>('');
  const [tasks, setTasks] = useState<GoogleTaskItem[]>([]);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDue, setNewTaskDue] = useState('');
  const [newTaskNotes, setNewTaskNotes] = useState('');
  const [taskBusy, setTaskBusy] = useState(false);

  // Meet state
  const [meetSpaces, setMeetSpaces] = useState<MeetSpace[]>([]);
  const [meetBusy, setMeetBusy] = useState(false);
  const [copiedMeetCode, setCopiedMeetCode] = useState<string | null>(null);

  // Chat state
  const [chatSpaces, setChatSpaces] = useState<ChatSpace[]>([]);
  const [selectedSpace, setSelectedSpace] = useState<string>('');
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [chatNotConfigured, setChatNotConfigured] = useState<string | null>(null);

  // Forms state
  const [driveForms, setDriveForms] = useState<DriveFormSummary[]>([]);
  const [formsLoading, setFormsLoading] = useState(false);
  const [newFormTitle, setNewFormTitle] = useState('');
  const [selectedForm, setSelectedForm] = useState<GoogleFormDetails | null>(null);
  const [formResponses, setFormResponses] = useState<GoogleFormResponseSummary[]>([]);
  const [formBusy, setFormBusy] = useState(false);

  // Classroom state
  const [courses, setCourses] = useState<ClassroomCourse[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [classroomItems, setClassroomItems] = useState<ClassroomItem[]>([]);
  const [classroomLoading, setClassroomLoading] = useState(false);
  const [importedItemIds, setImportedItemIds] = useState<Record<string, boolean>>({});

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    setGlobalError(null);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 4000);
  }, []);

  const handleApiError = useCallback(
    (err: unknown) => {
      if (err instanceof ChatAppNotConfiguredError) {
        setChatNotConfigured(err.message);
        setGlobalError(null);
        return;
      }
      if (err instanceof WorkspaceAuthError) {
        setNeedsReconnect(true);
        setGlobalError(err.message);
        if (err.status === 401) onTokenExpired();
        return;
      }
      setGlobalError(err instanceof Error ? err.message : 'Google Workspace request failed.');
    },
    [onTokenExpired],
  );

  const handleReconnect = async () => {
    setIsReconnecting(true);
    setGlobalError(null);
    try {
      await onRequestGoogleAccess();
      setNeedsReconnect(false);
      setChatNotConfigured(null);
      showNotice('Google Workspace connected for this session.');
    } catch (err: unknown) {
      setGlobalError(err instanceof Error ? err.message : 'Could not reconnect Google.');
    } finally {
      setIsReconnecting(false);
    }
  };

  const runConfirm = async () => {
    if (!confirmDialog) return;
    setConfirmBusy(true);
    try {
      await confirmDialog.onConfirm();
      setConfirmDialog(null);
    } catch (err: unknown) {
      handleApiError(err);
      setConfirmDialog(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const loadCalendar = useCallback(async () => {
    if (!accessToken) return;
    setCalLoading(true);
    setGlobalError(null);
    try {
      const list = await listCalendarEvents(accessToken);
      setEvents(list);
      setNeedsReconnect(false);
    } catch (err: unknown) {
      handleApiError(err);
    } finally {
      setCalLoading(false);
    }
  }, [accessToken, handleApiError]);

  const loadTasksForList = useCallback(
    async (listId: string) => {
      if (!accessToken || !listId) return;
      setTasksLoading(true);
      setGlobalError(null);
      try {
        const items = await listTasks(accessToken, listId);
        setTasks(items);
        setNeedsReconnect(false);
      } catch (err: unknown) {
        handleApiError(err);
      } finally {
        setTasksLoading(false);
      }
    },
    [accessToken, handleApiError],
  );

  const loadTaskListsAndItems = useCallback(async () => {
    if (!accessToken) return;
    setTasksLoading(true);
    setGlobalError(null);
    try {
      const lists = await listTaskLists(accessToken);
      setTaskLists(lists);
      const nextId = lists.some((l) => l.id === selectedListId)
        ? selectedListId
        : (lists[0]?.id ?? '');
      setSelectedListId(nextId);
      if (nextId) {
        const items = await listTasks(accessToken, nextId);
        setTasks(items);
      } else {
        setTasks([]);
      }
      setNeedsReconnect(false);
    } catch (err: unknown) {
      handleApiError(err);
    } finally {
      setTasksLoading(false);
    }
  }, [accessToken, selectedListId, handleApiError]);

  const loadChatSpaces = useCallback(async () => {
    if (!accessToken) return;
    setChatLoading(true);
    setGlobalError(null);
    setChatNotConfigured(null);
    try {
      const spaces = await listChatSpaces(accessToken);
      setChatSpaces(spaces);
      const nextSpace = spaces.some((s) => s.name === selectedSpace)
        ? selectedSpace
        : (spaces[0]?.name ?? '');
      setSelectedSpace(nextSpace);
      if (nextSpace) {
        const msgs = await listChatMessages(accessToken, nextSpace);
        setChatMessages(msgs);
      } else {
        setChatMessages([]);
      }
      setNeedsReconnect(false);
    } catch (err: unknown) {
      handleApiError(err);
    } finally {
      setChatLoading(false);
    }
  }, [accessToken, selectedSpace, handleApiError]);

  const loadForms = useCallback(async () => {
    if (!accessToken) return;
    setFormsLoading(true);
    setGlobalError(null);
    try {
      const list = await listDriveForms(accessToken);
      setDriveForms(list);
      setNeedsReconnect(false);
    } catch (err: unknown) {
      handleApiError(err);
    } finally {
      setFormsLoading(false);
    }
  }, [accessToken, handleApiError]);

  const loadCourseContent = useCallback(
    async (courseId: string) => {
      if (!accessToken || !courseId) return;
      setClassroomLoading(true);
      setGlobalError(null);
      try {
        const [work, materials, announcements] = await Promise.allSettled([
          listClassroomCourseWork(accessToken, courseId),
          listClassroomMaterials(accessToken, courseId),
          listClassroomAnnouncements(accessToken, courseId),
        ]);
        const combined: ClassroomItem[] = [];
        if (work.status === 'fulfilled') combined.push(...work.value);
        if (materials.status === 'fulfilled') combined.push(...materials.value);
        if (announcements.status === 'fulfilled') combined.push(...announcements.value);
        combined.sort((a, b) => (b.updateTime ?? '').localeCompare(a.updateTime ?? ''));
        setClassroomItems(combined);
        const firstRejected = [work, materials, announcements].find(
          (r) => r.status === 'rejected',
        ) as PromiseRejectedResult | undefined;
        if (combined.length === 0 && firstRejected) {
          handleApiError(firstRejected.reason);
        }
      } finally {
        setClassroomLoading(false);
      }
    },
    [accessToken, handleApiError],
  );

  const loadClassroom = useCallback(async () => {
    if (!accessToken) return;
    setClassroomLoading(true);
    setGlobalError(null);
    try {
      const list = await listClassroomCourses(accessToken);
      setCourses(list);
      const nextId = list.some((c) => c.id === selectedCourseId)
        ? selectedCourseId
        : (list[0]?.id ?? '');
      setSelectedCourseId(nextId);
      setNeedsReconnect(false);
      if (nextId) {
        await loadCourseContent(nextId);
      } else {
        setClassroomItems([]);
      }
    } catch (err: unknown) {
      handleApiError(err);
    } finally {
      setClassroomLoading(false);
    }
  }, [accessToken, selectedCourseId, loadCourseContent, handleApiError]);

  useEffect(() => {
    if (!accessToken) return;
    if (activeTab === 'calendar' && events.length === 0 && !calLoading) {
      void loadCalendar();
    } else if (activeTab === 'tasks' && taskLists.length === 0 && !tasksLoading) {
      void loadTaskListsAndItems();
    } else if (activeTab === 'forms' && driveForms.length === 0 && !formsLoading) {
      void loadForms();
    } else if (activeTab === 'classroom' && courses.length === 0 && !classroomLoading) {
      void loadClassroom();
    }
    // Intentionally load on tab switch only; manual refresh re-fetches anytime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, accessToken]);

  const handleSelectGroupForEvent = (groupId: string) => {
    setCalGroupId(groupId);
    const group = groups.find((g) => g.id === groupId);
    if (group) {
      const emails = group.members.map((m) => m.email.trim()).filter(Boolean);
      setCalAttendees(emails.join(', '));
      if (!calSummary.trim()) {
        setCalSummary(`${group.name} study session`);
      }
    }
  };

  const handleCreateEventSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !calSummary.trim()) return;
    const attendees = calAttendees
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.includes('@'));
    const startIso = new Date(calRange.start).toISOString();
    const endIso = new Date(calRange.end).toISOString();
    setConfirmDialog({
      title: `Create calendar event "${calSummary.trim()}"?`,
      description:
        attendees.length > 0
          ? `This adds the event to your primary Google Calendar and invites ${attendees.length} attendee(s): ${attendees.join(', ')}.`
          : 'This adds the event to your primary Google Calendar.',
      confirmLabel: 'Create event',
      onConfirm: async () => {
        setCalBusy(true);
        try {
          const created = await createCalendarEvent(accessToken, {
            summary: calSummary,
            description: calDescription,
            location: calLocation,
            startIso,
            endIso,
            attendees,
          });
          setEvents((prev) =>
            [...prev, created].sort((a, b) => a.start.localeCompare(b.start)),
          );
          setCalSummary('');
          setCalDescription('');
          setCalLocation('');
          setCalGroupId('');
          setCalAttendees('');
          showNotice('Calendar event created.');
        } finally {
          setCalBusy(false);
        }
      },
    });
  };

  const handleDeleteEvent = (ev: CalendarEvent) => {
    if (!accessToken) return;
    setConfirmDialog({
      title: `Delete "${ev.summary}"?`,
      description:
        'This permanently deletes the event from your primary Google Calendar. This action cannot be undone.',
      confirmLabel: 'Delete event',
      destructive: true,
      onConfirm: async () => {
        await deleteCalendarEvent(accessToken, ev.id);
        setEvents((prev) => prev.filter((item) => item.id !== ev.id));
        showNotice('Calendar event deleted.');
      },
    });
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !selectedListId || !newTaskTitle.trim()) return;
    setTaskBusy(true);
    setGlobalError(null);
    try {
      const created = await createTask(accessToken, selectedListId, {
        title: newTaskTitle,
        notes: newTaskNotes,
        due: newTaskDue || undefined,
      });
      setTasks((prev) => [created, ...prev]);
      setNewTaskTitle('');
      setNewTaskNotes('');
      setNewTaskDue('');
      showNotice('Added task to Google Tasks.');
    } catch (err: unknown) {
      handleApiError(err);
    } finally {
      setTaskBusy(false);
    }
  };

  const handleToggleTask = async (task: GoogleTaskItem) => {
    if (!accessToken || !selectedListId) return;
    const nextStatus = task.status === 'completed' ? 'needsAction' : 'completed';
    try {
      const updated = await updateTaskStatus(accessToken, selectedListId, task.id, nextStatus);
      setTasks((prev) => prev.map((t) => (t.id === task.id ? updated : t)));
    } catch (err: unknown) {
      handleApiError(err);
    }
  };

  const handleDeleteTask = (task: GoogleTaskItem) => {
    if (!accessToken || !selectedListId) return;
    setConfirmDialog({
      title: `Delete task "${task.title}"?`,
      description:
        'This permanently deletes the task from your Google Tasks list. This action cannot be undone.',
      confirmLabel: 'Delete task',
      destructive: true,
      onConfirm: async () => {
        await deleteTask(accessToken, selectedListId, task.id);
        setTasks((prev) => prev.filter((t) => t.id !== task.id));
        showNotice('Task deleted.');
      },
    });
  };

  const handleCreateMeet = async () => {
    if (!accessToken) return;
    setMeetBusy(true);
    setGlobalError(null);
    try {
      const space = await createMeetSpace(accessToken);
      setMeetSpaces((prev) => [space, ...prev]);
      showNotice('Google Meet room created.');
    } catch (err: unknown) {
      handleApiError(err);
    } finally {
      setMeetBusy(false);
    }
  };

  const handleCopyText = async (text: string, tag: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMeetCode(tag);
      window.setTimeout(() => setCopiedMeetCode((prev) => (prev === tag ? null : prev)), 2000);
    } catch {
      setGlobalError('Could not copy to clipboard.');
    }
  };

  const handleSendChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !selectedSpace || !chatDraft.trim()) return;
    const spaceLabel =
      chatSpaces.find((s) => s.name === selectedSpace)?.displayName ?? selectedSpace;
    const text = chatDraft.trim();
    setConfirmDialog({
      title: `Send message to ${spaceLabel}?`,
      description: `This posts "${text.slice(0, 120)}${text.length > 120 ? '…' : ''}" to Google Chat as your account.`,
      confirmLabel: 'Send message',
      onConfirm: async () => {
        setChatBusy(true);
        try {
          const msg = await sendChatMessage(accessToken, selectedSpace, text);
          setChatMessages((prev) => [...prev, msg]);
          setChatDraft('');
          showNotice('Message sent to Google Chat.');
        } finally {
          setChatBusy(false);
        }
      },
    });
  };

  const handleCreateForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !newFormTitle.trim()) return;
    setFormBusy(true);
    setGlobalError(null);
    try {
      const created = await createGoogleForm(accessToken, newFormTitle);
      setSelectedForm(created);
      setFormResponses([]);
      setDriveForms((prev) => [
        {
          id: created.formId,
          name: created.title,
          webViewLink: created.responderUri,
          modifiedTime: new Date().toISOString(),
        },
        ...prev,
      ]);
      setNewFormTitle('');
      showNotice('Google Form created.');
    } catch (err: unknown) {
      handleApiError(err);
    } finally {
      setFormBusy(false);
    }
  };

  const handleInspectForm = async (formId: string) => {
    if (!accessToken) return;
    setFormBusy(true);
    setGlobalError(null);
    try {
      const [details, responses] = await Promise.all([
        getGoogleForm(accessToken, formId),
        listFormResponses(accessToken, formId),
      ]);
      setSelectedForm(details);
      setFormResponses(responses);
    } catch (err: unknown) {
      handleApiError(err);
    } finally {
      setFormBusy(false);
    }
  };

  const handleImportClassroomItem = (courseName: string, item: ClassroomItem) => {
    const formatted = formatClassroomItemAsNote(courseName, item);
    const err = onAddDocument(formatted.title, formatted.filename, 'md', formatted.text);
    if (err) {
      setGlobalError(err);
      return;
    }
    setImportedItemIds((prev) => ({ ...prev, [item.id]: true }));
    showNotice(`Imported "${item.title}" into Notes.`);
  };

  const selectedCourseName =
    courses.find((c) => c.id === selectedCourseId)?.name ?? 'Course';

  return (
    <div className="mx-auto max-w-[1360px] space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            Google Workspace
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-secondary">
            Connect Calendar, Tasks, Meet, Chat, Forms, and Classroom directly from your browser
            using your personal Google account—zero shared database, zero extra API cost.
          </p>
        </div>
        {(!accessToken || needsReconnect) && (
          <button
            type="button"
            onClick={() => void handleReconnect()}
            disabled={isReconnecting}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-spruce/40 bg-spruce px-4 text-sm font-semibold text-white transition-colors hover:bg-spruce-hover disabled:opacity-60"
          >
            {isReconnecting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{accessToken ? 'Reconnect Google' : 'Connect Google Workspace'}</span>
          </button>
        )}
      </div>

      {/* Sub-navigation */}
      <div
        role="tablist"
        aria-label="Google Workspace services"
        className="flex flex-wrap items-center gap-2"
      >
        {SERVICE_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setActiveTab(tab.id);
                setGlobalError(null);
              }}
              className={`thick-glass-btn inline-flex h-9 items-center gap-2 rounded-xl px-3.5 text-sm font-semibold transition-colors ${
                active ? 'thick-glass-btn-active' : 'text-ink-secondary hover:text-ink'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Status banners */}
      {notice && (
        <div
          role="status"
          className="rounded-xl border border-spruce/30 bg-spruce/10 px-4 py-2.5 text-xs font-medium text-spruce"
        >
          {notice}
        </div>
      )}

      {globalError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-50 px-4 py-3 text-xs text-amber-950 dark:bg-amber-950/40 dark:text-amber-100"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span className="leading-relaxed">{globalError}</span>
          </div>
          {needsReconnect && (
            <button
              type="button"
              onClick={() => void handleReconnect()}
              disabled={isReconnecting}
              className="shrink-0 rounded-lg border border-amber-600/30 bg-white/80 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-white dark:bg-amber-900/50 dark:text-amber-100"
            >
              Reconnect Google
            </button>
          )}
        </div>
      )}

      {/* Missing token gate */}
      {!accessToken ? (
        <section className="rounded-2xl border border-line bg-surface p-8 text-center">
          <p className="font-display text-lg font-semibold text-ink">
            Reconnect Google to use {SERVICE_TABS.find((t) => t.id === activeTab)?.label}
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm text-ink-secondary">
            Your Google session token stays only in browser memory and refreshes when you reconnect.
          </p>
          <button
            type="button"
            onClick={() => void handleReconnect()}
            disabled={isReconnecting}
            className="mt-5 inline-flex h-10 items-center gap-2 rounded-xl bg-spruce px-5 text-sm font-semibold text-white transition-colors hover:bg-spruce-hover disabled:opacity-60"
          >
            {isReconnecting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Reconnect Google
          </button>
        </section>
      ) : (
        <>
          {/* CALENDAR */}
          {activeTab === 'calendar' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <form
                onSubmit={handleCreateEventSubmit}
                className="space-y-4 rounded-2xl border border-line bg-surface p-5 lg:col-span-5"
              >
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-ink">
                    Schedule study event
                  </h2>
                  <button
                    type="button"
                    onClick={() => void loadCalendar()}
                    disabled={calLoading}
                    className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink-secondary hover:text-ink"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${calLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                    Refresh
                  </button>
                </div>

                {groups.length > 0 && (
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-ink-secondary">
                      Invite a study group (optional)
                    </span>
                    <select
                      value={calGroupId}
                      onChange={(e) => handleSelectGroupForEvent(e.target.value)}
                      className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-spruce focus:outline-none"
                    >
                      <option value="">Choose a group...</option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} ({g.members.length} members)
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-ink-secondary">Title</span>
                  <input
                    required
                    type="text"
                    value={calSummary}
                    onChange={(e) => setCalSummary(e.target.value)}
                    placeholder="Biology midterm review"
                    className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-spruce focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-ink-secondary">Starts</span>
                    <input
                      required
                      type="datetime-local"
                      value={calRange.start}
                      onChange={(e) => setCalRange((r) => ({ ...r, start: e.target.value }))}
                      className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-spruce focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-ink-secondary">Ends</span>
                    <input
                      required
                      type="datetime-local"
                      value={calRange.end}
                      onChange={(e) => setCalRange((r) => ({ ...r, end: e.target.value }))}
                      className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-spruce focus:outline-none"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-ink-secondary">
                    Attendee emails (comma-separated, optional)
                  </span>
                  <input
                    type="text"
                    value={calAttendees}
                    onChange={(e) => setCalAttendees(e.target.value)}
                    placeholder="alice@example.com, bob@example.com"
                    className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-spruce focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-ink-secondary">
                    Location or Meet link (optional)
                  </span>
                  <input
                    type="text"
                    value={calLocation}
                    onChange={(e) => setCalLocation(e.target.value)}
                    placeholder="Library room 204 or Google Meet URL"
                    className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-spruce focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-ink-secondary">
                    Agenda / notes (optional)
                  </span>
                  <textarea
                    rows={2}
                    value={calDescription}
                    onChange={(e) => setCalDescription(e.target.value)}
                    placeholder="Chapters 4–6 practice questions"
                    className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-spruce focus:outline-none"
                  />
                </label>

                <button
                  type="submit"
                  disabled={calBusy || !calSummary.trim()}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-spruce px-4 text-sm font-semibold text-white transition-colors hover:bg-spruce-hover disabled:opacity-60"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add to Google Calendar</span>
                </button>
              </form>

              <section className="space-y-3 rounded-2xl border border-line bg-surface p-5 lg:col-span-7">
                <h2 className="font-display text-base font-semibold text-ink">
                  Upcoming events
                </h2>
                {calLoading ? (
                  <div className="flex items-center gap-2 py-8 text-sm text-ink-muted">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Loading events from Google Calendar...
                  </div>
                ) : events.length === 0 ? (
                  <p className="py-8 text-sm text-ink-muted">
                    No upcoming events found on your primary Google Calendar.
                  </p>
                ) : (
                  <ul className="divide-y divide-line">
                    {events.map((ev) => (
                      <li key={ev.id} className="flex items-start justify-between gap-4 py-3.5">
                        <div className="min-w-0 space-y-1">
                          <p className="text-sm font-semibold text-ink">{ev.summary}</p>
                          <p className="text-xs text-ink-secondary">
                            {formatDateTime(ev.start)}
                            {ev.end ? ` → ${formatDateTime(ev.end)}` : ''}
                          </p>
                          {ev.location && (
                            <p className="text-xs text-ink-muted">{ev.location}</p>
                          )}
                          {ev.attendees.length > 0 && (
                            <p className="text-xs text-ink-muted">
                              Attendees: {ev.attendees.join(', ')}
                            </p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {ev.htmlLink && (
                            <a
                              href={ev.htmlLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line text-ink-secondary hover:text-ink"
                              title="Open in Google Calendar"
                              aria-label={`Open ${ev.summary} in Google Calendar`}
                            >
                              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteEvent(ev)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line text-ink-muted hover:border-red-400 hover:text-red-600"
                            title="Delete event"
                            aria-label={`Delete ${ev.summary}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}

          {/* TASKS */}
          {activeTab === 'tasks' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-4 rounded-2xl border border-line bg-surface p-5 lg:col-span-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-ink">Task lists</h2>
                  <button
                    type="button"
                    onClick={() => void loadTaskListsAndItems()}
                    disabled={tasksLoading}
                    className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink-secondary hover:text-ink"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${tasksLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                    Refresh
                  </button>
                </div>

                {taskLists.length > 0 && (
                  <select
                    value={selectedListId}
                    onChange={(e) => {
                      setSelectedListId(e.target.value);
                      void loadTasksForList(e.target.value);
                    }}
                    className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-spruce focus:outline-none"
                  >
                    {taskLists.map((list) => (
                      <option key={list.id} value={list.id}>
                        {list.title}
                      </option>
                    ))}
                  </select>
                )}

                <form onSubmit={handleAddTask} className="space-y-3 border-t border-line pt-4">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-ink-secondary">New task</span>
                    <input
                      required
                      type="text"
                      value={newTaskTitle}
                      onChange={(e) => setNewTaskTitle(e.target.value)}
                      placeholder="Review chapter 5 flashcards"
                      className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-spruce focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-ink-secondary">
                      Due date (optional)
                    </span>
                    <input
                      type="date"
                      value={newTaskDue}
                      onChange={(e) => setNewTaskDue(e.target.value)}
                      className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-spruce focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-ink-secondary">
                      Notes (optional)
                    </span>
                    <textarea
                      rows={2}
                      value={newTaskNotes}
                      onChange={(e) => setNewTaskNotes(e.target.value)}
                      className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-spruce focus:outline-none"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={taskBusy || !selectedListId || !newTaskTitle.trim()}
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-spruce px-4 text-sm font-semibold text-white hover:bg-spruce-hover disabled:opacity-60"
                  >
                    {taskBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>Add task</span>
                  </button>
                </form>
              </div>

              <section className="space-y-3 rounded-2xl border border-line bg-surface p-5 lg:col-span-7">
                <h2 className="font-display text-base font-semibold text-ink">
                  {taskLists.find((l) => l.id === selectedListId)?.title ?? 'Tasks'}
                </h2>
                {tasksLoading ? (
                  <div className="flex items-center gap-2 py-8 text-sm text-ink-muted">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Loading Google Tasks...
                  </div>
                ) : tasks.length === 0 ? (
                  <p className="py-8 text-sm text-ink-muted">No tasks in this list yet.</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {tasks.map((task) => {
                      const done = task.status === 'completed';
                      return (
                        <li key={task.id} className="flex items-start justify-between gap-3 py-3">
                          <button
                            type="button"
                            onClick={() => void handleToggleTask(task)}
                            className="flex min-w-0 flex-1 items-start gap-3 text-left"
                          >
                            {done ? (
                              <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-spruce" aria-hidden="true" />
                            ) : (
                              <Square className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                            )}
                            <div className="min-w-0">
                              <p
                                className={`text-sm font-medium ${
                                  done ? 'text-ink-muted line-through' : 'text-ink'
                                }`}
                              >
                                {task.title}
                              </p>
                              {task.due && (
                                <p className="text-xs text-ink-muted">
                                  Due {formatDateTime(task.due)}
                                </p>
                              )}
                              {task.notes && (
                                <p className="mt-0.5 text-xs text-ink-secondary">{task.notes}</p>
                              )}
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTask(task)}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line text-ink-muted hover:border-red-400 hover:text-red-600"
                            aria-label={`Delete ${task.title}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          )}

          {/* MEET */}
          {activeTab === 'meet' && (
            <section className="space-y-5 rounded-2xl border border-line bg-surface p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-lg font-semibold text-ink">
                    Google Meet study rooms
                  </h2>
                  <p className="mt-1 text-sm text-ink-secondary">
                    Spin up an instant Google Meet link and copy it into a Calendar invite or study
                    group chat.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCreateMeet()}
                  disabled={meetBusy}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-spruce px-4 text-sm font-semibold text-white hover:bg-spruce-hover disabled:opacity-60"
                >
                  {meetBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Video className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>Create Meet room</span>
                </button>
              </div>

              {meetSpaces.length === 0 ? (
                <p className="rounded-xl border border-dashed border-line py-10 text-center text-sm text-ink-muted">
                  No rooms created in this session yet. Click &ldquo;Create Meet room&rdquo; to
                  generate a live Google Meet link.
                </p>
              ) : (
                <ul className="divide-y divide-line">
                  {meetSpaces.map((space) => (
                    <li
                      key={space.meetingCode || space.name}
                      className="flex flex-wrap items-center justify-between gap-4 py-4"
                    >
                      <div className="space-y-0.5">
                        <p className="text-sm font-semibold text-ink">
                          Code: {space.meetingCode || 'Ready'}
                        </p>
                        <p className="break-all text-xs text-ink-secondary">{space.meetingUri}</p>
                        <p className="text-xs text-ink-muted">
                          Created {formatDateTime(space.createdAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopyText(space.meetingUri, space.meetingCode)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-medium text-ink hover:bg-surface-subtle"
                        >
                          {copiedMeetCode === space.meetingCode ? (
                            <Check className="h-3.5 w-3.5 text-spruce" aria-hidden="true" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>{copiedMeetCode === space.meetingCode ? 'Copied' : 'Copy link'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCalLocation(space.meetingUri);
                            setActiveTab('calendar');
                            showNotice('Meet link placed in your Calendar event location.');
                          }}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-medium text-ink hover:bg-surface-subtle"
                        >
                          <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Use in Calendar</span>
                        </button>
                        {space.meetingUri && (
                          <a
                            href={space.meetingUri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-spruce px-3 text-xs font-semibold text-white hover:bg-spruce-hover"
                          >
                            <span>Join Meet</span>
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {/* CHAT */}
          {activeTab === 'chat' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-line bg-surface-subtle px-4 py-3 text-xs leading-relaxed text-ink-secondary">
                <strong className="font-semibold text-ink">Google Chat prerequisites:</strong>{' '}
                Google Chat API requires a Business or Enterprise Google Workspace account
                (personal <code className="font-mono">@gmail.com</code> accounts are not supported)
                and a one-time Chat app setup (name, avatar, description) in the{' '}
                <a
                  href={GOOGLE_CHAT_CONSOLE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-spruce underline underline-offset-2"
                >
                  Google Cloud Console Chat Configuration
                </a>
                .
              </div>

              {chatNotConfigured && (
                <div
                  role="alert"
                  className="rounded-xl border border-amber-500/40 bg-amber-50 p-4 text-xs text-amber-950 dark:bg-amber-950/40 dark:text-amber-100"
                >
                  <p className="font-semibold">Google Chat app is not configured yet</p>
                  <p className="mt-1 leading-relaxed">{chatNotConfigured}</p>
                  <a
                    href={GOOGLE_CHAT_CONSOLE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex items-center gap-1 font-semibold underline underline-offset-2"
                  >
                    Open Google Chat API Configuration
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
              )}

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <aside className="space-y-3 rounded-2xl border border-line bg-surface p-5 lg:col-span-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold text-ink">Spaces</h2>
                    <button
                      type="button"
                      onClick={() => void loadChatSpaces()}
                      disabled={chatLoading}
                      className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink-secondary hover:text-ink"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${chatLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                      Load
                    </button>
                  </div>
                  {chatSpaces.length === 0 ? (
                    <p className="py-6 text-xs text-ink-muted">
                      Click Load to fetch spaces for your Workspace account.
                    </p>
                  ) : (
                    <ul className="space-y-1">
                      {chatSpaces.map((space) => (
                        <li key={space.name}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedSpace(space.name);
                              void (async () => {
                                setChatLoading(true);
                                try {
                                  const msgs = await listChatMessages(accessToken, space.name);
                                  setChatMessages(msgs);
                                } catch (err: unknown) {
                                  handleApiError(err);
                                } finally {
                                  setChatLoading(false);
                                }
                              })();
                            }}
                            className={`w-full rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                              selectedSpace === space.name
                                ? 'bg-spruce/10 font-semibold text-spruce'
                                : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                            }`}
                          >
                            {space.displayName}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </aside>

                <section className="flex flex-col rounded-2xl border border-line bg-surface p-5 lg:col-span-8">
                  <h2 className="font-display text-base font-semibold text-ink">
                    {chatSpaces.find((s) => s.name === selectedSpace)?.displayName ?? 'Messages'}
                  </h2>
                  <div className="my-4 min-h-[180px] flex-1 space-y-3">
                    {chatLoading ? (
                      <div className="flex items-center gap-2 py-8 text-sm text-ink-muted">
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Loading Chat messages...
                      </div>
                    ) : chatMessages.length === 0 ? (
                      <p className="py-8 text-sm text-ink-muted">
                        No messages loaded yet.
                      </p>
                    ) : (
                      chatMessages.map((msg) => (
                        <div key={msg.name} className="rounded-xl bg-surface-subtle px-3.5 py-2.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-ink">{msg.senderName}</span>
                            <span className="text-ink-muted">{formatDateTime(msg.createTime)}</span>
                          </div>
                          <p className="mt-1 whitespace-pre-wrap text-sm text-ink-secondary">
                            {msg.text}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                  <form onSubmit={handleSendChatSubmit} className="flex gap-2 border-t border-line pt-3">
                    <input
                      type="text"
                      value={chatDraft}
                      onChange={(e) => setChatDraft(e.target.value)}
                      disabled={!selectedSpace || chatBusy}
                      placeholder={selectedSpace ? 'Write a message...' : 'Select a space first'}
                      className="flex-1 rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-spruce focus:outline-none disabled:opacity-60"
                    />
                    <button
                      type="submit"
                      disabled={!selectedSpace || !chatDraft.trim() || chatBusy}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-spruce px-4 text-sm font-semibold text-white hover:bg-spruce-hover disabled:opacity-60"
                    >
                      <Send className="h-4 w-4" aria-hidden="true" />
                      <span>Send</span>
                    </button>
                  </form>
                </section>
              </div>
            </div>
          )}

          {/* FORMS */}
          {activeTab === 'forms' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-4 rounded-2xl border border-line bg-surface p-5 lg:col-span-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-ink">Google Forms</h2>
                  <button
                    type="button"
                    onClick={() => void loadForms()}
                    disabled={formsLoading}
                    className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink-secondary hover:text-ink"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${formsLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                    Refresh
                  </button>
                </div>

                <form onSubmit={handleCreateForm} className="flex gap-2">
                  <input
                    required
                    type="text"
                    value={newFormTitle}
                    onChange={(e) => setNewFormTitle(e.target.value)}
                    placeholder="New quiz or study survey title"
                    className="flex-1 rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-spruce focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={formBusy || !newFormTitle.trim()}
                    className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-spruce px-3.5 text-xs font-semibold text-white hover:bg-spruce-hover disabled:opacity-60"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Create</span>
                  </button>
                </form>

                {formsLoading ? (
                  <div className="flex items-center gap-2 py-6 text-sm text-ink-muted">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Loading your forms...
                  </div>
                ) : driveForms.length === 0 ? (
                  <p className="py-6 text-sm text-ink-muted">
                    No Google Forms found in your Drive yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-line">
                    {driveForms.map((f) => (
                      <li key={f.id} className="flex items-center justify-between gap-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => void handleInspectForm(f.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate text-sm font-medium text-ink hover:text-spruce">
                            {f.name}
                          </p>
                          <p className="text-xs text-ink-muted">
                            Updated {formatDateTime(f.modifiedTime)}
                          </p>
                        </button>
                        {f.webViewLink && (
                          <a
                            href={f.webViewLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line text-ink-secondary hover:text-ink"
                            aria-label={`Open ${f.name}`}
                          >
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <section className="space-y-4 rounded-2xl border border-line bg-surface p-5 lg:col-span-7">
                {formBusy ? (
                  <div className="flex items-center gap-2 py-10 text-sm text-ink-muted">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Loading form details and responses...
                  </div>
                ) : !selectedForm ? (
                  <p className="py-10 text-sm text-ink-muted">
                    Select a form on the left or create a new one to inspect responses.
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
                      <div>
                        <h2 className="font-display text-lg font-semibold text-ink">
                          {selectedForm.title}
                        </h2>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          {selectedForm.questionCount} question(s) · {formResponses.length} response(s)
                        </p>
                      </div>
                      {selectedForm.responderUri && (
                        <a
                          href={selectedForm.responderUri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-medium text-ink hover:bg-surface-subtle"
                        >
                          <span>Open form</span>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      )}
                    </div>

                    {formResponses.length === 0 ? (
                      <p className="py-6 text-sm text-ink-muted">No responses submitted yet.</p>
                    ) : (
                      <ul className="divide-y divide-line">
                        {formResponses.map((resp) => (
                          <li key={resp.responseId} className="py-3">
                            <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                              <span>{resp.answersCount} answer(s)</span>
                              <span>{formatDateTime(resp.lastSubmittedTime)}</span>
                            </div>
                            <p className="mt-1 text-sm text-ink">{resp.previewText}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </section>
            </div>
          )}

          {/* CLASSROOM */}
          {activeTab === 'classroom' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <aside className="space-y-3 rounded-2xl border border-line bg-surface p-5 lg:col-span-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-ink">Active courses</h2>
                  <button
                    type="button"
                    onClick={() => void loadClassroom()}
                    disabled={classroomLoading}
                    className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink-secondary hover:text-ink"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${classroomLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                    Refresh
                  </button>
                </div>

                {classroomLoading && courses.length === 0 ? (
                  <div className="flex items-center gap-2 py-6 text-sm text-ink-muted">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Loading Classroom courses...
                  </div>
                ) : courses.length === 0 ? (
                  <p className="py-6 text-sm text-ink-muted">
                    No active Google Classroom courses found for this account.
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {courses.map((course) => (
                      <li key={course.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCourseId(course.id);
                            void loadCourseContent(course.id);
                          }}
                          className={`w-full rounded-lg px-3 py-2 text-left transition-colors ${
                            selectedCourseId === course.id
                              ? 'bg-spruce/10 text-spruce'
                              : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                          }`}
                        >
                          <p className="text-sm font-semibold">{course.name}</p>
                          {course.section && (
                            <p className="text-xs text-ink-muted">{course.section}</p>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </aside>

              <section className="space-y-3 rounded-2xl border border-line bg-surface p-5 lg:col-span-8">
                <h2 className="font-display text-base font-semibold text-ink">
                  {selectedCourseId ? `${selectedCourseName} stream` : 'Course stream'}
                </h2>
                {classroomLoading ? (
                  <div className="flex items-center gap-2 py-8 text-sm text-ink-muted">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Loading assignments, materials, and announcements...
                  </div>
                ) : classroomItems.length === 0 ? (
                  <p className="py-8 text-sm text-ink-muted">
                    No assignments, materials, or announcements found for this course.
                  </p>
                ) : (
                  <ul className="divide-y divide-line">
                    {classroomItems.map((item) => {
                      const imported = Boolean(importedItemIds[item.id]);
                      return (
                        <li key={`${item.kind}-${item.id}`} className="flex flex-wrap items-start justify-between gap-4 py-4">
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                              {item.kind}
                              {item.dueLabel ? ` · Due ${item.dueLabel}` : ''}
                            </p>
                            <p className="text-sm font-semibold text-ink">{item.title}</p>
                            {item.text && (
                              <p className="line-clamp-3 text-xs leading-relaxed text-ink-secondary">
                                {item.text}
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleImportClassroomItem(selectedCourseName, item)}
                              disabled={imported}
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-2.5 text-xs font-medium text-ink hover:bg-surface-subtle disabled:opacity-60"
                            >
                              {imported ? (
                                <Check className="h-3.5 w-3.5 text-spruce" aria-hidden="true" />
                              ) : (
                                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              <span>{imported ? 'Imported' : 'Import to Notes'}</span>
                            </button>
                            {item.alternateLink && (
                              <a
                                href={item.alternateLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line text-ink-secondary hover:text-ink"
                                aria-label={`Open ${item.title} in Classroom`}
                              >
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                              </a>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          )}
        </>
      )}

      {/* Explicit confirmation dialog for destructive / mutating Workspace actions */}
      {confirmDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="workspace-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-line bg-surface p-6 shadow-2xl">
            <h3 id="workspace-confirm-title" className="font-display text-lg font-semibold text-ink">
              {confirmDialog.title}
            </h3>
            <p className="text-sm leading-relaxed text-ink-secondary">
              {confirmDialog.description}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmDialog(null)}
                className="inline-flex h-9 items-center rounded-lg border border-line px-4 text-xs font-medium text-ink-secondary hover:text-ink disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => void runConfirm()}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-xs font-semibold text-white disabled:opacity-60 ${
                  confirmDialog.destructive
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-spruce hover:bg-spruce-hover'
                }`}
              >
                {confirmBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                <span>{confirmDialog.confirmLabel}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
