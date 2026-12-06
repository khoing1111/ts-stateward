import { useState } from "react";
import { pick, unlockWith, type User, type Team } from "./types.js";
// The suggested type prints `User | Team` in one order, whatever the checker created first.

export function AppLock() {
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [error, setError] = useState<User | Team>();

  const onUnlock = async (pin: string) => {
    setIsUnlocking(true);
    setError(undefined);
    try {
      await unlockWith(pin);
    } catch {
      setError(pick());
    } finally {
      setIsUnlocking(false);
    }
  };

  if (isUnlocking) return <p>Unlocking…</p>;
  return (
    <form onSubmit={() => void onUnlock("1234")}>
      {error !== undefined && <p role="alert">x</p>}
      <button>Unlock</button>
    </form>
  );
}
