import type * as billing from "./billing.js";
import type * as shipping from "./shipping.js";

export type Order = { id: string; billing: billing.Address; shipping: shipping.Address };
