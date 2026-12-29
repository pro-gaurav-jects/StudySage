import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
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
} from './workspace';

describe('workspace API clients', () => {
  it('handles Google Calendar list, create, delete', async () => {
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        assert.equal(body.summary, 'Study Jam');
        assert.deepEqual(body.attendees, [{ email: 'ada@example.com' }]);
        return new Response(
          JSON.stringify({
            id: 'evt-new',
            summary: 'Study Jam',
            start: { dateTime: '2026-12-30T10:00:00.000Z' },
            end: { dateTime: '2026-12-30T11:00:00.000Z' },
            attendees: [{ email: 'ada@example.com' }],
          }),
          { status: 200 },
        );
      }
      if (init?.method === 'DELETE') {
        assert.ok(url.endsWith('/events/evt%2F1'));
        return new Response(null, { status: 204 });
      }
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'evt-1',
              summary: 'Biology review',
              start: { dateTime: '2026-12-30T09:00:00.000Z' },
              end: { dateTime: '2026-12-30T10:00:00.000Z' },
            },
          ],
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const events = await listCalendarEvents('tok', mockFetch);
    assert.equal(events.length, 1);
    assert.equal(events[0]?.summary, 'Biology review');

    const created = await createCalendarEvent(
      'tok',
      {
        summary: 'Study Jam',
        startIso: '2026-12-30T10:00:00.000Z',
        endIso: '2026-12-30T11:00:00.000Z',
        attendees: ['ada@example.com', 'not-an-email'],
      },
      mockFetch,
    );
    assert.equal(created.id, 'evt-new');
    await deleteCalendarEvent('tok', 'evt/1', mockFetch);
  });

  it('handles Google Tasks CRUD', async () => {
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/users/@me/lists')) {
        return new Response(JSON.stringify({ items: [{ id: 'list-1', title: 'School' }] }), {
          status: 200,
        });
      }
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { due?: string; title?: string };
        assert.equal(body.due, '2026-12-31T23:59:59.000Z');
        return new Response(
          JSON.stringify({ id: 't-2', title: body.title, due: body.due, status: 'needsAction' }),
          { status: 200 },
        );
      }
      if (init?.method === 'PATCH') {
        return new Response(
          JSON.stringify({ id: 't-2', title: 'Read ch 2', status: 'completed' }),
          { status: 200 },
        );
      }
      if (init?.method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      return new Response(
        JSON.stringify({ items: [{ id: 't-1', title: 'Read ch 1', status: 'needsAction' }] }),
        { status: 200 },
      );
    }) as typeof fetch;

    const lists = await listTaskLists('tok', mockFetch);
    assert.equal(lists[0]?.title, 'School');
    const tasks = await listTasks('tok', 'list-1', mockFetch);
    assert.equal(tasks[0]?.title, 'Read ch 1');
    const created = await createTask('tok', 'list-1', { title: 'Read ch 2', due: '2026-12-31' }, mockFetch);
    assert.equal(created.id, 't-2');
    const updated = await updateTaskStatus('tok', 'list-1', 't-2', 'completed', mockFetch);
    assert.equal(updated.status, 'completed');
    await deleteTask('tok', 'list-1', 't-2', mockFetch);
  });

  it('creates Google Meet space', async () => {
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      assert.equal(String(input), 'https://meet.googleapis.com/v2/spaces');
      assert.equal(init?.method, 'POST');
      return new Response(
        JSON.stringify({
          name: 'spaces/abc',
          meetingUri: 'https://meet.google.com/abc-defg-hij',
          meetingCode: 'abc-defg-hij',
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const space = await createMeetSpace('tok', mockFetch);
    assert.equal(space.meetingCode, 'abc-defg-hij');
    assert.equal(space.meetingUri, 'https://meet.google.com/abc-defg-hij');
  });

  it('handles Google Chat messages and surfaces ChatAppNotConfiguredError on 404', async () => {
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/spaces?pageSize=50')) {
        return new Response(
          JSON.stringify({ spaces: [{ name: 'spaces/S1', displayName: 'Bio Group' }] }),
          { status: 200 },
        );
      }
      if (init?.method === 'POST') {
        return new Response(
          JSON.stringify({ name: 'spaces/S1/messages/M2', text: 'Ready!', sender: { displayName: 'Ada' } }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          messages: [{ name: 'spaces/S1/messages/M1', text: 'Hi all', sender: { displayName: 'Grace' } }],
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const spaces = await listChatSpaces('tok', mockFetch);
    assert.equal(spaces[0]?.displayName, 'Bio Group');
    const msgs = await listChatMessages('tok', 'spaces/S1', mockFetch);
    assert.equal(msgs[0]?.senderName, 'Grace');
    const sent = await sendChatMessage('tok', 'spaces/S1', 'Ready!', mockFetch);
    assert.equal(sent.text, 'Ready!');

    const unconfiguredFetch = (async () =>
      new Response(
        JSON.stringify({
          error: {
            message:
              'Google Chat app not found. To create a Chat app, you must turn on the Chat API and configure the app in the Google Cloud console.',
          },
        }),
        { status: 404 },
      )) as typeof fetch;

    await assert.rejects(
      () => listChatSpaces('tok', unconfiguredFetch),
      (err: unknown) =>
        err instanceof ChatAppNotConfiguredError && err.consoleUrl === GOOGLE_CHAT_CONSOLE_URL,
    );
  });

  it('URL-encodes formId for Google Forms and lists responses', async () => {
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('drive/v3/files')) {
        return new Response(JSON.stringify({ files: [{ id: 'form/1', name: 'Quiz 1' }] }), {
          status: 200,
        });
      }
      if (init?.method === 'POST') {
        return new Response(
          JSON.stringify({ formId: 'f-new', info: { title: 'Quiz 2' }, responderUri: 'https://docs.google.com/forms/d/e/123' }),
          { status: 200 },
        );
      }
      if (url.endsWith('/forms/form%2F1')) {
        return new Response(
          JSON.stringify({
            formId: 'form/1',
            info: { title: 'Quiz 1' },
            items: [{ questionItem: {} }, { textItem: {} }],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/forms/form%2F1/responses')) {
        return new Response(
          JSON.stringify({
            responses: [
              {
                responseId: 'r1',
                answers: { q1: { textAnswers: { answers: [{ value: 'Mitochondria' }] } } },
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const list = await listDriveForms('tok', mockFetch);
    assert.equal(list[0]?.name, 'Quiz 1');
    const created = await createGoogleForm('tok', 'Quiz 2', undefined, mockFetch);
    assert.equal(created.formId, 'f-new');
    const form = await getGoogleForm('tok', ' form/1 ', mockFetch);
    assert.equal(form.questionCount, 1);
    const responses = await listFormResponses('tok', 'form/1', mockFetch);
    assert.equal(responses[0]?.previewText, 'Mitochondria');
  });

  it('fetches Classroom stream and formats items as StudySage notes', async () => {
    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/courses?')) {
        return new Response(JSON.stringify({ courses: [{ id: 'c1', name: 'AP Physics' }] }), {
          status: 200,
        });
      }
      if (url.includes('/courseWork?')) {
        return new Response(
          JSON.stringify({
            courseWork: [
              { id: 'w1', title: 'Lab 1', description: 'Measure acceleration.', dueDate: { year: 2026, month: 12, day: 31 } },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/courseWorkMaterials?')) {
        return new Response(
          JSON.stringify({ courseWorkMaterial: [{ id: 'm1', title: 'Formula Sheet', description: 'F = ma' }] }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ announcements: [{ id: 'a1', text: 'Quiz moved to Friday.' }] }),
        { status: 200 },
      );
    }) as typeof fetch;

    const courses = await listClassroomCourses('tok', mockFetch);
    assert.equal(courses[0]?.name, 'AP Physics');
    const work = await listClassroomCourseWork('tok', 'c1', mockFetch);
    assert.equal(work[0]?.dueLabel, '2026-12-31');
    const mats = await listClassroomMaterials('tok', 'c1', mockFetch);
    assert.equal(mats[0]?.title, 'Formula Sheet');
    const anns = await listClassroomAnnouncements('tok', 'c1', mockFetch);
    assert.equal(anns[0]?.text, 'Quiz moved to Friday.');

    const note = formatClassroomItemAsNote('AP Physics', work[0]!);
    assert.equal(note.title, 'AP Physics — Lab 1');
    assert.ok(note.text.includes('Due: 2026-12-31'));
    assert.ok(note.text.includes('Measure acceleration.'));
  });

  it('throws WorkspaceAuthError on 401 and 403', async () => {
    const fetch401 = (async () => new Response('', { status: 401 })) as typeof fetch;
    const fetch403 = (async () => new Response('', { status: 403 })) as typeof fetch;

    await assert.rejects(() => listCalendarEvents('tok', fetch401), WorkspaceAuthError);
    await assert.rejects(() => listTaskLists('tok', fetch403), WorkspaceAuthError);
    await assert.rejects(() => listClassroomCourses('tok', fetch403), WorkspaceAuthError);
  });
});
