import Link from 'next/link';
import { GraduationCap, ArrowRight } from 'lucide-react';
import { createIotAdminClient } from '@/lib/supabase/iot-server';
import { jeAdmin } from '@/lib/auth/jeAdmin';
import { NemasOpravneni } from '@/components/ui/NemasOpravneni';
import { PageHeader } from '@/components/ui/PageHeader';
import { jeInterni } from '@/lib/utils/ucebna';
import {
  KURZ_2,
  spocitejLearning,
  vetaZacatku,
  type CislaKurzu,
  type Udalost,
  type Zdroj,
} from '@/lib/learning/stats';

export const dynamic = 'force-dynamic';

/** Kolik dní zpět kreslíme graf nových účtů. */
const DNU_ZPET = 30;

function predDny(pocet: number) {
  const d = new Date();
  d.setDate(d.getDate() - pocet);
  return d;
}

function klicDne(d: Date) {
  // Lokální datum, ne toISOString — ten posune půlnoc o časové pásmo.
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Strop Supabase na jednu odpověď; `.limit()` ho nezvedne, proto stránkujeme. */
const STRANKA = 1000;
const MAX_STRANEK = 50;

/**
 * Všechny události od daného dne. Typ se nefiltruje: robota pozná až celá
 * návštěva. Z `props` se berou jen potřebná pole, je v nich i datum narození.
 */
async function nactiUdalosti(iot: ReturnType<typeof createIotAdminClient>, od: string) {
  const udalosti: Udalost[] = [];
  let posledniId = 0;
  for (let i = 0; i < MAX_STRANEK; i++) {
    const { data, error } = await iot
      .from('learning_events')
      .select(
        'id, type, parent_id, anon_id, created_at, lesson:props->>lesson, course:props->>course, path:props->>path, referrer:props->>referrer, utm_source:props->>utm_source, utm_campaign:props->>utm_campaign',
      )
      .gte('created_at', od)
      .gt('id', posledniId)
      .order('id')
      .limit(STRANKA);
    if (error) return { udalosti, chyba: error.message };
    if (!data.length) return { udalosti, chyba: null };
    udalosti.push(...(data as unknown as Udalost[]));
    posledniId = Number(data[data.length - 1]!.id);
  }
  return { udalosti, chyba: `událostí je víc než ${(STRANKA * MAX_STRANEK).toLocaleString('cs-CZ')}` };
}

/**
 * Čte schéma učebny v2 (od 29. 8. 2026: parents / children / learning_events
 * s `type` a `props`). Do listopadu 2026 se tu ptalo na `learning_accounts`
 * a `event_type` z původní učebny — tabulky, které už neexistují, a protože se
 * chyba měnila na `?? 0`, stránka tři měsíce ukazovala nuly. Chyby se proto
 * teď vrací a stránka je ukáže.
 */
async function fetchStats() {
  const iot = createIotAdminClient();
  const ted = Date.now();
  const pred30 = predDny(DNU_ZPET).toISOString();

  const [parentsRes, childrenRes, eventsRes, engagedRes, kurz2Res] = await Promise.all([
    iot.from('parents').select('id, email, created_at, onboarding_completed_at, utm_source, utm_campaign'),
    iot.from('children').select('id', { count: 'exact', head: true }).is('archived_at', null),
    nactiUdalosti(iot, new Date(ted - DNU_ZPET * 86_400_000).toISOString()),
    // Odkdy se měří první skutečná akce. Dokud učebna nic neposlala, je prázdné.
    iot.from('learning_events')
       .select('created_at')
       .eq('type', 'lesson_engaged')
       .order('created_at')
       .limit(1)
       .maybeSingle(),
    iot.from('courses').select('slug').eq('slug', KURZ_2).eq('is_published', true).maybeSingle(),
  ]);

  const chyby = [
    parentsRes.error?.message,
    childrenRes.error?.message,
    eventsRes.chyba,
    engagedRes.error?.message,
    kurz2Res.error?.message,
  ].filter((ch): ch is string => Boolean(ch));

  const vsichniRodice = parentsRes.data ?? [];
  const rodice = vsichniRodice.filter((p) => !jeInterni(p.email as string | null));
  const odkdyPresne = (engagedRes.data?.created_at as string | undefined) ?? null;

  const cisla = spocitejLearning({
    udalosti: eventsRes.udalosti,
    registrace: rodice,
    interni: new Set(
      vsichniRodice.filter((p) => jeInterni(p.email as string | null)).map((p) => p.id as string),
    ),
    odkdyPresne,
    ted,
  });

  const podleDne: Record<string, number> = {};
  for (const p of rodice) {
    if ((p.created_at as string) < pred30) continue;
    const den = klicDne(new Date(p.created_at as string));
    podleDne[den] = (podleDne[den] ?? 0) + 1;
  }

  // Celá řada dní včetně prázdných. Dřív se kreslily jen dny, kdy někdo přišel,
  // takže tři registrace za měsíc vypadaly jako tři dny po sobě.
  const dny = Array.from({ length: DNU_ZPET }, (_, i) => {
    const datum = predDny(DNU_ZPET - 1 - i);
    const klic = klicDne(datum);
    return { klic, datum, pocet: podleDne[klic] ?? 0 };
  });

  return {
    chyby,
    totalAccounts: rodice.filter((p) => p.onboarding_completed_at).length,
    deti: childrenRes.count ?? 0,
    zKampane: rodice.filter((p) => p.utm_source).length,
    kurz1: cisla.kurz1,
    kurz2: kurz2Res.data ? cisla.kurz2 : null,
    zdroje: cisla.zdroje,
    vetaZacatku: vetaZacatku(odkdyPresne, ted),
    dny,
    signupyCelkem: Object.values(podleDne).reduce((a, b) => a + b, 0),
  };
}

function StatCard({ label, value, popis, vysvetleni }: { label: string; value: number; popis?: string; vysvetleni?: string }) {
  return (
    <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
      <p className="text-xs text-[var(--text-muted)]">{label}</p>
      <p className="mt-1 font-[family-name:var(--font-heading)] text-3xl font-bold tabular-nums text-[var(--text-primary)]">
        {value.toLocaleString('cs-CZ')}
      </p>
      {popis && <p className="mt-0.5 text-xs text-[var(--text-muted)]">{popis}</p>}
      {vysvetleni && <p className="mt-2 text-xs text-[var(--text-muted)]">{vysvetleni}</p>}
    </div>
  );
}

/** Karty jednoho kurzu. `kurz` se píše, jen když jsou zveřejněné oba. */
function KartyKurzu({ cisla, kurz, vysvetleni }: { cisla: CislaKurzu; kurz?: string; vysvetleni?: string }) {
  const dodatek = kurz ? `, ${kurz}` : '';
  const podil = cisla.zacaloL1
    ? `, ${Math.round((cisla.dokonciloL1 / cisla.zacaloL1) * 100)}\u00a0%`
    : '';
  return (
    <>
      <StatCard label="Učilo se" value={cisla.ucilo7} popis={`za 7\u00a0dní, i bez účtu, bez robotů${dodatek}`} />
      <StatCard label="Dokončených lekcí" value={cisla.dokonceno7} popis={`za 7\u00a0dní${dodatek}`} />
      <StatCard
        label="Dokončili lekci 1"
        value={cisla.dokonciloL1}
        popis={`z\u00a0${cisla.zacaloL1} co začali (${DNU_ZPET}\u00a0dní${podil})${dodatek}`}
        vysvetleni={vysvetleni}
      />
    </>
  );
}

function NejcastejiDokoncene({ lekce, nadpis }: { lekce: [string, number][]; nadpis: string }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-4">
        <h2 className="font-[family-name:var(--font-heading)] text-sm font-semibold text-[var(--text-primary)]">
          {nadpis}
        </h2>
        <span className="text-xs text-[var(--text-muted)]">7&nbsp;dní</span>
      </div>
      {lekce.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-[var(--text-muted)]">
          Za posledních 7&nbsp;dní nikdo nedokončil žádnou lekci.
        </p>
      ) : (
        <ol className="divide-y divide-[var(--border-default)] border-t border-[var(--border-default)]">
          {lekce.map(([taskId, count], i) => (
            <li key={taskId} className="flex items-center gap-3 px-5 py-2.5 text-sm">
              <span className="w-5 shrink-0 text-[var(--text-muted)]">{i + 1}.</span>
              <span className="flex-1 truncate font-mono text-xs text-[var(--text-secondary)]" title={taskId}>
                {taskId}
              </span>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">{count}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function OdkudPrisli({ zdroje }: { zdroje: Zdroj[] }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-4">
        <h2 className="font-[family-name:var(--font-heading)] text-sm font-semibold text-[var(--text-primary)]">
          Odkud lidé přišli
        </h2>
        <span className="text-xs text-[var(--text-muted)]">{DNU_ZPET}&nbsp;dní, bez robotů</span>
      </div>
      {zdroje.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-[var(--text-muted)]">
          Za posledních {DNU_ZPET}&nbsp;dní nikdo nepřišel.
        </p>
      ) : (
        <table className="w-full table-fixed border-t border-[var(--border-default)] text-sm">
          <thead className="bg-[var(--bg-surface-hover)] text-xs text-[var(--text-muted)]">
            <tr>
              <th className="px-3 py-2.5 text-left font-medium sm:px-5">Zdroj / kampaň</th>
              <th className="w-[4.5rem] px-1 py-2.5 text-right font-medium sm:w-24">Návštěvy</th>
              <th className="w-16 px-1 py-2.5 text-right font-medium sm:w-24">Začali</th>
              <th className="w-[5.5rem] py-2.5 pl-1 pr-3 text-right font-medium sm:w-28 sm:pr-5">Registrace</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-default)]">
            {zdroje.map((z) => (
              <tr key={JSON.stringify([z.source, z.campaign, z.ostatni])}>
                <td className="break-words px-3 py-2.5 text-[var(--text-secondary)] sm:px-5">
                  {z.ostatni
                    ? 'Ostatní zdroje'
                    : z.source || z.campaign
                      ? `${z.source ?? '–'} / ${z.campaign ?? '–'}`
                      : 'Bez označení'}
                </td>
                {[z.navstevy, z.zacatky, z.registrace].map((pocet, i) => (
                  <td
                    key={i}
                    className={`px-1 py-2.5 text-right font-semibold tabular-nums text-[var(--text-primary)] ${i === 2 ? 'pr-3 sm:pr-5' : ''}`}
                  >
                    {pocet.toLocaleString('cs-CZ')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

const formatDen = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric' });

export default async function LearningStatsPage() {
  if (!(await jeAdmin())) return <NemasOpravneni sekce="Learning" />;

  const stats = await fetchStats();
  const maximum = Math.max(1, ...stats.dny.map((d) => d.pocet));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        icon={GraduationCap}
        title="Learning"
        subtitle="Účty a aktivita ve výukové aplikaci weeks-iot"
        actions={
          <Link
            href="/admin/learning/users"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-default)] px-3 py-2 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
          >
            Účty
            <ArrowRight className="h-4 w-4" />
          </Link>
        }
      />

      {stats.chyby.length > 0 && (
        <div className="rounded-2xl border border-[var(--color-error)] bg-[var(--bg-surface)] p-4 text-sm text-[var(--color-error)]">
          Data z učebny se nepodařilo načíst celá, čísla níže mohou být neúplná: {stats.chyby.join(' · ')}
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
        <StatCard label="Registrovaní rodiče" value={stats.totalAccounts} popis="dokončený onboarding, bez týmu" />
        <StatCard label="Dětské profily" value={stats.deti} />
        <StatCard label="Z kampaně" value={stats.zKampane} popis="účty s UTM" />
        <KartyKurzu
          cisla={stats.kurz1}
          kurz={stats.kurz2 ? 'kurz\u00a01' : undefined}
          vysvetleni={stats.vetaZacatku}
        />
      </div>

      <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-[family-name:var(--font-heading)] text-sm font-semibold text-[var(--text-primary)]">
            Noví rodiče
          </h2>
          <span className="text-xs text-[var(--text-muted)]">
            {stats.signupyCelkem === 0
              ? 'za 30 dní nikdo nový'
              : `${stats.signupyCelkem} za 30 dní`}
          </span>
        </div>

        {/* Prázdný graf je jen pruh nul přes celou šířku — když se za měsíc
            nikdo nepřipojil, řekne se to větou. */}
        {stats.signupyCelkem === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">
            Za posledních {DNU_ZPET} dní nezaložil účet žádný nový rodič.
          </p>
        ) : (
          <>
        <div className="flex h-28 items-end gap-[3px]" role="img" aria-label={`Nové účty po dnech, celkem ${stats.signupyCelkem} za ${DNU_ZPET} dní`}>
          {stats.dny.map(({ klic, datum, pocet }) => (
            <div
              key={klic}
              className="group relative flex-1"
              title={`${formatDen.format(datum)} – ${pocet} ${pocet === 1 ? 'účet' : pocet >= 2 && pocet <= 4 ? 'účty' : 'účtů'}`}
            >
              <div
                className={`w-full rounded-t transition-colors ${
                  pocet > 0
                    ? 'bg-[var(--color-primary)] group-hover:bg-[var(--color-primary)]/80'
                    : 'bg-[var(--bg-surface-hover)]'
                }`}
                style={{ height: pocet > 0 ? `${Math.max(8, (pocet / maximum) * 100)}%` : '3px' }}
              />
            </div>
          ))}
        </div>
        <div className="mt-2 flex justify-between text-[10px] text-[var(--text-muted)]">
          <span>{formatDen.format(stats.dny[0]!.datum)}</span>
          <span>dnes</span>
        </div>
          </>
        )}
      </section>

      <OdkudPrisli zdroje={stats.zdroje} />

      <NejcastejiDokoncene
        lekce={stats.kurz1.topLekce}
        nadpis={stats.kurz2 ? 'Nejčastěji dokončené lekce, kurz\u00a01' : 'Nejčastěji dokončené lekce'}
      />

      {stats.kurz2 && (
        <>
          <h2 className="font-[family-name:var(--font-heading)] text-lg font-bold text-[var(--text-primary)]">
            Kurz&nbsp;2
          </h2>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
            <KartyKurzu cisla={stats.kurz2} />
          </div>
          <NejcastejiDokoncene lekce={stats.kurz2.topLekce} nadpis="Nejčastěji dokončené lekce, kurz&nbsp;2" />
        </>
      )}
    </div>
  );
}
