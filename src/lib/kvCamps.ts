// Statická KV nabídka pro display labels + kapacitu (registrations ukládá jen ids).
// Zrcadlí KV config z weeks_web (src/lib/locations.ts). KV nabídka je malá a stabilní.

export interface KvProgramInfo {
  name: string;
  capacity: number;
  price: number;
}

export const KV_PROGRAMS: Record<string, KvProgramInfo> = {
  'letni-primestsky': { name: 'Letní příměstský tábor', capacity: 15, price: 4990 },
  'mix': { name: 'Víkendový tábor chytrých technologií', capacity: 15, price: 2990 },
  // Od léta 2027 web zapisuje do `program` id tábora (turnus.taborIds[0] ve weeks_web).
  // Starší id zůstává: přihlášky z doby před přejmenováním (20. 11. 2026) ho nesou dál.
  'chytre-technologie': { name: 'Tábor chytrých technologií', capacity: 15, price: 5990 },
  // Jména zrcadlí `name` táborů ve weeks_web (src/lib/tabory.ts). Kapacitu tu
  // nečti — patří turnusu (TURNUSY_V_PRODEJI), tohle je jen záloha pro starý řádek.
  '3d-tisk-a-elektronika': { name: 'Tábor 3D tisku a elektroniky', capacity: 15, price: 5990 },
  'game-dev': { name: 'Tábor herního vývoje', capacity: 15, price: 5990 },
  'umela-inteligence': { name: 'Tábor AI a chytré elektroniky', capacity: 15, price: 5990 },
  'webovy-tabor': { name: 'Tábor webových technologií', capacity: 15, price: 5990 },
};

export const KV_LOCATIONS: Record<string, string> = {
  'karlovy-vary': 'Karlovy Vary',
  'praha': 'Praha',
};

export interface TurnusVProdeji {
  termId: string;
  program: string;
  locationId: string;
  start: string;
  end: string;
  /** Kapacita turnusu — Lehovec má 31 míst (PC v učebně), ostatní 15. */
  capacity: number;
  priceKc: number;
  /** Místo konání pro sekci Tábory (venue `name` + `city` z cities.ts ve weeks_web). */
  venue: string;
}

const BRECTANOVA = 'ZŠ Břečťanová, Praha 10 – Záběhlice';
const FABLAB = 'FabLab VARY&TE, Stará Role';

/**
 * Turnusy, které jsou na weeks.cz v prodeji — Registrace je ukáže i bez
 * jediné přihlášky. Skupiny se jinak skládají jen z registrací, takže
 * otevřený turnus bez přihlášek v hubu nebyl vůbec vidět.
 * Zrcadlí `TURNUSY` ve weeks_web (src/lib/turnusy.ts), stav `otevreno`.
 * Nic tu nehlídá shodu s webem: nový turnus na webu = nový řádek tady.
 */
export const TURNUSY_V_PRODEJI: TurnusVProdeji[] = [
  { termId: 'praha-2027-herni-vyvoj', program: 'game-dev', locationId: 'praha', start: '2027-07-12', end: '2027-07-16', capacity: 15, priceKc: 5990, venue: BRECTANOVA },
  { termId: 'praha-2027-3d-tisk', program: '3d-tisk-a-elektronika', locationId: 'praha', start: '2027-07-19', end: '2027-07-23', capacity: 31, priceKc: 5990, venue: 'ZŠ Chvaletická, Praha 9 – Lehovec' },
  { termId: 'praha-2027-umela-inteligence', program: 'umela-inteligence', locationId: 'praha', start: '2027-07-26', end: '2027-07-30', capacity: 15, priceKc: 5990, venue: BRECTANOVA },
  { termId: 'praha-2027-webove-technologie', program: 'webovy-tabor', locationId: 'praha', start: '2027-07-26', end: '2027-07-30', capacity: 15, priceKc: 5990, venue: BRECTANOVA },
  { termId: 'kv-2027-cervenec', program: '3d-tisk-a-elektronika', locationId: 'karlovy-vary', start: '2027-07-26', end: '2027-07-30', capacity: 15, priceKc: 5990, venue: FABLAB },
  { termId: 'kv-2027-srpen', program: '3d-tisk-a-elektronika', locationId: 'karlovy-vary', start: '2027-08-02', end: '2027-08-06', capacity: 15, priceKc: 5990, venue: FABLAB },
];

export function programName(id: string): string {
  return KV_PROGRAMS[id]?.name ?? id;
}

export function programCapacity(id: string): number {
  return KV_PROGRAMS[id]?.capacity ?? 0;
}

export function locationName(id: string): string {
  return KV_LOCATIONS[id] ?? id;
}

/** Věk v letech k referenčnímu datu (default dnes). */
export function ageFromBirthdate(birthdateIso: string, ref: Date = new Date()): number {
  const b = new Date(birthdateIso);
  let age = ref.getFullYear() - b.getFullYear();
  const m = ref.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && ref.getDate() < b.getDate())) age--;
  return age;
}

/** Lidský label termínu, např. "1.–2. 8. 2026". */
export function termLabel(startIso: string, endIso: string): string {
  const s = new Date(startIso);
  const e = new Date(endIso);
  const d = (x: Date) => `${x.getDate()}. ${x.getMonth() + 1}.`;
  if (startIso === endIso) return `${d(s)} ${s.getFullYear()}`;
  return `${s.getDate()}.–${d(e)} ${e.getFullYear()}`;
}
