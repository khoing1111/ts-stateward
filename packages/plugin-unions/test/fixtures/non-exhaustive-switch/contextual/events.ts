type CancelEvent = { type: "cancel"; reason: string };
type Event = { type: "start"; at: number } | { type: "stop"; at: number } | CancelEvent;

declare function cancelled(event: CancelEvent): string;
declare function logged(event: Event): string;

// insight-service (batch 2, #6): the assignment fails to compile when a new member reaches the
// `default`, so it proves the `default` handles only "cancel".
export function describe(event: Event): string {
  switch (event.type) {
    case "start":
      return `started at ${String(event.at)}`;
    case "stop":
      return `stopped at ${String(event.at)}`;
    default: {
      const cancel: { type: "cancel"; reason: string } = event;
      return `cancelled: ${cancel.reason}`;
    }
  }
}

// A typed argument proves it the same way.
export function describeByCall(event: Event): string {
  switch (event.type) {
    case "start":
    case "stop":
      return "running";
    default:
      return cancelled(event);
  }
}

// Given where the whole union is accepted: a new member still compiles, so nothing is proved.
export function describeWide(event: Event): string {
  switch (event.type) {
    case "start":
    case "stop":
      return "running";
    default:
      return logged(event);
  }
}
