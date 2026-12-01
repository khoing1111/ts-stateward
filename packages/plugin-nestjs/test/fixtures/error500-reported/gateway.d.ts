// A payment gateway's client, as a package declares it: the errors pack reads its `@throws`.
declare module "payment-gateway" {
  export class GatewayError extends Error {}
  /** @throws {GatewayError} when the gateway refuses the capture */
  export function capture(id: string): Promise<void>;
}
