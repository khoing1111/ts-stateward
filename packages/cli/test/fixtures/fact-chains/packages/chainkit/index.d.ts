// Three classes, each method returning the next; a function returning its type parameter; and
// one that returns a type that cannot be a promise; and one that returns a class the module does
// not export.
export declare class Alpha {
  toBeta(label: string): Beta;
}
export declare class Beta {
  toGamma(): Gamma;
}
export declare class Gamma {
  finish(): Promise<string>;
}
export declare function openChain(name: string): Alpha;
export declare function retrieve<Type>(load: () => Type): Type;
export declare function count(): number;
declare class Hidden {
  run(): void;
}
export declare function hidden(): Hidden;
// Only what is exported above is the module's: `Hidden` is not.
export {};
