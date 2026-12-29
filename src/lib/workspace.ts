import firebaseConfig from '../../firebase-applet-config.json';

export const WORKSPACE_PROJECT_ID = firebaseConfig.projectId || 'gen-lang-client-0099308067';

export const GOOGLE_CHAT_CONSOLE_URL = `https://console.cloud.google.com/apis/api/chat.googleapis.com/hangouts-chat?project=${encodeURIComponent(WORKSPACE_PROJECT_ID)}`;

export class WorkspaceAuthError extends Error {
  status: number;
  service: string;

  constructor(service: string, status: number, message?: string) {
    super(
      message ??
        (status === 403
          ? `${service} permission is not active for this session. Click Reconnect Google to allow access.`
          : `Your Google session expired. Click Reconnect Google to access ${service}.`),
    );
    this.name = 'WorkspaceAuthError';
    this.status = status;
    this.service = service;
  }
}

export class ChatAppNotConfiguredError extends Error {
  consoleUrl: string;

  constructor(message?: string) {
    super(
      message ||
        'Google Chat app not found. To create a Chat app, turn on the Chat API and configure the app in the Google Cloud console.',
    );
    this.name = 'ChatAppNotConfiguredError';
    this.consoleUrl = GOOGLE_CHAT_CONSOLE_URL;
  }
}

async function readErrorMessage(res: Response): Promise<string> {
  try {
    const text = await res.text();
    if (!text) return '';
    try {
      const json = JSON.parse(text) as { error?: { message?: string } | string };
      if (typeof json.error === 'string') return json.error;
      if (json.error?.message) return json.error.message;
    } catch {
      return text.slice(0, 240);
    }
    return text.slice(0, 240);
  } catch {
    return '';
  }
}

async function assertWorkspaceOk(
  res: Response,
  service: string,
  action: string,
): Promise<void> {
  if (res.status === 401 || res.status === 403) {
    const detail = await readErrorMessage(res);
    if (service === 'Google Chat' && res.status === 403) {
      throw new WorkspaceAuthError(
        service,
        res.status,
        detail ||
          'Google Chat access requires a Business or Enterprise Google Workspace account and active Chat permission. Click Reconnect Google if you use a Workspace account.',
      );
    }
    throw new WorkspaceAuthError(
      service,
      res.status,
      res.status === 403
        ? detail
          ? `${service} access denied: ${detail}. Click Reconnect Google to grant permission.`
          : `${service} permission is not active for this session. Click Reconnect Google to allow access.`
        : `Your Google session expired. Click Reconnect Google to access ${service}.`,
    );
  }
  if (!res.ok) {
    const detail = await readErrorMessage(res);
    if (
      service === 'Google Chat' &&
      res.status === 404 &&
      /chat app not found|hangouts-chat|create a chat app/i.test(detail)
    ) {
      throw new ChatAppNotConfiguredError(detail);
    }
    throw new Error(
      detail
        ? `${service} ${action} failed: ${detail}`
        : `${service} ${action} failed (HTTP ${res.status}).`,
    );
  }
}

// ---------------------------------------------------------------------------
// Google Calendar
// ---------------------------------------------------------------------------

export interface CalendarEvent {
  id: string;
  summary: string;
  description?: string;
  location?: string;
  start: string;
  end: string;
  htmlLink?: string;
  hangoutLink?: string;
  attendees: string[];
}

interface RawCalendarEvent {
  id?: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  hangoutLink?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: Array<{ email?: string }>;
}

