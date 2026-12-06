import { useState } from "react";
import { unlockWith } from "./api.js";

export function AppLock() {
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [error, setError] = useState<string>();

  const onUnlock = async (pin: string) => {
    setIsUnlocking(true);
    setError(undefined);
    try {
      await unlockWith(pin);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unlock failed");
    } finally {
      setIsUnlocking(false);
    }
  };

  if (isUnlocking) return <p>Unlocking…</p>;
  return (
    <form onSubmit={() => void onUnlock("1234")}>
      {error !== undefined && <p role="alert">{error}</p>}
      <button>Unlock</button>
    </form>
  );
}
