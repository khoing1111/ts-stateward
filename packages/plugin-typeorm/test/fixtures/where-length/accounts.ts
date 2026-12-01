import { FindOptionsWhere, Repository } from "typeorm";
import { Account } from "./account.js";

// insight-service (batch 1, #3): an earlier length check that returns makes `externalIds`
// non-empty, and `map` keeps one condition per id.
export async function byExternalIds(accounts: Repository<Account>, externalIds: string[]) {
  if (externalIds.length === 0) return [];
  return accounts.find({ where: externalIds.map((externalId) => ({ externalId })) });
}

export function byIdsOrThrow(accounts: Repository<Account>, ids: number[]) {
  if (!ids.length) {
    throw new Error("no ids");
  }
  const conditions = ids.map((id) => ({ id }));
  return accounts.find({ where: conditions });
}

// A guard on the `where` array itself counts the same way.
export function anyOf(accounts: Repository<Account>, conditions: FindOptionsWhere<Account>[]) {
  if (conditions.length < 1) return Promise.resolve([]);
  return accounts.find({ where: conditions });
}

// `filter` can leave no element: the guard does not carry through it.
export function filtered(accounts: Repository<Account>, externalIds: string[]) {
  if (externalIds.length === 0) return Promise.resolve([]);
  return accounts.find({
    where: externalIds.filter((id) => id !== "").map((externalId) => ({ externalId })),
  });
}

// An assignment after the guard drops it.
export function reassigned(accounts: Repository<Account>, conditions: FindOptionsWhere<Account>[]) {
  if (conditions.length === 0) return Promise.resolve([]);
  conditions = [];
  return accounts.find({ where: conditions });
}

// A guard that does not leave the function says nothing about the array after it.
export function logged(accounts: Repository<Account>, conditions: FindOptionsWhere<Account>[]) {
  if (conditions.length === 0) console.warn("no conditions");
  return accounts.find({ where: conditions });
}

// insight-service re-test (R108, #3): the conditional runs the query only when the array has an
// element.
export function byIdsOrNone(accounts: Repository<Account>, conditions: FindOptionsWhere<Account>[]) {
  return conditions.length === 0 ? Promise.resolve([]) : accounts.find({ where: conditions });
}

// The twin: the query in the true branch runs when the array is empty.
export function byIdsWhenNone(accounts: Repository<Account>, conditions: FindOptionsWhere<Account>[]) {
  return conditions.length === 0 ? accounts.find({ where: conditions }) : Promise.resolve([]);
}
