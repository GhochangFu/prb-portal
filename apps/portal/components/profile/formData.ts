// The text value of a field of a form. A missing field (for example a radio group with no
// choice) gives ''.
export function textOf(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
}
