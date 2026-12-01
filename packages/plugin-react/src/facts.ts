import type { FunctionFacts, PackageFactsConfig, VerifiedFacts } from "@stateward/core";

/**
 * What the React pack knows of React's functions, in the config's `facts` shape, shipped as
 * `Plugin.facts` for every pack to read:
 *
 * - React's built-in hooks do not throw in correct use (misuse, like a hook called conditionally,
 *   is a bug the rules-of-hooks lint finds, not part of their contract), so the errors pack adds
 *   nothing for a call to one. `use()` is left out: it rethrows a rejected promise.
 * - An effect hook runs the function it is given, and calls what that function returns as its
 *   cleanup (`cleanup`): `react/effect-missing-cleanup` reads a release there as made.
 * - What a subscribe function of a common package returns (`returns`): the function that ends it,
 *   or the method that does. `react/effect-missing-cleanup` finds one an effect starts and never
 *   ends. A project's own `facts` line for the same function wins. Firebase's functions are
 *   declared in `@firebase/firestore` and imported from `firebase/firestore`: both names are listed.
 *   Each package's lines hold for the versions whose documentation states them
 *   (`REACT_FACTS_VERIFIED`); on another version, or one that is not known, they are not applied
 *   and the call is "not checked".
 */
const NOTHING: FunctionFacts = { throws: [] };
const EFFECT: FunctionFacts = { throws: [], cleanup: { argument: 0 } };

export const REACT_FACTS: PackageFactsConfig = {
  "firebase/firestore": { onSnapshot: { returns: "release" } },
  "@firebase/firestore": { onSnapshot: { returns: "release" } },
  rxjs: { "Observable.subscribe": { returns: { release: "unsubscribe" } } },
  redux: { "Store.subscribe": { returns: "release" } },
  zustand: { "StoreApi.subscribe": { returns: "release" } },
  react: {
    useState: NOTHING,
    useReducer: NOTHING,
    useEffect: EFFECT,
    useLayoutEffect: EFFECT,
    useInsertionEffect: EFFECT,
    useMemo: NOTHING,
    useCallback: NOTHING,
    useRef: NOTHING,
    useContext: NOTHING,
    useId: NOTHING,
    useTransition: NOTHING,
    useDeferredValue: NOTHING,
    useImperativeHandle: NOTHING,
    useDebugValue: NOTHING,
    useSyncExternalStore: NOTHING,
    useOptimistic: NOTHING,
    useActionState: NOTHING,
  },
  "react-dom": { useFormStatus: NOTHING },
};

/**
 * The versions of each package whose documentation states the subscribe lines above, and the page
 * that states it (0039, 0040). React's own lines describe its hooks' contract and hold on every
 * version.
 */
export const REACT_FACTS_VERIFIED: Readonly<Record<string, VerifiedFacts>> = {
  // The modular API (`onSnapshot(ref, …)`) is firebase 9 and later; 12 is the current major.
  "firebase/firestore": {
    verified: ">=9.0.0 <13",
    evidence:
      'https://firebase.google.com/docs/reference/js/firestore_.unsubscribe: "A function returned by onSnapshot() that removes the listener when invoked."',
  },
  // The package firebase 9 to 12 ship: @firebase/firestore 3 and 4.
  "@firebase/firestore": {
    verified: ">=3.0.0 <5",
    evidence:
      'https://firebase.google.com/docs/reference/js/firestore_.unsubscribe: "A function returned by onSnapshot() that removes the listener when invoked."',
  },
  rxjs: {
    verified: ">=6.0.0 <8",
    evidence:
      'https://rxjs.dev/guide/subscription: "A Subscription has one important method, unsubscribe, that takes no argument and just disposes the resource held by the subscription."',
  },
  redux: {
    verified: ">=4.0.0 <6",
    evidence:
      'https://redux.js.org/api/store#subscribelistener: "To unsubscribe the change listener, invoke the function returned by subscribe." Returns "A function that unsubscribes the change listener."',
  },
  zustand: {
    verified: ">=4.0.0 <6",
    evidence:
      "https://zustand.docs.pmnd.rs/apis/create (Subscribing to state updates): the function `subscribe` returns is called in the effect's cleanup to unsubscribe.",
  },
};
