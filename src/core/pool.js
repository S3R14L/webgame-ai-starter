/**
 * Generic object pool.
 *
 * Reuses objects instead of allocating new ones every frame, which keeps the
 * garbage collector quiet and avoids frame hitches. Live objects are kept in
 * the `active` array; iterate it backwards when you may release items:
 *
 *   for (let i = pool.active.length - 1; i >= 0; i--) {
 *     if (dead(pool.active[i])) pool.releaseAt(i);
 *   }
 */
export class Pool {
  /**
   * @param {() => T} factory  Creates a fresh object.
   * @param {(obj: T) => void} [reset]  Clears an object when it is released.
   * @param {number} [prewarm=0]  Objects to allocate up front.
   * @template T
   */
  constructor(factory, reset = noop, prewarm = 0) {
    this._factory = factory;
    this._reset = reset;
    this._free = [];
    /** @type {T[]} */
    this.active = [];
    for (let i = 0; i < prewarm; i++) this._free.push(factory());
  }

  /** Number of live objects. */
  get size() {
    return this.active.length;
  }

  /** Take an object from the pool (allocates only if the pool is empty). */
  acquire() {
    const obj = this._free.length > 0 ? this._free.pop() : this._factory();
    this.active.push(obj);
    return obj;
  }

  /** Release the live object at `index` (O(1) swap-remove; order is not kept). */
  releaseAt(index) {
    const active = this.active;
    const obj = active[index];
    const last = active.pop();
    if (index < active.length) active[index] = last;
    this._reset(obj);
    this._free.push(obj);
  }

  /** Release every live object. */
  releaseAll() {
    while (this.active.length > 0) this.releaseAt(this.active.length - 1);
  }
}

function noop() {}
