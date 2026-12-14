// The sizes of a portal page that R1-59 must not change (TC-R1-59-45). Playwright sends the
// function text to the page, so the function uses no import and no outer name.

export interface PageSizes {
  /** The number of .rb-compact elements. */
  compactCount: number;
  /** The box height of the first visible input[type="text"] in main. */
  inputHeight: number | null;
  /** The font-size of the first .rb-label in main. */
  labelFontSize: string | null;
  /** The font-size of main. */
  bodyFontSize: string;
  /** The padding of the first .rb-panel-body or .rb-card in main. */
  cardPadding: string | null;
}

export function readPageSizes(): PageSizes {
  const main = document.querySelector('main');
  if (main === null) throw new Error('no main');
  const inputs = Array.from(main.querySelectorAll<HTMLInputElement>('input[type="text"]'));
  const input = inputs.find((element) => element.getClientRects().length > 0);
  const label = main.querySelector('.rb-label');
  const card = main.querySelector('.rb-panel-body, .rb-card');
  return {
    compactCount: document.querySelectorAll('.rb-compact').length,
    inputHeight: input === undefined ? null : input.getBoundingClientRect().height,
    labelFontSize: label === null ? null : getComputedStyle(label).fontSize,
    bodyFontSize: getComputedStyle(main).fontSize,
    cardPadding: card === null ? null : getComputedStyle(card).padding,
  };
}
