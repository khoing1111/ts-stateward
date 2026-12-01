// A module whose value is itself callable (`export =` of a function).
declare namespace stampkit {
  interface Stamp {
    add(days: number): Stamp;
    format(): string;
    save(): Promise<string>;
  }
}
declare function stampkit(text?: string): stampkit.Stamp;
export = stampkit;
