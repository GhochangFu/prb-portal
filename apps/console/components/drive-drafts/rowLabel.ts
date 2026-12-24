// The label of an input in the fieldset of its row: 'total' -> 'Total'. The legend has the row.
export const rowLabel = (label: string): string =>
  `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
