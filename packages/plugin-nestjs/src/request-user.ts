// The request user, one model for every rule: the request property Passport writes (`user`; a
// `PassportModule.register({ property })` makes it not known), what reads it in a handler, and
// what sets it besides an authentication guard (a middleware, a guard or interceptor that
// assigns it).
import type { Location } from "@stateward/core";
import { REQUEST } from "./facts.js";
import type { FileModel, UserRead } from "./model.js";

/** The request property that holds the user, or where it is not read. */
export type UserProperty =
  | { kind: "read"; key: string }
  | { kind: "unread"; location: Location; reason: string; hint: string };

/** The request property Passport writes: `user`, unless a `PassportModule.register` names one. */
export function userPropertyOf(files: readonly FileModel[]): UserProperty {
  const [named] = files.flatMap((file) => file.passportProperties);
  return named === undefined
    ? { kind: "read", key: REQUEST.user.default }
    : { kind: "unread", location: named.location, reason: named.reason, hint: named.hint };
}

/**
 * The handler's reads of the user: of Passport's property, or, when that is not read, of the
 * default `user`, which the caller reports as not checked.
 */
export function userReadsOf(reads: readonly UserRead[], property: UserProperty): UserRead[] {
  const key = property.kind === "read" ? property.key : REQUEST.user.default;
  return reads.filter((read) => read.key === key);
}

/** Whether a class that assigns `assigns` sets the request user. */
export function setsUser(assigns: readonly string[], property: UserProperty): boolean {
  return assigns.includes(property.kind === "read" ? property.key : REQUEST.user.default);
}

/** The middleware classes of the project that set the request user. */
export function userMiddleware(
  files: readonly FileModel[],
  property: UserProperty,
): { name: string; location: Location }[] {
  return files
    .flatMap((file) => file.userMiddleware)
    .filter((one) => setsUser(one.assigns, property));
}
