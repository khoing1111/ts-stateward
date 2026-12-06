import { useContext, type ReactNode } from "react";
import { ThemeContext } from "./ctx.js";

function Reader(): ReactNode {
  return <p>{useContext(ThemeContext).color}</p>;
}

export function Page(): ReactNode {
  return (
    <ThemeContext.Provider value={{ color: "x" }}>
      <Reader />
    </ThemeContext.Provider>
  );
}
