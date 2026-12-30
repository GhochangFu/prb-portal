'use client';
// The memory of the files of the page (memory.ts) for its parts. ApplyLive gives it: it stays while
// the steps change.
import { createContext, useContext, useState } from 'react';
import { createFileMemory, type FileMemory } from './memory';

export const FileMemoryContext = createContext<FileMemory | null>(null);

/** The memory of the page, or an own one for a part that is not in ApplyLive. */
export function useFileMemory(): FileMemory {
  const [own] = useState(() => createFileMemory());
  return useContext(FileMemoryContext) ?? own;
}
