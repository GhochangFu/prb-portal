/**
 * The type of `import.meta.glob` of Vite, for the 1 form that the vector tests use. Vite (and thus
 * Vitest in Node and in the browser) replaces the call with the text of each file.
 */
interface ImportMeta {
  glob(
    pattern: string,
    options: { query: '?raw'; import: 'default'; eager: true },
  ): Record<string, string>;
}
