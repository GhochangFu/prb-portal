// The computed sizes of a shell page (R1-58, TC-R1-58-09 and TC-R1-58-10). The same file text is in
// apps/ui-gallery/e2e/sizes.ts and apps/console/e2e/sizes.ts. Playwright sends the text of
// readShellSizes to the page, so the function uses nothing from outside its body.
import { readFileSync, writeFileSync } from 'node:fs';
import { expect } from '@playwright/test';

export interface ShellSizes {
  /** getPropertyValue('--container-max') on .rb-root. */
  containerMax: string;
  /** getPropertyValue('--control-h') on .rb-root. */
  controlH: string;
  /** The font-size of .rb-root. */
  rootFontSize: string;
  /** The className of .rb-root. */
  rootClass: string;
  /** The number of .rb-portal elements. */
  portalCount: number;
  /** The box height of the first header bar. */
  headerHeight: number;
  headerPaddingBottom: string;
  /** The box height of the banner. */
  bannerHeight: number;
  /** Top, right, bottom, left padding of main#main. */
  mainPadding: string[];
  /** The max-width of each child of .rb-console-main ([] if there is none). */
  mainChildMaxWidth: string[];
  /** Each visible input, select and .rb-btn. */
  controls: { name: string; height: number; fontSize: string }[];
  /** The font-size of each .rb-label. */
  labels: string[];
  /** The font-size of each .rb-hint. */
  hints: string[];
}

export function readShellSizes(): ShellSizes {
  const round = (value: number): number => Math.round(value * 100) / 100;
  const root = document.querySelector('.rb-root');
  if (root === null) throw new Error('no .rb-root');
  const rootStyle = getComputedStyle(root);
  const header = document.querySelector('.rb-header, .rb-console-head');
  const banner = document.querySelector('header.rb-banner, header.rb-console-head');
  const main = document.querySelector('main#main');
  const mainStyle = main === null ? undefined : getComputedStyle(main);
  const visible = (element: Element): boolean => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return (
      rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none'
    );
  };
  const controls = Array.from(document.querySelectorAll('input, select, .rb-btn'))
    .filter(visible)
    .map((element) => {
      const name = [
        element.tagName.toLowerCase(),
        element.getAttribute('type') ?? '',
        element.id,
        element.getAttribute('name') ?? '',
        element.textContent.trim().slice(0, 40),
      ].join(' ');
      return {
        name,
        height: round(element.getBoundingClientRect().height),
        fontSize: getComputedStyle(element).fontSize,
      };
    });
  return {
    containerMax: rootStyle.getPropertyValue('--container-max').trim(),
    controlH: rootStyle.getPropertyValue('--control-h').trim(),
    rootFontSize: rootStyle.fontSize,
    rootClass: root.className,
    portalCount: document.querySelectorAll('.rb-portal').length,
    headerHeight: header === null ? 0 : round(header.getBoundingClientRect().height),
    headerPaddingBottom: header === null ? '' : getComputedStyle(header).paddingBottom,
    bannerHeight: banner === null ? 0 : round(banner.getBoundingClientRect().height),
    mainPadding:
      mainStyle === undefined
        ? []
        : [
            mainStyle.paddingTop,
            mainStyle.paddingRight,
            mainStyle.paddingBottom,
            mainStyle.paddingLeft,
          ],
    mainChildMaxWidth: Array.from(document.querySelectorAll('.rb-console-main > *')).map(
      (element) => getComputedStyle(element).maxWidth,
    ),
    controls,
    labels: Array.from(document.querySelectorAll('.rb-label')).map(
      (element) => getComputedStyle(element).fontSize,
    ),
    hints: Array.from(document.querySelectorAll('.rb-hint')).map(
      (element) => getComputedStyle(element).fontSize,
    ),
  };
}

/** True when the spec records the baseline file (R1_58_RECORD=1) and does not compare. */
export const RECORD = process.env.R1_58_RECORD === '1';

/**
 * Compares the record with the baseline file, or writes the file in record mode. The file was
 * recorded on the tree before the R1-58 change.
 */
export function compareWithBaseline(file: URL, record: Record<string, ShellSizes>): void {
  if (RECORD) {
    writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
    return;
  }
  const baseline = JSON.parse(readFileSync(file, 'utf8')) as Record<string, ShellSizes>;
  expect(record).toEqual(baseline);
}
