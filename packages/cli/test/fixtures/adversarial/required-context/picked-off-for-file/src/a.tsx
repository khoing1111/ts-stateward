import type { ComponentType, ReactNode } from "react";
import { Page } from "./b.js";

declare function pick(): ComponentType;

export function App(): ReactNode {
  const Picked = pick();
  return (
    <>
      <Page />
      <Picked />
    </>
  );
}
