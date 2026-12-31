// The 320 px reflow check of TC-R1-38-76 (WCAG 1.4.10). The e2e tests run the function in the
// browser with page.evaluate(findReflowProblems, 320). Playwright sends the text of the function,
// so the function uses nothing from outside its body.

/** Returns one text for each problem. An empty array: no content is lost at this width. */
export function findReflowProblems(maxWidth: number): string[] {
  const problems: string[] = [];
  const name = (element: Element): string =>
    element.tagName.toLowerCase() + (element.id === '' ? '' : `#${element.id}`);

  const pageWidth = document.documentElement.scrollWidth;
  if (pageWidth > maxWidth) {
    problems.push(`document: scrollWidth ${pageWidth} > ${maxWidth}`);
  }

  for (const element of Array.from(document.body.querySelectorAll('*'))) {
    // An element inside a scroll region can be wider: the region scrolls (a wide table).
    if (element.parentElement?.closest('[role="region"][tabindex="0"]')) continue;
    // The bar with the groups of the console slides sideways on a phone (R1-161, owner answer Q2).
    // Each group is also in the menu, and the focus brings a link of the bar on the screen.
    if (element.parentElement?.closest('.rb-console-groups ul')) continue;
    const box = element.getBoundingClientRect();
    // Not visible, or visually hidden text for a screen reader (1 x 1 px).
    if (box.width <= 1 || box.height <= 1) continue;
    const computed = getComputedStyle(element);
    if (computed.visibility === 'hidden') continue;

    if (box.right > maxWidth + 0.5) {
      problems.push(`${name(element)}: right ${Math.round(box.right)} > ${maxWidth}`);
    }
    const hasText = Array.from(element.childNodes).some(
      (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== '',
    );
    const clips = [computed.overflow, computed.overflowX].includes('hidden');
    if (hasText && clips && element.scrollWidth > element.clientWidth) {
      problems.push(
        `${name(element)}: text cut (scrollWidth ${element.scrollWidth} > clientWidth ${element.clientWidth})`,
      );
    }
  }
  return problems;
}
