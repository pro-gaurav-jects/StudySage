export interface GoogleContact {
  resourceName: string;
  name: string;
  email: string;
  photoUrl?: string;
  groupResourceNames: string[];
}

export interface GoogleContactGroup {
  resourceName: string;
  name: string;
  memberCount: number;
  groupType: string;
}

export class ContactsAuthExpiredError extends Error {
  constructor(
    message = 'Reconnect Google to grant read-only access to your Google Contacts.',
  ) {
    super(message);
    this.name = 'ContactsAuthExpiredError';
  }
}

interface PeopleConnectionRaw {
  resourceName?: string;
  names?: Array<{ displayName?: string }>;
  emailAddresses?: Array<{ value?: string }>;
  photos?: Array<{ url?: string; default?: boolean }>;
  memberships?: Array<{
    contactGroupMembership?: { contactGroupResourceName?: string };
  }>;
}

interface ContactGroupRaw {
  resourceName?: string;
  name?: string;
  formattedName?: string;
  groupType?: string;
  memberCount?: number;
}

function assertContactsOk(res: Response, action: string): void {
  if (res.status === 401 || res.status === 403) {
    throw new ContactsAuthExpiredError(
      res.status === 403
        ? 'Google Contacts permission is not active for this session. Reconnect Google to allow read-only contacts access.'
        : 'Your Google session expired. Reconnect Google to load your contacts.',
    );
  }
  if (!res.ok) {
    throw new Error(`Google Contacts ${action} failed (HTTP ${res.status}).`);
  }
}

export function mapPersonToContact(raw: PeopleConnectionRaw): GoogleContact | null {
  const resourceName = raw.resourceName?.trim();
  const email = raw.emailAddresses?.find((e) => e.value && e.value.trim())?.value?.trim() ?? '';
  if (!resourceName || !email) return null;

  const displayName = raw.names?.find((n) => n.displayName && n.displayName.trim())?.displayName?.trim();
  const photo = raw.photos?.find((p) => p.url && !p.default)?.url;
  const groupResourceNames = (raw.memberships ?? [])
    .map((m) => m.contactGroupMembership?.contactGroupResourceName?.trim() ?? '')
    .filter(Boolean);

  return {
    resourceName,
    name: displayName || email.split('@')[0] || email,
    email,
    photoUrl: photo,
    groupResourceNames,
  };
}

export async function fetchGoogleContacts(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<GoogleContact[]> {
  const url =
    'https://people.googleapis.com/v1/people/me/connections' +
    '?personFields=names,emailAddresses,photos,memberships' +
    '&pageSize=200&sortOrder=FIRST_NAME_ASCENDING';

  const res = await fetchFn(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  assertContactsOk(res, 'fetch');

  const data = (await res.json()) as { connections?: PeopleConnectionRaw[] };
  const contacts: GoogleContact[] = [];
  const seenEmails = new Set<string>();

  for (const conn of data.connections ?? []) {
    const mapped = mapPersonToContact(conn);
    if (!mapped) continue;
    const key = mapped.email.toLowerCase();
    if (seenEmails.has(key)) continue;
    seenEmails.add(key);
    contacts.push(mapped);
  }

  return contacts;
}

export async function fetchGoogleContactGroups(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<GoogleContactGroup[]> {
  const url = 'https://people.googleapis.com/v1/contactGroups?pageSize=100';
  const res = await fetchFn(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  assertContactsOk(res, 'groups fetch');

  const data = (await res.json()) as { contactGroups?: ContactGroupRaw[] };
  const groups: GoogleContactGroup[] = [];

  for (const raw of data.contactGroups ?? []) {
    if (!raw.resourceName) continue;
    const groupType = raw.groupType ?? 'USER_CONTACT_GROUP';
    if (groupType !== 'USER_CONTACT_GROUP') continue;
    const name = (raw.formattedName || raw.name || '').trim();
    if (!name) continue;
    groups.push({
      resourceName: raw.resourceName,
      name,
      memberCount: typeof raw.memberCount === 'number' ? raw.memberCount : 0,
      groupType,
    });
  }

  return groups.sort((a, b) => a.name.localeCompare(b.name));
}

export async function fetchGoogleGroupMembers(
  accessToken: string,
  groupResourceName: string,
  allContacts: GoogleContact[],
  fetchFn: typeof fetch = fetch,
): Promise<GoogleContact[]> {
  const byMembership = allContacts.filter((c) =>
    c.groupResourceNames.includes(groupResourceName),
  );
  if (byMembership.length > 0) return byMembership;

  const url = `https://people.googleapis.com/v1/${groupResourceName}?maxMembers=200`;
  const res = await fetchFn(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  assertContactsOk(res, 'group members fetch');

  const data = (await res.json()) as { memberResourceNames?: string[] };
  const resourceSet = new Set(data.memberResourceNames ?? []);
  return allContacts.filter((c) => resourceSet.has(c.resourceName));
}
