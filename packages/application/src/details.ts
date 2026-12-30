// R1-153: the certificate details. The key `details` of a document names its fields. All detail
// fields are in 1 section of the form (checked by @prb/rules), and the pages show them with the
// documents.

/** The parts of a configuration or of a view that name the details. */
interface DetailsSource {
  form: { fields: readonly { id: string; section: string }[] };
  documents: readonly { details?: readonly string[] | undefined }[];
}

/** The ids of all detail fields. */
export function detailFieldsOf(source: Pick<DetailsSource, 'documents'>): Set<string> {
  return new Set(source.documents.flatMap((document) => document.details ?? []));
}

/** The section of the details, or null when no document has details. */
export function detailsSectionOf(source: DetailsSource): string | null {
  const details = detailFieldsOf(source);
  return source.form.fields.find((field) => details.has(field.id))?.section ?? null;
}

/** The 3 details that the pages and the PDF know. */
export interface DetailColumns<F> {
  number?: F;
  date?: F;
  authority?: F;
}

/**
 * The details of a document by their meaning: its date field is the issue date, its first other
 * field is the number, and the next one is the issuing authority. `fields`: in the order of the key
 * `details`, also when some of them do not show.
 */
export function detailColumnsOf<F extends { type: string }>(
  fields: readonly F[],
): DetailColumns<F> {
  const date = fields.find((field) => field.type === 'date');
  const [number, authority] = fields.filter((field) => field.type !== 'date');
  return {
    ...(number === undefined ? {} : { number }),
    ...(date === undefined ? {} : { date }),
    ...(authority === undefined ? {} : { authority }),
  };
}
