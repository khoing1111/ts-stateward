import { Base, Queue, Store, helper } from "grain-lib";
import { Wrap } from "wrap-lib";

export function useSave(store: Store): void {
  store.save();
}

export function useFind(store: Store): void {
  store.find();
}

export function usePush(queue: Queue): void {
  queue.push();
}

export function useHelper(): void {
  helper();
}

export function useBase(base: Base): void {
  base.find();
}

export function useSend(wrap: Wrap): void {
  wrap.send();
}

export function useOn(wrap: Wrap): void {
  wrap.on("ready");
}
