/**
 * The type of `import.meta.glob` of Vite, for the 1 form that the browser test uses. Vite (and thus
 * Vitest in the browser) replaces the call with the text of each file.
 */
interface ImportMeta {
  glob(
    pattern: string,
    options: { query: '?raw'; import: 'default'; eager: true },
  ): Record<string, string>;
}
