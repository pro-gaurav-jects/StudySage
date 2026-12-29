import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ContactsAuthExpiredError,
  fetchGoogleContactGroups,
  fetchGoogleContacts,
  fetchGoogleGroupMembers,
  mapPersonToContact,
} from './contacts';

describe('contacts', () => {
  it('maps Google People connections and filters missing emails', () => {
    assert.equal(mapPersonToContact({ resourceName: 'people/1' }), null);
    assert.equal(mapPersonToContact({ emailAddresses: [{ value: 'a@example.com' }] }), null);

    const mapped = mapPersonToContact({
      resourceName: 'people/c1',
      names: [{ displayName: 'Ada Lovelace' }],
      emailAddresses: [{ value: 'ada@example.com' }],
      photos: [
        { url: 'https://lh3.googleusercontent.com/default.jpg', default: true },
        { url: 'https://lh3.googleusercontent.com/ada.jpg', default: false },
      ],
      memberships: [
        { contactGroupMembership: { contactGroupResourceName: 'contactGroups/bio' } },
      ],
    });

    assert.deepEqual(mapped, {
      resourceName: 'people/c1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      photoUrl: 'https://lh3.googleusercontent.com/ada.jpg',
      groupResourceNames: ['contactGroups/bio'],
    });

    const fallbackName = mapPersonToContact({
      resourceName: 'people/c2',
      emailAddresses: [{ value: 'grace@example.com' }],
    });
    assert.equal(fallbackName?.name, 'grace');
    assert.equal(fallbackName?.photoUrl, undefined);
  });

  it('fetches and deduplicates contacts by email (case-insensitive)', async () => {
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      assert.ok(String(input).includes('people.googleapis.com/v1/people/me/connections'));
      assert.equal(
        (init?.headers as Record<string, string>)?.Authorization,
        'Bearer tok-123',
      );
      return new Response(
        JSON.stringify({
          connections: [
            {
              resourceName: 'people/1',
              names: [{ displayName: 'Alice' }],
              emailAddresses: [{ value: 'Alice@Example.com' }],
            },
            {
              resourceName: 'people/2',
              names: [{ displayName: 'Alice Duplicate' }],
              emailAddresses: [{ value: 'alice@example.com' }],
            },
            {
              resourceName: 'people/3',
              names: [{ displayName: 'No Email' }],
            },
            {
              resourceName: 'people/4',
              names: [{ displayName: 'Bob' }],
              emailAddresses: [{ value: 'bob@example.com' }],
            },
          ],
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const list = await fetchGoogleContacts('tok-123', mockFetch);
    assert.equal(list.length, 2);
    assert.deepEqual(
      list.map((c) => c.email),
      ['Alice@Example.com', 'bob@example.com'],
    );
  });

  it('fetches only USER_CONTACT_GROUP entries sorted by name', async () => {
    const mockFetch = (async (input: RequestInfo | URL) => {
      assert.ok(String(input).includes('/contactGroups'));
      return new Response(
        JSON.stringify({
          contactGroups: [
            { resourceName: 'contactGroups/myContacts', name: 'myContacts', groupType: 'SYSTEM_CONTACT_GROUP', memberCount: 10 },
            { resourceName: 'contactGroups/2', formattedName: 'Physics Lab', groupType: 'USER_CONTACT_GROUP', memberCount: 4 },
            { resourceName: 'contactGroups/1', name: 'Biology Study', groupType: 'USER_CONTACT_GROUP', memberCount: 3 },
            { resourceName: 'contactGroups/empty', name: '   ', groupType: 'USER_CONTACT_GROUP', memberCount: 0 },
          ],
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const groups = await fetchGoogleContactGroups('tok', mockFetch);
    assert.deepEqual(
      groups.map((g) => g.name),
      ['Biology Study', 'Physics Lab'],
    );
  });

  it('resolves group members locally first and falls back to People API when needed', async () => {
    const allContacts = [
      {
        resourceName: 'people/1',
        name: 'Alice',
        email: 'alice@example.com',
        groupResourceNames: ['contactGroups/bio'],
      },
      {
        resourceName: 'people/2',
        name: 'Bob',
        email: 'bob@example.com',
        groupResourceNames: [],
      },
    ];

    let fetchCalled = false;
    const unusedFetch = (async () => {
      fetchCalled = true;
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const direct = await fetchGoogleGroupMembers('tok', 'contactGroups/bio', allContacts, unusedFetch);
    assert.equal(fetchCalled, false);
    assert.deepEqual(direct.map((c) => c.name), ['Alice']);

    const fallbackFetch = (async (input: RequestInfo | URL) => {
      assert.ok(String(input).includes('contactGroups/chem?maxMembers=200'));
      return new Response(JSON.stringify({ memberResourceNames: ['people/2'] }), { status: 200 });
    }) as typeof fetch;

    const fallback = await fetchGoogleGroupMembers('tok', 'contactGroups/chem', allContacts, fallbackFetch);
    assert.deepEqual(fallback.map((c) => c.name), ['Bob']);
  });

  it('throws ContactsAuthExpiredError on 401 and 403', async () => {
    const fetch401 = (async () => new Response('unauthorized', { status: 401 })) as typeof fetch;
    const fetch403 = (async () => new Response('forbidden', { status: 403 })) as typeof fetch;

    await assert.rejects(() => fetchGoogleContacts('tok', fetch401), ContactsAuthExpiredError);
    await assert.rejects(() => fetchGoogleContacts('tok', fetch403), ContactsAuthExpiredError);
    await assert.rejects(() => fetchGoogleContactGroups('tok', fetch403), ContactsAuthExpiredError);
  });
});
