import { useState } from "react";
import { markLocked, stream } from "./api.js";

// A later write of the same state in one run replaces the earlier one: the run ends with
// `busy` true.
export function Overridden({ chunks }: { chunks: string[] }) {
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const start = () => {
    setBusy(false);
    setBusy(true);
    setText("Saving");
  };
  const stop = () => {
    for (const chunk of chunks) setText(chunk);
    setText(null);
    setBusy(false);
  };
  return (
    <p onClick={start} onBlur={stop}>
      {busy ? text : ""}
    </p>
  );
}

// `for await` waits at each value: `loading` is true while the chunks arrive.
export function Streamer() {
  const [loading, setLoading] = useState(false);
  const [chunk, setChunk] = useState<string | null>(null);
  const reset = () => {
    setLoading(false);
    setChunk(null);
  };
  const read = async () => {
    setLoading(true);
    for await (const next of stream()) setChunk(next);
    setLoading(false);
  };
  return (
    <button onClick={read} onBlur={reset}>
      {loading ? "Loading" : chunk}
    </button>
  );
}

// `break outer` leaves both loops, past the writes that clear the cell.
export function Labeled({ rows }: { rows: string[][] }) {
  const [found, setFound] = useState(false);
  const [cell, setCell] = useState<string | null>(null);
  const search = () => {
    outer: for (const row of rows) {
      for (const value of row) {
        if (value === "x") {
          setFound(true);
          setCell(value);
          break outer;
        }
      }
      setFound(false);
      setCell(null);
    }
  };
  return <p onClick={search}>{found ? cell : ""}</p>;
}

// A setter call in a parameter's default value: the rule does not follow it, and says so.
export function DefaultValue() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState<string | null>(null);
  const show = (opened = setOpen(true)) => {
    setTitle("Title");
    return opened;
  };
  return <p onClick={() => show()}>{open ? title : ""}</p>;
}

// No path reaches the write after the `return`.
export function Unreachable() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState<string | null>(null);
  const show = () => {
    setOpen(true);
    setTitle("Title");
    return;
    setOpen(false);
  };
  const hide = () => {
    setOpen(false);
    setTitle(null);
  };
  return (
    <p onClick={show} onBlur={hide}>
      {open ? title : ""}
    </p>
  );
}

// The flag's value comes from a call: removing the setter call would drop the call too.
export function LockButton() {
  const [isLocked, setIsLocked] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const lock = (why: string) => {
    setIsLocked(markLocked());
    setReason(why);
  };
  const unlock = () => {
    setIsLocked(false);
    setReason(null);
  };
  return (
    <button
      disabled={isLocked}
      title={reason ?? undefined}
      onClick={() => lock("Busy")}
      onBlur={unlock}
    >
      Lock
    </button>
  );
}

// Any expression in a `try` can throw (here an index past the end), so the `catch` can run after
// `busy` is set: `busy` and `error` are set together.
export function TryRead({ data }: { data: { items: { name: string }[] } }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = () => {
    try {
      setBusy(true);
      setError(null);
      const name = data.items[0].name;
      void name;
    } catch {
      setError("Not found");
    }
  };
  const fail = () => {
    setBusy(false);
    setError("Failed");
  };
  const clear = () => {
    setBusy(false);
    setError(null);
  };
  return (
    <p onClick={load} onBlur={fail} onFocus={clear}>
      {busy ? "Loading" : error}
    </p>
  );
}

// A call that throws between two writes ends the run with `open` false and the message kept.
export function ThrowBetween({ save }: { save: () => void }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const show = (text: string) => {
    setOpen(false);
    save();
    setOpen(true);
    setMessage(text);
  };
  const hide = () => {
    setOpen(false);
    setMessage(null);
  };
  return (
    <p onClick={() => show("x")} onBlur={hide}>
      {open ? message : ""}
    </p>
  );
}

// Nothing between the two setter calls can throw: the `catch` never sees one without the other.
export function TryPair() {
  const [open, setOpen] = useState(false);
  const [item, setItem] = useState<string | null>(null);
  const show = (next: string) => {
    try {
      setItem(next);
      setOpen(true);
    } catch {
      return;
    }
  };
  const hide = () => {
    setOpen(false);
    setItem(null);
  };
  return (
    <p onClick={() => show("x")} onBlur={hide}>
      {open ? item : ""}
    </p>
  );
}

// `items[0]` can be missing although its type says it is not: reading `.name` from it can throw
// after `busy` is set.
export function NoTry({ data }: { data: { items: { name: string }[] } }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = () => {
    setBusy(true);
    const name = data.items[0].name;
    setError(name);
  };
  const clear = () => {
    setBusy(false);
    setError(null);
  };
  return (
    <p onClick={start} onBlur={clear}>
      {busy ? error : ""}
    </p>
  );
}

// A typed property read cannot fail, so `busy` and `error` still move together.
export function TypedRead({ data }: { data: { first: { name: string } } }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = () => {
    setBusy(true);
    const name = data.first.name;
    setError(name);
  };
  const clear = () => {
    setBusy(false);
    setError(null);
  };
  return (
    <p onClick={start} onBlur={clear}>
      {busy ? error : ""}
    </p>
  );
}

// Destructuring typed values cannot fail either.
export function Destructure({ box }: { box: { inner: { value: string } } }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = () => {
    setBusy(true);
    const { inner } = box;
    const { value } = inner;
    setError(value);
  };
  const clear = () => {
    setBusy(false);
    setError(null);
  };
  return (
    <p onClick={start} onBlur={clear}>
      {busy ? error : ""}
    </p>
  );
}

function* lines(): Generator<string> {
  yield "a";
  throw new Error("stopped");
}

// Iterating a generator runs its code, which can throw after `busy` is set.
export function IterateGenerator() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const start = () => {
    setBusy(true);
    for (const line of lines()) {
      console.log(line);
    }
    setResult("done");
  };
  const clear = () => {
    setBusy(false);
    setResult(null);
  };
  return (
    <p onClick={start} onBlur={clear}>
      {busy ? result : ""}
    </p>
  );
}

// A tagged template calls its tag, which can throw: `busy` can stay true while `error` is `null`.
declare function format(parts: TemplateStringsArray, ...values: unknown[]): string;
export function TaggedTemplate({ id }: { id: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = () => {
    setBusy(true);
    const name = format`item ${id}`;
    setError(name);
  };
  const clear = () => {
    setBusy(false);
    setError(null);
  };
  return (
    <p onClick={start} onBlur={clear}>
      {busy ? error : ""}
    </p>
  );
}
