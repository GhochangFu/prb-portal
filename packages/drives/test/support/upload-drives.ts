// The synthetic drives of R1-15: copies of `drives/wbp_cons_2024/v1.json` with upload rules.
import { getAt, setAt } from './edit.js';
import type { JsonObject } from './edit.js';
import { driveText } from './files.js';

export const UPLOADS_V1 = {
  photo: {
    contentTypes: ['image/jpeg'],
    minKb: 10,
    maxKb: 50,
    widthPx: 138,
    heightPx: 177,
  },
  signature: {
    contentTypes: ['image/jpeg'],
    minKb: 10,
    maxKb: 30,
    widthPx: 350,
    heightPx: 90,
  },
  documents: { contentTypes: ['application/pdf'], minKb: 100, maxKb: 300 },
};

/** The 4 documents of `t_docs_2024` (`exsm_cert` has its own limits). */
export const DOCS_2024 = [
  {
    id: 'madhyamik_admit',
    label: { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' },
  },
  {
    id: 'caste_cert',
    label: { en: 'Caste certificate', bn: 'জাতি শংসাপত্র' },
    requiredIf: { op: 'in', field: 'category', values: ['C', 'T', 'O'] },
  },
  {
    id: 'msp_cert',
    label: { en: 'MSP certificate', bn: 'এমএসপি শংসাপত্র' },
    requiredIf: { op: 'is_true', field: 'msp' },
  },
  {
    id: 'exsm_cert',
    label: {
      en: 'Ex-serviceman discharge certificate',
      bn: 'প্রাক্তন সেনাকর্মীর ডিসচার্জ শংসাপত্র',
    },
    requiredIf: { op: 'eq', field: 'service_group', value: 'E' },
    contentTypes: ['application/pdf', 'image/jpeg'],
    minKb: 50,
    maxKb: 500,
  },
];

/** A copy of `wbp_cons_2024` v1 with another drive code and version. */
function copyAs(code: string, version: number): JsonObject {
  const config = JSON.parse(driveText('wbp_cons_2024')) as JsonObject;
  setAt(config, 'driveCode', code);
  setAt(config, 'version', version);
  setAt(config, 'rules.version', `${code}.v${String(version)}`);
  return config;
}

/** `t_upload_2024` as an object. `version` 2 has `photo.maxKb` 60. */
export function uploadDrive(version = 1): JsonObject {
  const config = copyAs('t_upload_2024', version);
  setAt(config, 'uploads', JSON.parse(JSON.stringify(UPLOADS_V1)));
  if (version === 2) {
    setAt(config, 'uploads.photo.maxKb', 60);
  }
  return config;
}

/** `t_sign_old_2024`: `t_upload_2024` with an older signature rule. */
export function signOldDrive(): JsonObject {
  const config = copyAs('t_sign_old_2024', 1);
  setAt(config, 'uploads', JSON.parse(JSON.stringify(UPLOADS_V1)));
  setAt(config, 'uploads.signature', {
    contentTypes: ['image/jpeg'],
    minKb: 5,
    maxKb: 20,
    widthPx: 350,
    heightPx: 63,
  });
  return config;
}

/** `t_docs_2024`: no `uploads`, 4 documents. */
export function docsDrive(): JsonObject {
  const config = copyAs('t_docs_2024', 1);
  setAt(config, 'rules.documents', JSON.parse(JSON.stringify(DOCS_2024)));
  return config;
}

/** The file text and the file path of a drive object. */
export function fileOf(config: JsonObject): { bytes: Uint8Array; path: string; text: string } {
  const code = String(getAt(config, 'driveCode'));
  const version = String(getAt(config, 'version'));
  const text = `${JSON.stringify(config, null, 2)}\n`;
  return { bytes: new TextEncoder().encode(text), path: `${code}/v${version}.json`, text };
}
