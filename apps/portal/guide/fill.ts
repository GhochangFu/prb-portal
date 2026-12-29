// Fills the controls of a page with the values of the drive file (R1-144). An answer can show or
// load other controls, so the page is read again after each one.
import type { Page } from '@playwright/test';
import { missingAnswer, type Answers } from './drive-file.ts';
import { readControls, type Control } from './page-fields.ts';

const WAIT_MS = 200;
/** The longest wait for a list that loads after another answer. */
const LIST_MS = 15_000;

function optionOf(control: Control, value: string): string | undefined {
  return control.options.find((option) => option.value === value || option.label === value)?.value;
}

async function fillOne(
  page: Page,
  root: string,
  control: Control,
  value: string,
): Promise<boolean> {
  const named = page.locator(root).locator(`[name="${control.name}"]`);
  switch (control.kind) {
    case 'date': {
      const [year = '', month = '', day = ''] = value.split('-');
      for (const [part, text] of Object.entries({ day, month, year })) {
        await page.locator(root).locator(`[name="${control.name}-${part}"]`).fill(text);
      }
      return true;
    }
    case 'select':
    case 'radio': {
      const option = optionOf(control, value);
      if (option === undefined) return false;
      if (control.kind === 'select') await named.selectOption(option);
      else await page.locator(root).locator(`[name="${control.name}"][value="${option}"]`).check();
      return true;
    }
    case 'checkbox':
      for (const box of await named.all()) await box.setChecked(value === 'true');
      return true;
    case 'text':
      await named.fill(value);
      return true;
  }
}

/**
 * Gives each control of the area its value and returns the names that it used. A required control
 * with no value stops the script: the message has its label and its options.
 */
export async function fillArea(page: Page, root: string, values: Answers): Promise<string[]> {
  const done = new Set<string>();
  let end = Date.now() + LIST_MS;
  for (;;) {
    const open = (await readControls(page, root)).filter(
      ({ name }) => !done.has(name) && Object.hasOwn(values, name),
    );
    let changed = false;
    for (const control of open) {
      if (control.disabled) continue;
      if (await fillOne(page, root, control, String(values[control.name]))) {
        done.add(control.name);
        changed = true;
        break;
      }
    }
    if (changed) {
      end = Date.now() + LIST_MS;
      continue;
    }
    if (open.length === 0) break;
    if (Date.now() > end) {
      const [first] = open;
      if (first === undefined) break;
      throw new Error(
        `The value of the drive file for "${first.name}" is not in its list. ${missingAnswer({
          id: first.name,
          label: first.label,
          options: first.options.map(({ label }) => label),
        })}`,
      );
    }
    await page.waitForTimeout(WAIT_MS);
  }
  const empty = (await readControls(page, root)).filter(
    ({ required, filled, disabled }) => required && !filled && !disabled,
  );
  if (empty.length > 0) {
    throw new Error(
      empty
        .map(({ name, label, options }) =>
          missingAnswer({ id: name, label, options: options.map((option) => option.label) }),
        )
        .join('\n'),
    );
  }
  return [...done];
}
