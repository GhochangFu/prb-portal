// The current texts of the upload declarations (R1-60 planner decision P2): the text key and the
// text version of each declaration. get() gives DECLARATION_TEXTS of @prb/application. Only a
// test calls use(): it sets a newer text version (TC-R1-60-47 (g), TC-R1-60-55).
import { DECLARATION_TEXTS, type DeclarationTexts } from '@prb/application';

export class DeclarationTextsHolder {
  #texts: DeclarationTexts = DECLARATION_TEXTS;

  /** The current texts. */
  get(): DeclarationTexts {
    return this.#texts;
  }

  /** Tests only: other current texts. */
  use(texts: DeclarationTexts): void {
    this.#texts = texts;
  }
}
