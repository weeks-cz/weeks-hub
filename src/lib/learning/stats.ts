/**
 * Čísla z učebny pro Admin → Learning. Čisté funkce bez importů, aby šly
 * pustit v testu samy (`npm test`).
 *
 * `lesson_start` je jen OTEVŘENÁ stránka a vyrobí ho i robot. Skutečný začátek
 * je `lesson_engaged` (první klepnutí v lekci), ten se ale posílá až od PR 7
 * ve weeks-iot a jen u nepřihlášených.
 */

export const LEKCE_1 = 'rozsvit-ledku';
export const KURZ_1 = 'iot';
export const KURZ_2 = 'iot-2';
export const LEKCE_1_KURZU_2 = 'stmivac';

const DEN = 86_400_000;
/** Kratší návštěva přímo na lekci bez další události = otisk robota. */
const ROBOT_MS = 5_000;
const ROBOT_TYPY = new Set(['visit_first', 'lesson_start', 'course_start']);
/** Kolik zdrojů vypsat, zbytek se sečte do jednoho řádku. */
const MAX_ZDROJU = 10;

export type Udalost = {
  type: string;
  parent_id: string | null;
  anon_id: string | null;
  created_at: string;
  lesson: string | null;
  course: string | null;
  path: string | null;
  referrer: string | null;
  utm_source: string | null;
  utm_campaign: string | null;
};

export type Registrace = {
  onboarding_completed_at: string | null;
  utm_source: string | null;
  utm_campaign: string | null;
};

export type Zdroj = {
  source: string | null;
  campaign: string | null;
  /** Součet zdrojů, které se nevešly do výpisu. */
  ostatni?: boolean;
  navstevy: number;
  zacatky: number;
  registrace: number;
};

export type CislaKurzu = {
  ucilo7: number;
  dokonceno7: number;
  zacaloL1: number;
  dokonciloL1: number;
  topLekce: [string, number][];
};

type Clovek = { udalosti: Udalost[]; vstup: Udalost | null; robot: boolean };

const cas = (u: Udalost) => Date.parse(u.created_at);
const kurz = (u: Udalost) => u.course ?? KURZ_1;

