// Names `Team` before `User`: one checker for every file creates `Team` first, a new one for b.tsx does not.
import { useState } from "react";
import type { Team, User } from "./types.js";

export function Pair() {
  const [team, setTeam] = useState<Team>();
  const [user, setUser] = useState<User>();
  return <button onClick={() => { setTeam(undefined); setUser(undefined); }}>{String(team) + String(user)}</button>;
}