export async function listCalendarEvents(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<CalendarEvent[]> {
  const timeMin = new Date().toISOString();
  const params = new URLSearchParams({
    singleEvents: 'true',
    orderBy: 'startTime',
    timeMin,
    maxResults: '25',
  });
  const res = await fetchFn(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  await assertWorkspaceOk(res, 'Google Calendar', 'list events');

  const data = (await res.json()) as { items?: RawCalendarEvent[] };
  return (data.items ?? [])
    .filter((item) => Boolean(item.id))
    .map((item) => ({
      id: item.id!,
      summary: item.summary?.trim() || '(Untitled event)',
      description: item.description?.trim() || undefined,
      location: item.location?.trim() || undefined,
      start: item.start?.dateTime || item.start?.date || '',
      end: item.end?.dateTime || item.end?.date || '',
      htmlLink: item.htmlLink,
      hangoutLink: item.hangoutLink,
      attendees: (item.attendees ?? []).map((a) => a.email ?? '').filter(Boolean),
    }));
}

export async function createCalendarEvent(
  accessToken: string,
  input: {
    summary: string;
    description?: string;
    startIso: string;
    endIso: string;
    attendees?: string[];
    location?: string;
  },
  fetchFn: typeof fetch = fetch,
): Promise<CalendarEvent> {
  const body: Record<string, unknown> = {
    summary: input.summary.trim(),
    start: { dateTime: input.startIso },
    end: { dateTime: input.endIso },
  };
  if (input.description?.trim()) body.description = input.description.trim();
  if (input.location?.trim()) body.location = input.location.trim();
  const validEmails = (input.attendees ?? [])
    .map((e) => e.trim())
    .filter((e) => e.includes('@'));
  if (validEmails.length > 0) {
    body.attendees = validEmails.map((email) => ({ email }));
  }

  const res = await fetchFn(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
  );
  await assertWorkspaceOk(res, 'Google Calendar', 'create event');
  const item = (await res.json()) as RawCalendarEvent;
  return {
    id: item.id ?? '',
    summary: item.summary?.trim() || input.summary.trim(),
    description: item.description?.trim() || undefined,
    location: item.location?.trim() || undefined,
    start: item.start?.dateTime || item.start?.date || input.startIso,
    end: item.end?.dateTime || item.end?.date || input.endIso,
    htmlLink: item.htmlLink,
    hangoutLink: item.hangoutLink,
    attendees: (item.attendees ?? []).map((a) => a.email ?? '').filter(Boolean),
  };
}

export async function deleteCalendarEvent(
  accessToken: string,
  eventId: string,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const safeId = encodeURIComponent(eventId.trim());
  const res = await fetchFn(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${safeId}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  await assertWorkspaceOk(res, 'Google Calendar', 'delete event');
}

// ---------------------------------------------------------------------------
// Google Tasks
// ---------------------------------------------------------------------------

export interface GoogleTaskList {
  id: string;
  title: string;
}

export interface GoogleTaskItem {
  id: string;
  title: string;
  notes?: string;
  due?: string;
  status: 'needsAction' | 'completed';
}

export async function listTaskLists(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<GoogleTaskList[]> {
  const res = await fetchFn(
    'https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=50',
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  await assertWorkspaceOk(res, 'Google Tasks', 'list task lists');
  const data = (await res.json()) as { items?: Array<{ id?: string; title?: string }> };
  return (data.items ?? [])
    .filter((l) => Boolean(l.id))
    .map((l) => ({ id: l.id!, title: l.title?.trim() || 'Tasks' }));
}

export async function listTasks(
  accessToken: string,
  taskListId: string,
  fetchFn: typeof fetch = fetch,
): Promise<GoogleTaskItem[]> {
  const safeListId = encodeURIComponent(taskListId.trim());
  const res = await fetchFn(
    `https://tasks.googleapis.com/tasks/v1/lists/${safeListId}/tasks?showCompleted=true&showHidden=false&maxResults=100`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  await assertWorkspaceOk(res, 'Google Tasks', 'list tasks');
  const data = (await res.json()) as {
    items?: Array<{ id?: string; title?: string; notes?: string; due?: string; status?: string }>;
  };
  return (data.items ?? [])
    .filter((t) => Boolean(t.id))
    .map((t) => ({
      id: t.id!,
      title: t.title?.trim() || '(Untitled task)',
      notes: t.notes?.trim() || undefined,
      due: t.due,
      status: t.status === 'completed' ? 'completed' : 'needsAction',
    }));
}

export async function createTask(
  accessToken: string,
  taskListId: string,
  input: { title: string; notes?: string; due?: string },
  fetchFn: typeof fetch = fetch,
): Promise<GoogleTaskItem> {
  const safeListId = encodeURIComponent(taskListId.trim());
  const body: Record<string, string> = { title: input.title.trim() };
  if (input.notes?.trim()) body.notes = input.notes.trim();
  if (input.due?.trim()) {
    body.due = input.due.includes('T') ? input.due : `${input.due}T23:59:59.000Z`;
  }
  const res = await fetchFn(
    `https://tasks.googleapis.com/tasks/v1/lists/${safeListId}/tasks`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
  );
  await assertWorkspaceOk(res, 'Google Tasks', 'create task');
  const t = (await res.json()) as {
    id?: string;
    title?: string;
    notes?: string;
    due?: string;
    status?: string;
  };
  return {
    id: t.id ?? '',
    title: t.title?.trim() || input.title.trim(),
    notes: t.notes?.trim() || undefined,
    due: t.due,
    status: t.status === 'completed' ? 'completed' : 'needsAction',
  };
}

export async function updateTaskStatus(
  accessToken: string,
  taskListId: string,
  taskId: string,
  status: 'needsAction' | 'completed',
  fetchFn: typeof fetch = fetch,
): Promise<GoogleTaskItem> {
  const safeListId = encodeURIComponent(taskListId.trim());
  const safeTaskId = encodeURIComponent(taskId.trim());
  const res = await fetchFn(
    `https://tasks.googleapis.com/tasks/v1/lists/${safeListId}/tasks/${safeTaskId}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status }),
    },
  );
  await assertWorkspaceOk(res, 'Google Tasks', 'update task');
  const t = (await res.json()) as {
    id?: string;
    title?: string;
    notes?: string;
    due?: string;
    status?: string;
  };
  return {
    id: t.id ?? taskId,
    title: t.title?.trim() || '(Untitled task)',
    notes: t.notes?.trim() || undefined,
    due: t.due,
    status: t.status === 'completed' ? 'completed' : 'needsAction',
  };
}

export async function deleteTask(
  accessToken: string,
  taskListId: string,
  taskId: string,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const safeListId = encodeURIComponent(taskListId.trim());
  const safeTaskId = encodeURIComponent(taskId.trim());
  const res = await fetchFn(
    `https://tasks.googleapis.com/tasks/v1/lists/${safeListId}/tasks/${safeTaskId}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  await assertWorkspaceOk(res, 'Google Tasks', 'delete task');
}

// ---------------------------------------------------------------------------
// Google Meet
// ---------------------------------------------------------------------------

export interface MeetSpace {
  name: string;
  meetingUri: string;
  meetingCode: string;
  createdAt: string;
}

export async function createMeetSpace(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<MeetSpace> {
  const res = await fetchFn('https://meet.googleapis.com/v2/spaces', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });
  await assertWorkspaceOk(res, 'Google Meet', 'create meeting space');
  const data = (await res.json()) as {
    name?: string;
    meetingUri?: string;
    meetingCode?: string;
  };
  return {
    name: data.name ?? '',
    meetingUri: data.meetingUri ?? '',
    meetingCode: data.meetingCode ?? '',
    createdAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Google Chat
// ---------------------------------------------------------------------------

export interface ChatSpace {
  name: string;
  displayName: string;
  spaceType?: string;
}

export interface ChatMessage {
  name: string;
  text: string;
  senderName: string;
  createTime?: string;
}

export async function listChatSpaces(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<ChatSpace[]> {
  const res = await fetchFn('https://chat.googleapis.com/v1/spaces?pageSize=50', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  await assertWorkspaceOk(res, 'Google Chat', 'list spaces');
  const data = (await res.json()) as {
    spaces?: Array<{ name?: string; displayName?: string; spaceType?: string }>;
  };
  return (data.spaces ?? [])
    .filter((s) => Boolean(s.name))
    .map((s) => ({
      name: s.name!,
      displayName: s.displayName?.trim() || s.name!,
      spaceType: s.spaceType,
    }));
}

export async function listChatMessages(
  accessToken: string,
  spaceName: string,
  fetchFn: typeof fetch = fetch,
): Promise<ChatMessage[]> {
  const cleanSpace = spaceName.trim().replace(/^\/+/, '');
  const res = await fetchFn(
    `https://chat.googleapis.com/v1/${cleanSpace}/messages?pageSize=30&orderBy=createTime%20desc`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  await assertWorkspaceOk(res, 'Google Chat', 'list messages');
  const data = (await res.json()) as {
    messages?: Array<{
      name?: string;
      text?: string;
      createTime?: string;
      sender?: { displayName?: string; name?: string };
    }>;
  };
  return (data.messages ?? [])
    .filter((m) => Boolean(m.name))
    .map((m) => ({
      name: m.name!,
      text: m.text ?? '',
      senderName: m.sender?.displayName?.trim() || m.sender?.name || 'Member',
      createTime: m.createTime,
    }))
    .reverse();
}

export async function sendChatMessage(
  accessToken: string,
  spaceName: string,
  text: string,
  fetchFn: typeof fetch = fetch,
): Promise<ChatMessage> {
  const cleanSpace = spaceName.trim().replace(/^\/+/, '');
  const res = await fetchFn(`https://chat.googleapis.com/v1/${cleanSpace}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ text: text.trim() }),
  });
  await assertWorkspaceOk(res, 'Google Chat', 'send message');
  const m = (await res.json()) as {
    name?: string;
    text?: string;
    createTime?: string;
    sender?: { displayName?: string; name?: string };
  };
  return {
    name: m.name ?? '',
    text: m.text ?? text.trim(),
    senderName: m.sender?.displayName?.trim() || 'You',
    createTime: m.createTime,
  };
}

// ---------------------------------------------------------------------------
// Google Forms
// ---------------------------------------------------------------------------

export interface DriveFormSummary {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface GoogleFormDetails {
  formId: string;
  title: string;
  description?: string;
  responderUri?: string;
  questionCount: number;
}

export interface GoogleFormResponseSummary {
  responseId: string;
  lastSubmittedTime?: string;
  answersCount: number;
  previewText: string;
}

export async function listDriveForms(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<DriveFormSummary[]> {
  const q = encodeURIComponent(
    "mimeType='application/vnd.google-apps.form' and trashed=false",
  );
  const fields = encodeURIComponent('files(id,name,modifiedTime,webViewLink)');
  const res = await fetchFn(
    `https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=30&orderBy=modifiedTime%20desc&fields=${fields}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  await assertWorkspaceOk(res, 'Google Forms', 'list forms');
  const data = (await res.json()) as { files?: DriveFormSummary[] };
  return (data.files ?? []).filter((f) => Boolean(f.id));
}

export async function createGoogleForm(
  accessToken: string,
  title: string,
  documentTitle?: string,
  fetchFn: typeof fetch = fetch,
): Promise<GoogleFormDetails> {
  const res = await fetchFn('https://forms.googleapis.com/v1/forms', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      info: {
        title: title.trim(),
        documentTitle: (documentTitle || title).trim(),
      },
    }),
  });
  await assertWorkspaceOk(res, 'Google Forms', 'create form');
  const data = (await res.json()) as {
    formId?: string;
    info?: { title?: string; description?: string };
    responderUri?: string;
    items?: unknown[];
  };
  return {
    formId: data.formId ?? '',
    title: data.info?.title || title.trim(),
    description: data.info?.description,
    responderUri: data.responderUri,
    questionCount: Array.isArray(data.items) ? data.items.length : 0,
  };
}

export async function getGoogleForm(
  accessToken: string,
  formId: string,
  fetchFn: typeof fetch = fetch,
): Promise<GoogleFormDetails> {
  const safeFormId = encodeURIComponent(formId.trim());
  const res = await fetchFn(`https://forms.googleapis.com/v1/forms/${safeFormId}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  await assertWorkspaceOk(res, 'Google Forms', 'fetch form');
  const data = (await res.json()) as {
    formId?: string;
    info?: { title?: string; description?: string };
    responderUri?: string;
    items?: Array<{ questionItem?: unknown; questionGroupItem?: unknown }>;
  };
  const questionCount = (data.items ?? []).filter(
    (item) => Boolean(item.questionItem || item.questionGroupItem),
  ).length;
  return {
    formId: data.formId ?? formId.trim(),
    title: data.info?.title || 'Untitled form',
    description: data.info?.description,
    responderUri: data.responderUri,
    questionCount,
  };
}

export async function listFormResponses(
  accessToken: string,
  formId: string,
  fetchFn: typeof fetch = fetch,
): Promise<GoogleFormResponseSummary[]> {
  const safeFormId = encodeURIComponent(formId.trim());
  const res = await fetchFn(
    `https://forms.googleapis.com/v1/forms/${safeFormId}/responses?pageSize=25`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  await assertWorkspaceOk(res, 'Google Forms', 'list responses');
  const data = (await res.json()) as {
    responses?: Array<{
      responseId?: string;
      lastSubmittedTime?: string;
      answers?: Record<
        string,
        { textAnswers?: { answers?: Array<{ value?: string }> } }
      >;
    }>;
  };
  return (data.responses ?? [])
    .filter((r) => Boolean(r.responseId))
    .map((r) => {
      const entries = Object.values(r.answers ?? {});
      const preview = entries
        .flatMap((a) => a.textAnswers?.answers ?? [])
        .map((a) => a.value?.trim() ?? '')
        .filter(Boolean)
        .slice(0, 3)
        .join(' · ');
      return {
        responseId: r.responseId!,
        lastSubmittedTime: r.lastSubmittedTime,
        answersCount: entries.length,
        previewText: preview || 'Response recorded',
      };
    });
}

// ---------------------------------------------------------------------------
// Google Classroom
// ---------------------------------------------------------------------------

export interface ClassroomCourse {
  id: string;
  name: string;
  section?: string;
  alternateLink?: string;
}

export interface ClassroomItem {
  id: string;
  kind: 'assignment' | 'material' | 'announcement';
  title: string;
  text: string;
  dueLabel?: string;
  alternateLink?: string;
  updateTime?: string;
}

export async function listClassroomCourses(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<ClassroomCourse[]> {
  const res = await fetchFn(
    'https://classroom.googleapis.com/v1/courses?courseStates=ACTIVE&pageSize=30',
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  await assertWorkspaceOk(res, 'Google Classroom', 'list courses');
  const data = (await res.json()) as { courses?: ClassroomCourse[] };
  return (data.courses ?? []).filter((c) => Boolean(c.id));
}

export async function listClassroomCourseWork(
  accessToken: string,
  courseId: string,
  fetchFn: typeof fetch = fetch,
): Promise<ClassroomItem[]> {
  const safeId = encodeURIComponent(courseId.trim());
  const res = await fetchFn(
    `https://classroom.googleapis.com/v1/courses/${safeId}/courseWork?pageSize=25`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  await assertWorkspaceOk(res, 'Google Classroom', 'list coursework');
  const data = (await res.json()) as {
    courseWork?: Array<{
      id?: string;
      title?: string;
      description?: string;
      alternateLink?: string;
      updateTime?: string;
      dueDate?: { year: number; month: number; day: number };
    }>;
  };
  return (data.courseWork ?? [])
    .filter((w) => Boolean(w.id))
    .map((w) => ({
      id: w.id!,
      kind: 'assignment' as const,
      title: w.title?.trim() || 'Assignment',
      text: w.description?.trim() || '',
      dueLabel: w.dueDate
        ? `${w.dueDate.year}-${String(w.dueDate.month).padStart(2, '0')}-${String(w.dueDate.day).padStart(2, '0')}`
        : undefined,
      alternateLink: w.alternateLink,
      updateTime: w.updateTime,
    }));
}

export async function listClassroomMaterials(
  accessToken: string,
  courseId: string,
  fetchFn: typeof fetch = fetch,
): Promise<ClassroomItem[]> {
  const safeId = encodeURIComponent(courseId.trim());
  const res = await fetchFn(
    `https://classroom.googleapis.com/v1/courses/${safeId}/courseWorkMaterials?pageSize=25`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  await assertWorkspaceOk(res, 'Google Classroom', 'list materials');
  const data = (await res.json()) as {
    courseWorkMaterial?: Array<{
      id?: string;
      title?: string;
      description?: string;
      alternateLink?: string;
      updateTime?: string;
    }>;
  };
  return (data.courseWorkMaterial ?? [])
    .filter((m) => Boolean(m.id))
    .map((m) => ({
      id: m.id!,
      kind: 'material' as const,
      title: m.title?.trim() || 'Material',
      text: m.description?.trim() || '',
      alternateLink: m.alternateLink,
      updateTime: m.updateTime,
    }));
}

export async function listClassroomAnnouncements(
  accessToken: string,
  courseId: string,
  fetchFn: typeof fetch = fetch,
): Promise<ClassroomItem[]> {
  const safeId = encodeURIComponent(courseId.trim());
  const res = await fetchFn(
    `https://classroom.googleapis.com/v1/courses/${safeId}/announcements?pageSize=25`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  await assertWorkspaceOk(res, 'Google Classroom', 'list announcements');
  const data = (await res.json()) as {
    announcements?: Array<{
      id?: string;
      text?: string;
      alternateLink?: string;
      updateTime?: string;
    }>;
  };
  return (data.announcements ?? [])
    .filter((a) => Boolean(a.id))
    .map((a) => ({
      id: a.id!,
      kind: 'announcement' as const,
      title: 'Class announcement',
      text: a.text?.trim() || '',
      alternateLink: a.alternateLink,
      updateTime: a.updateTime,
    }));
}

export function formatClassroomItemAsNote(
  courseName: string,
  item: ClassroomItem,
): { title: string; filename: string; text: string } {
  const label =
    item.kind === 'assignment'
      ? 'Assignment'
      : item.kind === 'material'
        ? 'Course Material'
        : 'Announcement';
  const title = `${courseName} — ${item.title}`.slice(0, 120);
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  const lines = [
    `# ${item.title}`,
    `Course: ${courseName}`,
    `Type: ${label}`,
    item.dueLabel ? `Due: ${item.dueLabel}` : '',
    item.alternateLink ? `Link: ${item.alternateLink}` : '',
    '',
    item.text || '(No additional description provided.)',
  ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''));
  return {
    title,
    filename: `${slug || 'classroom-note'}.md`,
    text: lines.join('\n'),
  };
}
