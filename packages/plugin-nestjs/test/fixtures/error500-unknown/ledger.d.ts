// A package that says nothing of what it throws.
declare module "ledger-client" {
  export function post(entry: string): Promise<void>;
}
