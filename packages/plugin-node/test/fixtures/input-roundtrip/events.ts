// insight-service (batch 2, #3): `JSON.parse(JSON.stringify(x))` copies a value the code holds.
type Event = { id: string; name: string; tags: string[] };
type StoredEvent = { id: string; name: string; tags: string[] };

export function copyEvent(event: Event): StoredEvent {
  return JSON.parse(JSON.stringify(event)) as StoredEvent;
}

// The JSON form of a `Date` is a string: a copy typed with the `Date` does not fit it.
type Audit = { id: string; createdAt: Date };

export function copyAudit(audit: Audit): Audit {
  return JSON.parse(JSON.stringify(audit)) as Audit;
}

// The JSON form typed as it is: fits.
type AuditJson = { id: string; createdAt: string };

export function auditJson(audit: Audit): AuditJson {
  return JSON.parse(JSON.stringify(audit)) as AuditJson;
}

// A property that can be `undefined` is left out, so a required one is missing.
type Draft = { id: string; note: string | undefined };
type Note = { id: string; note: string };

export function copyDraft(draft: Draft): Note {
  return JSON.parse(JSON.stringify(draft)) as Note;
}
