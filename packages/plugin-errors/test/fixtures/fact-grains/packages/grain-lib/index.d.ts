export declare class StoreError extends Error {}
export declare class LibError extends Error {}
export declare class Base {
  find(): void;
}
export declare class Store extends Base {
  save(): void;
}
export declare class Queue {
  push(): void;
}
export declare function helper(): void;
