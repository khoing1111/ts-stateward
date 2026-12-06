import { useEffect, useState } from "react";
import { loadItems } from "./api.js";

// Written on both sides of an `await`: the flag and the data are set apart, and every
// combination can be seen while the request runs.
export function Items() {
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<string[] | null>(null);
  useEffect(() => {
    const run = async () => {
      setLoading(true);
      const loaded = await loadItems();
      setLoading(false);
      setItems(loaded);
    };
    void run();
  }, []);
  return loading ? <p>Loading</p> : <ul>{items?.map((item) => <li key={item}>{item}</li>)}</ul>;
}

function Dialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return open ? <button onClick={() => onOpenChange(false)}>Close</button> : null;
}

// The flag's setter goes to a child, which can open the dialog with no item.
export function ItemDialog() {
  const [open, setOpen] = useState(false);
  const [item, setItem] = useState<string | null>(null);
  const show = (next: string) => {
    setOpen(true);
    setItem(next);
  };
  const hide = () => {
    setOpen(false);
    setItem(null);
  };
  return (
    <>
      <Dialog open={open} onOpenChange={setOpen} />
      <p>{item}</p>
      <button onClick={() => show("first")}>Show</button>
      <button onClick={hide}>Hide</button>
    </>
  );
}

// Two flags, each with its own handler: every combination is reachable.
export function Panels() {
  const [left, setLeft] = useState(false);
  const [right, setRight] = useState(false);
  return (
    <>
      <button onClick={() => setLeft(!left)}>Left</button>
      <button onClick={() => setRight(!right)}>Right</button>
    </>
  );
}

// A custom hook is not read.
export function useLock() {
  const [isLocked, setIsLocked] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const lock = (why: string) => {
    setIsLocked(true);
    setReason(why);
  };
  const unlock = () => {
    setIsLocked(false);
    setReason(null);
  };
  return { isLocked, reason, lock, unlock };
}

// An updater can store any value.
export function Toggle() {
  const [on, setOn] = useState(false);
  const [label, setLabel] = useState<string | null>(null);
  const flip = () => {
    setOn((current) => !current);
    setLabel(null);
  };
  const name = (text: string) => {
    setOn(true);
    setLabel(text);
  };
  return (
    <button onClick={flip} onDoubleClick={() => name("named")}>
      {on ? label : "off"}
    </button>
  );
}
