// R1-142 (owner decision of 2026-12-28): the 66 OBC communities, in the order of the list on the
// screen. The code is stable text; the English name shows on each page and on the PDF. The names are
// the list of the legacy portal, with its spacing and typing errors repaired. The Board confirms
// the list before the go-live.
export const OBC_COMMUNITIES = [
  { code: 'baishya_kapali', name: 'Baishya Kapali' },
  { code: 'bansi_barman', name: 'Bansi Barman' },
  { code: 'barujibi', name: 'Barujibi' },
  { code: 'betkar', name: 'Betkar (Bentkar)' },
  { code: 'bhar', name: 'Bhar' },
  { code: 'bharbhuja', name: 'Bharbhuja' },
  { code: 'bhujel', name: 'Bhujel' },
  { code: 'bungchheng', name: 'Bungchheng' },
  { code: 'chitrakar', name: 'Chitrakar' },
  { code: 'chowduli', name: 'Chowduli' },
  { code: 'devanga', name: 'Devanga' },
  { code: 'dewan', name: 'Dewan' },
  { code: 'dhanuk', name: 'Dhanuk' },
  { code: 'dhimal', name: 'Dhimal' },
  { code: 'dhunia', name: 'Dhunia' },
  { code: 'fakir_sain', name: 'Fakir, Sain' },
  { code: 'gangot', name: 'Gangot' },
  {
    code: 'goala_gope',
    name: 'Goala, Gope (Pallav Gope, Ballav Gope, Yadav Gope, Gope, Ahir and Yadav)',
  },
  { code: 'hajjam', name: 'Hajjam' },
  { code: 'hawari_dhobi', name: 'Hawari, Dhobi (other than those included in the list of SCs)' },
  { code: 'chasi_kaibartta', name: 'Hele / Halia / Chasi-Kaibartta, Das Kaibartta' },
  { code: 'jogi', name: 'Jogi' },
  { code: 'jolah', name: 'Jolah (Ansari-Momin)' },
  { code: 'kahar', name: 'Kahar' },
  { code: 'kansari', name: 'Kansari' },
  { code: 'kapali', name: 'Kapali' },
  { code: 'karani', name: 'Karani' },
  { code: 'karmakar', name: 'Karmakar' },
  { code: 'kasai', name: 'Kasai' },
  { code: 'keori_koiri', name: 'Keori / Koiri' },
  { code: 'khandait', name: 'Khandait' },
  { code: 'khen', name: 'Khen (Non-Bania category)' },
  { code: 'kosta_kostha', name: 'Kosta / Kostha' },
  { code: 'kumbhakar', name: 'Kumbhakar' },
  { code: 'kurmi', name: 'Kurmi' },
  { code: 'lakhera_laahera', name: 'Lakhera / Laahera' },
  { code: 'malakar', name: 'Malakar' },
  { code: 'mangar', name: 'Mangar' },
  { code: 'moira_modak', name: 'Moira (Halwai), Modak (Halwai)' },
  { code: 'nagar', name: 'Nagar' },
  { code: 'napit', name: 'Napit' },
  { code: 'nashya_sekh', name: 'Nashya-Sekh' },
  { code: 'nembang', name: 'Nembang' },
  { code: 'newar', name: 'Newar' },
  { code: 'pahadia_muslim', name: 'Pahadia Muslim' },
  { code: 'patidar', name: 'Patidar' },
  { code: 'rai', name: 'Rai (including Chamling)' },
  { code: 'raju', name: 'Raju' },
  { code: 'rayeen', name: 'Rayeen (Kunjra)' },
  { code: 'roniwar_rauniyar', name: 'Roniwar / Rauniyar' },
  { code: 'sampang', name: 'Sampang' },
  { code: 'sunuwar', name: 'Sunuwar' },
  { code: 'sarak', name: 'Sarak' },
  { code: 'satchasi', name: 'Satchasi' },
  {
    code: 'sc_converts_to_christianity',
    name: 'Scheduled Castes converts to Christianity and their progeny',
  },
  { code: 'shankakar', name: 'Shankakar' },
  { code: 'shershabadia', name: 'Shershabadia' },
  { code: 'sukli', name: 'Sukli' },
  { code: 'sutradhar', name: 'Sutradhar' },
  { code: 'swarnakar', name: 'Swarnakar' },
  { code: 'tamboli_tamali', name: 'Tamboli / Tamali' },
  { code: 'tanti_tantubaya', name: 'Tanti, Tantubaya' },
  { code: 'teli_kolu', name: 'Teli, Kolu' },
  { code: 'thami', name: 'Thami' },
  { code: 'turha', name: 'Turha' },
  { code: 'yogi_nath', name: 'Yogi, Nath' },
] as const;

export type ObcCommunity = (typeof OBC_COMMUNITIES)[number]['code'];

/** The only category that has an OBC community. */
export const OBC_CATEGORY = 'OBC';

/** True for a code of the list. */
export function isObcCommunity(code: string): code is ObcCommunity {
  return OBC_COMMUNITIES.some((item) => item.code === code);
}

/** The English name of the community, or null for no code or a code that is not in the list. */
export function obcCommunityName(code: string | null | undefined): string | null {
  return OBC_COMMUNITIES.find((item) => item.code === code)?.name ?? null;
}
