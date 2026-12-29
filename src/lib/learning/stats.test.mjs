import test from 'node:test';
import assert from 'node:assert/strict';
import { spocitejLearning, vetaZacatku } from './stats.ts';

const TED = Date.parse('2026-12-29T12:00:00Z');
const DEN = 86_400_000;
const pred = (dni, s = 0) => new Date(TED - dni * DEN + s * 1000).toISOString();
const u = (anon_id, type, created_at, dalsi = {}) => ({
  anon_id, type, created_at, parent_id: null, lesson: null, course: null,
  path: null, referrer: null, utm_source: null, utm_campaign: null, ...dalsi,
});
const L1 = { lesson: 'rozsvit-ledku', course: 'iot' };
const PRIMO = { path: '/kurz/iot/rozsvit-ledku' };
const spocitej = (udalosti, dalsi = {}) =>
  spocitejLearning({ udalosti, registrace: [], interni: new Set(), odkdyPresne: null, ted: TED, ...dalsi });
/** Návštěva přímo na lekci, která za 0,1 s skončí. */
const robot = (id, dni, vstup = {}) => [
  u(id, 'visit_first', pred(dni), { ...PRIMO, ...vstup }),
  u(id, 'lesson_start', pred(dni, 0.1), L1),
];

test('otisk robota se nepočítá do lekce, týdne ani zdrojů', () => {
  const r = spocitej(robot('r', 2));
  assert.equal(r.kurz1.zacaloL1, 0);
  assert.equal(r.kurz1.ucilo7, 0);
  assert.deepEqual(r.zdroje, []);
});

test('jakákoli stopa člověka otisk robota zruší', () => {
  const lide = {
    'jiný vstup': robot('a', 2, { path: '/' }),
    utm: robot('a', 2, { utm_source: 'skola' }),
    odkaz: robot('a', 2, { referrer: 'https://www.google.com/' }),
    'další událost': [...robot('a', 2), u('a', 'lesson_hint', pred(2, 1), L1)],
    'delší pobyt': [...robot('a', 2), u('a', 'visit_first', pred(2, 5), PRIMO)],
    'druhá lekce': [...robot('a', 2), u('a', 'lesson_start', pred(2, 1), { lesson: 'blikani', course: 'iot' })],
    účet: [...robot('a', 2), u('a', 'lesson_start', pred(2, 1), { ...L1, parent_id: 'p' })],
    'chybí vstup': robot('a', 2).slice(1),
  };
  for (const [proc, udalosti] of Object.entries(lide)) {
    assert.equal(spocitej(udalosti).kurz1.zacaloL1, 1, proc);
  }
});

test('lomítko ani parametry na konci adresy robota neschovají', () => {
  assert.equal(spocitej(robot('r', 2, { path: '/kurz/iot/rozsvit-ledku/?x=1' })).kurz1.zacaloL1, 0);
  assert.equal(spocitej(robot('r', 2, { path: '/kurz/iot/' })).kurz1.zacaloL1, 1);
});

test('první lekce kurzu 2 se do lekce 1 nezapočítá', () => {
  const S = { lesson: 'stmivac', course: 'iot-2' };
  const r = spocitej([
    u('a', 'visit_first', pred(1), { path: '/' }),
    u('a', 'lesson_start', pred(1, 10), S),
    u('a', 'lesson_complete', pred(1, 900), S),
  ]);
  assert.deepEqual(r.kurz1, { ucilo7: 0, dokonceno7: 0, zacaloL1: 0, dokonciloL1: 0, topLekce: [] });
  assert.deepEqual(r.kurz2, { ucilo7: 1, dokonceno7: 1, zacaloL1: 1, dokonciloL1: 1, topLekce: [['stmivac', 1]] });
});

