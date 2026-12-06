import { useState } from "react";

export function SaveButton({ save }: { save: () => void }) {
  const [isDisabled, setIsDisabled] = useState(false);
  const [disabledText, setDisabledText] = useState<string | null>(null);
  const lock = (reason: string) => {
    setIsDisabled(true);
    setDisabledText(reason);
  };
  const unlock = () => {
    setIsDisabled(false);
    setDisabledText(null);
  };
  return (
    <>
      <button disabled={isDisabled} title={disabledText ?? undefined} onClick={save}>
        Save
      </button>
      <button onClick={() => lock("Read only")}>Lock</button>
      <button onClick={unlock}>Unlock</button>
    </>
  );
}
