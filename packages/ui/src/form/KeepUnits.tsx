// A text with its numbers and their units on 1 line (R1-97 Task C4): "300 KB", "138 × 177 pixels" and
// "3.5 cm × 4.5 cm" do not break in the middle. The text does not change.
import type { ReactElement } from 'react';

// 1 number with a unit, or 2 numbers with a sign between them and a unit; then the point or the comma
// after them, so that it does not stand alone on the next line.
const NUMBER_UNIT =
  /([0-9০-৯][0-9০-৯.]*(?: [\p{L}\p{M}]+)? × [0-9০-৯][0-9০-৯.]* [\p{L}\p{M}]+[.,;।]?|[0-9০-৯][0-9০-৯.]* [\p{L}\p{M}]+[.,;।]?)/u;

export function KeepUnits({ text }: { text: string }): ReactElement {
  return (
    <>
      {text.split(NUMBER_UNIT).map((part, index) =>
        // The split gives the parts of the pattern at the odd places.
        index % 2 === 1 ? (
          <span key={`${String(index)}-${part}`} className="rb-keep">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}
