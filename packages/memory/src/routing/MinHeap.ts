type Entry<T> = { p: number; v: T };

/** Binary min-heap keyed by a numeric priority. */
export class MinHeap<T> {
  private readonly items: Entry<T>[] = [];

  get size(): number {
    return this.items.length;
  }

  push(priority: number, value: T): void {
    this.items.push({ p: priority, v: value });
    this.siftUp(this.items.length - 1);
  }

  pop(): { priority: number; value: T } | undefined {
    const top = this.items[0];
    const last = this.items.pop();
    if (!top || !last) return undefined;
    if (this.items.length > 0) {
      this.items[0] = last;
      this.siftDown(0);
    }
    return { priority: top.p, value: top.v };
  }

  private priorityAt(i: number): number {
    return this.items[i]?.p ?? Infinity;
  }

  private swap(i: number, j: number): void {
    const a = this.items[i];
    const b = this.items[j];
    if (!a || !b) return;
    this.items[i] = b;
    this.items[j] = a;
  }

  private siftUp(start: number): void {
    let i = start;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.priorityAt(parent) <= this.priorityAt(i)) return;
      this.swap(i, parent);
      i = parent;
    }
  }

  private siftDown(start: number): void {
    let i = start;
    for (;;) {
      const smallest = this.smallestOfFamily(i);
      if (smallest === i) return;
      this.swap(i, smallest);
      i = smallest;
    }
  }

  /** Index of the smallest priority among node `i` and its two children. */
  private smallestOfFamily(i: number): number {
    let smallest = i;
    for (const child of [2 * i + 1, 2 * i + 2]) {
      if (this.priorityAt(child) < this.priorityAt(smallest)) smallest = child;
    }
    return smallest;
  }
}
