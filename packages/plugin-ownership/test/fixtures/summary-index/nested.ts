import { store } from "./store.js";

type Box = { items: string[]; count: number };

/** Each parameter is written, forwarded or kept at a different depth. */
export function outer(box: Box, label: string, extra: { tags: string[] }) {
  function middle(box: Box, other: Box) {
    const inner = (other: Box, { tags }: { tags: string[] }) => {
      other.count += 1;
      tags.push(label);
      for (const item of box.items) item.trim();
      return box;
    };
    inner(other, extra);
    other.items.push(label);
    store.items.push(label);
    return middle;
  }
  middle(box, box);
  box.items.push(label);
  extra.tags.sort();
  return { box, label };
}

export const relay = (target: Box, again: Box) => {
  outer(target, "x", { tags: [] });
  const local = again;
  local.count = 2;
  return (target: Box) => target.items.pop();
};

export class Holder {
  update(box: Box, list: string[]) {
    list.push(String(box.count));
    box.items = list;
  }
}