/** Stejný otisk jako `lekce1-roboti.sql`, podle kterého vyšlo 21 z 39. */
function jeRobot(udalosti: Udalost[], vstup: Udalost | null) {
  if (!vstup) return false;
  const casy = udalosti.map(cas);
  const lekce = new Set(udalosti.filter((u) => u.type === 'lesson_start').map((u) => u.lesson));
  const cesta = (vstup.path ?? '').split('?')[0].replace(/\/+$/, '');
  return (
    lekce.size === 1 &&
    udalosti.every((u) => !u.parent_id && ROBOT_TYPY.has(u.type)) &&
    /^\/kurz\/.*\//.test(cesta) &&
    !vstup.utm_source &&
    !/^https?:\/\/[^/:?#]/.test(vstup.referrer ?? '') &&
    Math.max(...casy) - Math.min(...casy) < ROBOT_MS
  );
}

/** Poskládá události podle návštěvníka a vynechá tým. */
function lide(udalosti: Udalost[], interni: ReadonlySet<string>): Clovek[] {
  const podle = new Map<string, Udalost[]>();
  for (const u of udalosti) {
    // anon_id první: učebna ho posílá i u přihlášeného, takže se člověk
    // registrací nerozdělí na dva. Serverové události bez obojího vynecháme.
    const kdo = u.anon_id ?? u.parent_id;
    if (!kdo) continue;
    const seznam = podle.get(kdo);
    if (seznam) seznam.push(u);
    else podle.set(kdo, [u]);
  }
  return [...podle.values()]
    .filter((us) => !us.some((u) => u.parent_id && interni.has(u.parent_id)))
    .map((us) => {
      const vstup = us
        .filter((u) => u.type === 'visit_first')
        .reduce<Udalost | null>((a, u) => (a && cas(a) <= cas(u) ? a : u), null);
      return { udalosti: us, vstup, robot: jeRobot(us, vstup) };
    });
}

/**
 * Dokládá událost, že člověk lekci opravdu začal?
 * S účtem a před `odkdyPresne` stačí otevření (bez robotů), jinak první akce.
 * Kdo lekci dokončil, ten ji začal vždycky.
 */
function jeZacatek(u: Udalost, clovek: Clovek, odkdyPresne: number | null) {
  if (u.type === 'lesson_engaged' || u.type === 'lesson_complete') return true;
  if (u.type !== 'lesson_start') return false;
  if (u.parent_id) return true;
  return !clovek.robot && (odkdyPresne === null || cas(u) < odkdyPresne);
}

export function spocitejLearning(vstup: {
  /** Všechny události za 30 dní, všech typů – otisk robota potřebuje celou návštěvu. */
  udalosti: Udalost[];
  /** Rodiče bez týmu. */
  registrace: Registrace[];
  /** Id účtů týmu, jejich návštěvy se nepočítají. */
  interni: ReadonlySet<string>;
  /** První `lesson_engaged` v databázi, `null` dokud žádná není. */
  odkdyPresne: string | null;
  ted: number;
}) {
  const od7 = vstup.ted - 7 * DEN;
  const od30 = vstup.ted - 30 * DEN;
  const presne = vstup.odkdyPresne ? Date.parse(vstup.odkdyPresne) : null;
  const vsichni = lide(vstup.udalosti, vstup.interni);

  const zacal = (c: Clovek, kde: (u: Udalost) => boolean) =>
    c.udalosti.some((u) => kde(u) && jeZacatek(u, c, presne));

  const cislaKurzu = (slug: string, prvniLekce: string): CislaKurzu => {
    const zacaliL1 = vsichni.filter((c) =>
      zacal(c, (u) => u.lesson === prvniLekce && kurz(u) === slug),
    );
    const hotovo7 = vsichni
      .flatMap((c) => c.udalosti)
      .filter((u) => u.type === 'lesson_complete' && kurz(u) === slug && cas(u) >= od7);
    const pocty = new Map<string, number>();
    for (const u of hotovo7) if (u.lesson) pocty.set(u.lesson, (pocty.get(u.lesson) ?? 0) + 1);
    return {
      ucilo7: vsichni.filter((c) => zacal(c, (u) => kurz(u) === slug && cas(u) >= od7)).length,
      dokonceno7: hotovo7.length,
      zacaloL1: zacaliL1.length,
      dokonciloL1: zacaliL1.filter((c) =>
        c.udalosti.some(
          (u) => u.type === 'lesson_complete' && u.lesson === prvniLekce && kurz(u) === slug,
        ),
      ).length,
      topLekce: [...pocty].sort((a, b) => b[1] - a[1]).slice(0, 10),
    };
  };

  const zdroje = new Map<string, Zdroj>();
  const zdroj = (source: string | null, campaign: string | null) => {
    const klic = JSON.stringify([source || null, campaign || null]);
    let z = zdroje.get(klic);
    if (!z) {
      z = { source: source || null, campaign: campaign || null, navstevy: 0, zacatky: 0, registrace: 0 };
      zdroje.set(klic, z);
    }
    return z;
  };
  for (const c of vsichni) {
    if (!c.vstup || c.robot) continue;
    const z = zdroj(c.vstup.utm_source, c.vstup.utm_campaign);
    z.navstevy += 1;
    if (zacal(c, () => true)) z.zacatky += 1;
  }
  for (const r of vstup.registrace) {
    if (r.onboarding_completed_at && Date.parse(r.onboarding_completed_at) >= od30) {
      zdroj(r.utm_source, r.utm_campaign).registrace += 1;
    }
  }

  return {
    kurz1: cislaKurzu(KURZ_1, LEKCE_1),
    kurz2: cislaKurzu(KURZ_2, LEKCE_1_KURZU_2),
    zdroje: zkratZdroje([...zdroje.values()]),
  };
}

function zkratZdroje(zdroje: Zdroj[]): Zdroj[] {
  zdroje.sort((a, b) => b.navstevy - a.navstevy || b.registrace - a.registrace);
  if (zdroje.length <= MAX_ZDROJU) return zdroje;
  const zbytek = zdroje.slice(MAX_ZDROJU - 1);
  const soucet = (co: 'navstevy' | 'zacatky' | 'registrace') => zbytek.reduce((s, z) => s + z[co], 0);
  return [
    ...zdroje.slice(0, MAX_ZDROJU - 1),
    {
      source: null,
      campaign: null,
      ostatni: true,
      navstevy: soucet('navstevy'),
      zacatky: soucet('zacatky'),
      registrace: soucet('registrace'),
    },
  ];
}

/** Jedna věta k číslu: co je „začátek“ a odkdy se měří přesněji. */
export function vetaZacatku(odkdyPresne: string | null, ted: number) {
  if (!odkdyPresne) {
    return 'Začátek je zatím otevřená lekce bez robotů, první akce v lekci se ještě neměří.';
  }
  const od = Date.parse(odkdyPresne);
  if (od < ted - 30 * DEN) return 'Začátek je první akce v lekci, u lidí s účtem otevřená lekce.';
  // Vercel běží v UTC, datum patří do českého dne. Mezera v „30. 12.“ se nesmí zalomit.
  const den = new Intl.DateTimeFormat('cs-CZ', {
    day: 'numeric',
    month: 'numeric',
    timeZone: 'Europe/Prague',
  })
    .format(od)
    .replace(/\s/g, '\u00a0');
  return `Začátek je od ${den} první akce v lekci, předtím a u lidí s účtem otevřená lekce bez robotů.`;
}
