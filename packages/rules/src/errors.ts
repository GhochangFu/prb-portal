import { LIMITS } from './limits.js';
import type { RuleError } from './types.js';

/** A list of errors. `sorted` gives them by path, then by code, in UTF-16 code unit order. */
export class ErrorList {
  private readonly items: RuleError[] = [];

  add(path: string, code: string, params: Record<string, unknown> = {}): void {
    this.items.push({ path, code, params });
  }

  /** The number of errors. */
  get size(): number {
    return this.items.length;
  }

  /** True when an error with `code` is at `path` or at a path above it. */
  hasCodeAtOrAbove(code: string, path: string): boolean {
    return this.items.some(
      (item) =>
        item.code === code &&
        (item.path === path ||
          item.path === '' ||
          path.startsWith(`${item.path}.`) ||
          path.startsWith(`${item.path}[`)),
    );
  }

  /** Removes all errors with a code other than `code`. */
  keepOnly(code: string): void {
    const kept = this.items.filter((item) => item.code === code);
    this.items.length = 0;
    this.items.push(...kept);
  }

  /** Removes all errors. */
  clear(): void {
    this.items.length = 0;
  }

  /** Adds all errors of another list. */
  merge(other: ErrorList): void {
    for (const item of other.items) {
      this.items.push(item);
    }
  }

  sorted(): RuleError[] {
    return [...this.items].sort((a, b) => {
      if (a.path !== b.path) {
        return a.path < b.path ? -1 : 1;
      }
      if (a.code !== b.code) {
        return a.code < b.code ? -1 : 1;
      }
      return 0;
    });
  }
}

/** The path of the key `key` of the node at `parent`. The root path is the empty text. */
export function childPath(parent: string, key: string): string {
  return parent === '' ? key : `${parent}.${key}`;
}

/** The path of the entry `index` of the list at `parent`. */
export function indexPath(parent: string, index: number): string {
  return `${parent}[${String(index)}]`;
}

/** The text itself when it has 64 UTF-16 units or less. Else `undefined`. */
export function echo(value: unknown): string | undefined {
  return typeof value === 'string' && value.length <= LIMITS.echoLength ? value : undefined;
}

/** The path of a key that comes from the input. A key longer than 64 units gives the parent. */
export function keyPath(parent: string, key: string): string {
  return echo(key) === undefined ? parent : childPath(parent, key);
}
