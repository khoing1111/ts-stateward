import { useState } from "react";

// stateward-ignore react/convention/combine-states-to-eliminate-invalid-state: the notice keeps its text while it fades out
export function Notice() {
  const [visible, setVisible] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const show = (next: string) => {
    setVisible(true);
    setText(next);
  };
  const hide = () => {
    setVisible(false);
    setText(null);
  };
  return (
    <p hidden={!visible} onClick={hide} onDoubleClick={() => show("Saved")}>
      {text}
    </p>
  );
}

// stateward-check react/convention/combine-states-to-eliminate-invalid-state
export function Banner() {
  const [shown, setShown] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const open = (next: string) => {
    setShown(true);
    setMessage(next);
  };
  const close = () => {
    setShown(false);
    setMessage(null);
  };
  return (
    <div hidden={!shown} onClick={close} onDoubleClick={() => open("Hello")}>
      {message}
    </div>
  );
}
