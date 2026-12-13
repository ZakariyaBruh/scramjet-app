// Item storage: Inventory's circular "bag" of pouches (Bag_Handler/Bag_Pouch).
// Each pouch holds one stack of same-named items (Pouch.CanAddItemToPouch), up
// to pouchMaxCapacity. The real game unlocks pouches one at a time with a perk;
// since unlocks aren't tracked here (see items odds), all four are granted.

import type { WorldItem } from "./items";

const POUCH_COUNT = 4; // Bag_Handler.maxPouches
const POUCH_CAPACITY = 5; // Inventory.pouchMaxCapacity

export interface Pouch { items: WorldItem[] }

export class Bag {
  readonly pouches: Pouch[] = Array.from({ length: POUCH_COUNT }, () => ({ items: [] }));

  private canAdd(p: Pouch, it: WorldItem) {
    if (!it.def.pouchable) return false;
    if (p.items.length === 0) return true;
    if (p.items.length >= POUCH_CAPACITY) return false;
    return p.items[0].def.name === it.def.name;
  }

  /** Put an item into a matching stack, or the first empty pouch. */
  stash(it: WorldItem): boolean {
    const target = this.pouches.find((p) => p.items.length > 0 && this.canAdd(p, it))
      ?? this.pouches.find((p) => p.items.length === 0 && this.canAdd(p, it));
    if (!target) return false;
    target.items.push(it);
    return true;
  }

  /** Take the top item out of a pouch, for a hand to hold. */
  take(i: number): WorldItem | undefined {
    return this.pouches[i]?.items.shift();
  }
}
