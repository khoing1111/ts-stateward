import { createContext, useEffect, useState } from "react";
import { loadRoles } from "./api.js";

enum Mode {
  Off = 0,
  On = 1,
}

// `!mode` is true for `Mode.Off`, whose value is 0: the note shows while the mode is off.
export function EnumGuard() {
  const [mode, setMode] = useState<Mode>(Mode.Off);
  const [note, setNote] = useState<string | null>(null);
  const start = (text: string) => {
    setMode(Mode.On);
    setNote(text);
  };
  const reset = () => {
    setMode(Mode.Off);
    setNote(null);
  };
  const stop = () => {
    setMode(Mode.Off);
  };
  return (
    <div onClick={() => start("x")} onKeyDown={reset} onBlur={stop}>
      {!mode && <p>{note}</p>}
    </div>
  );
}

const Toggle = createContext<{ setOn: (on: boolean) => void } | null>(null);

// The setter goes out in a shorthand property: any value of `on` can be set from outside.
export function Shorthand() {
  const [on, setOn] = useState(false);
  const [label, setLabel] = useState<string | null>(null);
  const show = (text: string) => {
    setOn(true);
    setLabel(text);
  };
  const hide = () => {
    setOn(false);
    setLabel(null);
  };
  return (
    <Toggle.Provider value={{ setOn }}>
      <p onClick={() => show("x")} onBlur={hide}>
        {on ? label : ""}
      </p>
    </Toggle.Provider>
  );
}

// The effect runs again when the message changes, even while it is not shown.
export function DeleteWatcher({ report }: { report: (text: string) => void }) {
  const [hasErrors, setHasErrors] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    report(message);
  }, [message, report]);
  const succeed = () => {
    setHasErrors(false);
  };
  const fail = (error: Error) => {
    setHasErrors(true);
    setMessage(error.message);
  };
  return (
    <div onClick={succeed} onBlur={() => fail(new Error("Failed"))}>
      {hasErrors && <p>{message}</p>}
    </div>
  );
}

// The settled shape without a type gap: the success handler keeps the message.
export function DeleteNotice() {
  const [hasErrors, setHasErrors] = useState(false);
  const [message, setMessage] = useState("");
  const succeed = () => {
    setHasErrors(false);
  };
  const fail = (error: Error) => {
    setHasErrors(true);
    setMessage(error.message);
  };
  return (
    <div onClick={succeed} onBlur={() => fail(new Error("Failed"))}>
      {hasErrors && <p role="alert">{message}</p>}
    </div>
  );
}

// The roles' type is a union inside an array: the case keeps it whole. The roles are `null`
// while they load.
export function Roles() {
  const [isLoading, setIsLoading] = useState(false);
  const [roles, setRoles] = useState<("admin" | "member")[] | null>(null);
  const load = async () => {
    setIsLoading(true);
    setRoles(null);
    const loaded = await loadRoles();
    setIsLoading(false);
    setRoles(loaded);
  };
  return <button onClick={() => void load()}>{isLoading ? "Loading" : roles?.join(", ")}</button>;
}

// Two states whose types have no values to read, set with a typed one.
export function Untyped({ source }: { source: any }) {
  const [ready, setReady] = useState(false);
  const [first, setFirst] = useState(source.first);
  const [second, setSecond] = useState(source.second);
  const load = () => {
    setReady(true);
    setFirst(source.first);
    setSecond(source.second);
  };
  return <p onClick={load}>{ready ? `${first}${second}` : ""}</p>;
}

type User = { name: string };

// The user can be `null` while the panel is open: one state with named cases.
export function UserPanel({ current }: { current: User | null }) {
  const [isOpen, setIsOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const open = () => {
    setIsOpen(true);
    setUser(current);
  };
  const close = () => {
    setIsOpen(false);
    setUser(null);
  };
  return (
    <p onClick={open} onBlur={close}>
      {isOpen ? (user?.name ?? "Guest") : ""}
    </p>
  );
}

type Status = "idle" | "saving";

// `as const` and a cast of a value that already fits the state check as much as no cast.
export function AsConst() {
  const [status, setStatus] = useState<Status>("idle");
  const [label, setLabel] = useState<string | null>(null);
  const save = (text: string) => {
    setStatus("saving" as const);
    setLabel(text as string);
  };
  const done = () => {
    setStatus("idle");
    setLabel(null);
  };
  return <p onClick={() => save("x")} onBlur={done}>{status === "saving" ? label : ""}</p>;
}
