// The ES module typings of a package that ships two sets, as axios does.
export declare class DualError extends Error {
  code?: string;
}
export declare class Dual {
  get(url: string): Promise<string>;
}
export interface DualInstance extends Dual {}
export declare function isDualError(value: unknown): value is DualError;
export declare function create(): DualInstance;
export interface DualStatic extends DualInstance {
  isDualError: typeof isDualError;
  create: typeof create;
}
declare const dual: DualStatic;
export default dual;
