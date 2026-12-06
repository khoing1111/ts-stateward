import { useState } from "react";

// `error` is typed `unknown`, and every write gives it a known value: a string or `null`.
export function SaveError({ save }: { save: () => Promise<void> }) {
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const submit = async () => {
    try {
      await save();
      setFailed(false);
      setError(null);
    } catch (caught) {
      setFailed(true);
      setError(caught instanceof Error ? caught.message : "Save failed");
    }
  };
  return <p onClick={() => void submit()}>{failed ? String(error) : "Saved"}</p>;
}

// The caught value itself is written: its type is `unknown`, so `error` has no values to read.
export function CaughtError({ save }: { save: () => Promise<void> }) {
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const submit = async () => {
    try {
      await save();
      setFailed(false);
      setError(null);
    } catch (caught) {
      setFailed(true);
      setError(caught);
    }
  };
  return <p onClick={() => void submit()}>{failed ? String(error) : "Saved"}</p>;
}

// The setter goes to a child, which may write any value.
export function PassedOn({ Child }: { Child: (props: { onError: (error: unknown) => void }) => null }) {
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const fail = () => {
    setFailed(true);
    setError("Failed");
  };
  return (
    <div onClick={fail}>
      {failed ? String(error) : ""}
      <Child onError={setError} />
    </div>
  );
}

// `0` and a number cannot be told apart, so `last` is not read.
export function Counted({ count }: { count: number }) {
  const [shown, setShown] = useState(false);
  const [last, setLast] = useState<unknown>(0);
  const show = () => {
    setShown(true);
    setLast(count);
  };
  return <p onClick={show}>{shown ? String(last) : ""}</p>;
}

// `any` switches checking off: it is never read from its writes.
export function AnyError() {
  const [failed, setFailed] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [error, setError] = useState<any>(null);
  const fail = () => {
    setFailed(true);
    setError("Failed");
  };
  return <p onClick={fail}>{failed ? String(error) : ""}</p>;
}

// Two writes of array types whose elements are unions: the hint's type keeps each array whole.
export function Roles({
  staff,
  visitors,
  load,
}: {
  staff: ("admin" | "member")[];
  visitors: ("guest" | "member")[];
  load: () => Promise<boolean>;
}) {
  const [loading, setLoading] = useState(false);
  const [roles, setRoles] = useState<unknown>(undefined);
  const show = async () => {
    setLoading(true);
    setRoles(undefined);
    const isStaff = await load();
    setLoading(false);
    setRoles(isStaff ? staff : visitors);
  };
  return <p onClick={() => void show()}>{loading ? "Loading" : String(roles)}</p>;
}

// A string literal written beside a template string: the hint's type names both.
export function Sized({ measure }: { measure: () => Promise<number | undefined> }) {
  const [measuring, setMeasuring] = useState(false);
  const [size, setSize] = useState<unknown>(undefined);
  const fit = async () => {
    setMeasuring(true);
    setSize(undefined);
    const width = await measure();
    setMeasuring(false);
    setSize(width === undefined ? "auto" : (`${String(width)}px` as `${number}px`));
  };
  return <p onClick={() => void fit()}>{measuring ? "Measuring" : String(size)}</p>;
}
