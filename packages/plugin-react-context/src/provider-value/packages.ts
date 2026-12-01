// A copy of @stateward/plugin-react's packages.ts: a pack depends on core only (SW3), so the two packs
// do not share code. A fix in one belongs in the other.
/**
 * What the render-stability rules know of packages' hooks (library knowledge lives in the
 * plugin), as data: each entry is what the package's documentation states, for the versions whose
 * documentation states it. A hook is recognised by the declaration its `facts` key resolves to
 * (`TypeQueries.factTarget`), never by its name, so a project's own `useDispatch` is read like any
 * other hook of the project. On a version outside the range, or one that is not known, the hook is
 * a package's like any other: nothing is said about its value.
 */
import { packageVersionOf, versionSatisfies, type TypeQueries } from "@stateward/core";
import type ts from "@stateward/core/typescript";

/** A hook whose whole result is the same value each render, with where the documentation says so. */
type StableResult = {
  readonly module: string;
  readonly name: string;
  /** The package versions whose documentation states it (semver). */
  readonly versions: string;
  readonly evidence: string;
};

// React Router's `useNavigate` is not listed: its documentation says it keeps its identity only in
// Data and Framework mode, which the code at the call does not state (`stableHooks` can).
const STABLE_RESULTS: readonly StableResult[] = [
  {
    module: "react-redux",
    name: "useDispatch",
    // The hooks API was added in 7.1.0; 9.x is the current major.
    versions: ">=7.1.0 <10",
    evidence:
      'https://react-redux.js.org/api/hooks#usedispatch: "The `dispatch` function reference will be stable as long as the same store instance is being passed to the `<Provider>`."',
  },
  {
    module: "react-redux",
    name: "useStore",
    versions: ">=7.1.0 <10",
    evidence:
      'https://react-redux.js.org/api/hooks#usestore: "This hook returns a reference to the same Redux store that was passed in to the `<Provider>` component."',
  },
];

/**
 * What a package's function returns as the render-stability rules see it: `stable` when the
 * package's documentation says it is the same each render, for the version the project at
 * `project` runs; `package` otherwise (a package's value: not read, nothing said about it).
 */
export function packageHookValue(
  types: TypeQueries,
  project: string,
  declared: { readonly node: ts.Node },
): "stable" | "package" {
  const entry = STABLE_RESULTS.find((one) => {
    const target = types.factTarget(one.module, one.name);
    return target.kind === "found" && target.declarations.has(declared.node);
  });
  if (entry === undefined) return "package";
  const runs = packageVersionOf({ file: project }, entry.module);
  return versionSatisfies(runs, entry.versions) === true ? "stable" : "package";
}
