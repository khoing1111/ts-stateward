export declare class LibError extends Error {}
export declare function load(text: string): unknown;
export declare function loadStrict(text: string): never;
export declare function each(fn: () => void): void;
export declare function missing(): void;