test('od prvního lesson_engaged nestačí nepřihlášenému lekci otevřít', () => {
  const clovek = (id, dni, typy, dalsi = {}) => [
    u(id, 'visit_first', pred(dni), { path: '/' }),
    ...typy.map((t, i) => u(id, t, pred(dni, 10 + i), { ...L1, ...dalsi })),
  ];
  const r = spocitej(
    [
      ...clovek('pred', 5, ['lesson_start']),
      ...clovek('jen-otevrel', 2, ['lesson_start']),
      ...clovek('zacal', 2, ['lesson_start', 'lesson_engaged', 'lesson_complete']),
      ...clovek('ucet', 2, ['lesson_start'], { parent_id: 'p' }),
    ],
    { odkdyPresne: pred(3) },
  );
  assert.equal(r.kurz1.zacaloL1, 3);
  assert.equal(r.kurz1.dokonciloL1, 1);
  assert.equal(r.kurz1.ucilo7, 3);
});

test('registrace člověka nerozdělí a tým se nepočítá', () => {
  const cesta = (id, p) => [
    u(id, 'visit_first', pred(2), { path: '/' }),
    u(id, 'lesson_engaged', pred(2, 5), L1),
    u(id, 'lesson_complete', pred(2, 900), { ...L1, parent_id: p }),
  ];
  const r = spocitej([...cesta('a', 'rodic'), ...cesta('b', 'tym')], { interni: new Set(['tym']) });
  assert.equal(r.kurz1.zacaloL1, 1);
  assert.equal(r.kurz1.dokonciloL1, 1);
  assert.equal(r.kurz1.dokonceno7, 1);
});

test('starší než 7 dní je v lekci 1, ale ne v týdnu; bez obou id se vynechá', () => {
  const r = spocitej([
    u('a', 'visit_first', pred(10), { path: '/' }),
    u('a', 'lesson_start', pred(10, 60), L1),
    u(null, 'device_link_open', pred(1)),
  ]);
  assert.equal(r.kurz1.zacaloL1, 1);
  assert.equal(r.kurz1.ucilo7, 0);
  assert.equal(r.zdroje.length, 1);
});

test('zdroje: návštěvy, začátky a registrace za 30 dní podle prvního příchodu', () => {
  const mail = { utm_source: 'skola', utm_campaign: 'vlna2-2027-01' };
  const r = spocitej(
    [
      u('a', 'visit_first', pred(2), { path: '/', ...mail }),
      u('a', 'visit_first', pred(1), { path: '/' }),
      u('a', 'lesson_start', pred(2, 60), L1),
      u('b', 'visit_first', pred(2), { path: '/', ...mail }),
      u('c', 'visit_first', pred(2), { path: '/' }),
    ],
    {
      registrace: [
        { onboarding_completed_at: pred(1), ...mail },
        { onboarding_completed_at: pred(40), ...mail },
        { onboarding_completed_at: null, ...mail },
      ],
    },
  );
  assert.deepEqual(r.zdroje, [
    { source: 'skola', campaign: 'vlna2-2027-01', navstevy: 2, zacatky: 1, registrace: 1 },
    { source: null, campaign: null, navstevy: 1, zacatky: 0, registrace: 0 },
  ]);
});

test('zdroje nad limit se sečtou do jednoho řádku a nic se neztratí', () => {
  const r = spocitej(
    Array.from({ length: 14 }, (_, i) => u(`a${i}`, 'visit_first', pred(1), { path: '/', utm_source: `z${i}` })),
  );
  assert.equal(r.zdroje.length, 10);
  assert.equal(r.zdroje.at(-1).ostatni, true);
  assert.equal(r.zdroje.reduce((s, z) => s + z.navstevy, 0), 14);
});

test('věta říká, co je začátek a odkdy se měří', () => {
  assert.match(vetaZacatku(null, TED), /ještě neměří/);
  // 23:30 UTC je v Praze už další den.
  assert.match(vetaZacatku('2026-12-28T23:30:00Z', TED), /od 29\.\u00a012\. první akce/);
  assert.doesNotMatch(vetaZacatku(pred(40), TED), /předtím/);
});
