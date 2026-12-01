// The CommonJS typings of the same package, as axios writes them: the classes are declared outside
// the exported namespace, which holds only types.
declare class DualError extends Error {
  code?: string;
}
declare class Dual {
  get(url: string): Promise<string>;
}
declare namespace dual {
  type DualErrorClass = DualError;
  interface DualInstance extends Dual {}
  interface DualStatic extends DualInstance {
    isDualError(value: unknown): value is DualError;
    create(): DualInstance;
  }
}
declare const dual: dual.DualStatic;
export = dual;
