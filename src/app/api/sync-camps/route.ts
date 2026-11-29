import { NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/service';
import { TURNUSY_V_PRODEJI, programName, type TurnusVProdeji } from '@/lib/kvCamps';
import type { CampProgram, CampStatus } from '@/types/database';

// Sekce Tábory čte tabulku `camps`. Dřív ji plnilo weeks.cz/api/camps, ten
// zmizel 15. 9. 2026 s DDM érou a tlačítko končilo 404 — turnusy 2027 se do
// `camps` nikdy nedostaly. Teď sync bere turnusy v prodeji (zrcadlo TURNUSY
// z weeks_web v kvCamps.ts) a obsazenost počítá z `registrations` ve stejné
// databázi. Turnus se páruje přes `web_source_id` = id turnusu.

// Barvy a štítky z CAMP_PROGRAM_CONFIG — nejbližší existující program.
const PROGRAM_TABORA: Record<string, CampProgram> = {
  '3d-tisk-a-elektronika': '3d-tisk',
  'game-dev': 'hry',
  'webovy-tabor': 'web',
  'umela-inteligence': 'tech',
};
const BARVA: Record<CampProgram, string> = {
  '3d-tisk': '#8B5CF6',
  iot: '#06B6D4',
  tech: '#10B981',
  blender: '#F59E0B',
  web: '#3B82F6',
  hry: '#EC4899',
  csharp: '#6366F1',
};

function radekTurnusu(t: TurnusVProdeji, obsazeno: number) {
  const status: CampStatus = obsazeno >= t.capacity ? 'full' : 'open_with_link';
  return {
    title: programName(t.program),
    description: `Letní příměstský tábor | ${t.priceKc} Kč`,
    start_date: t.start,
    end_date: t.end,
    location: t.venue,
    capacity: t.capacity,
    enrolled_count: obsazeno,
    status,
    registration_url: `https://weeks.cz/tabory/termin/${t.termId}`,
    web_source_id: t.termId,
    program: PROGRAM_TABORA[t.program] ?? null,
    price: t.priceKc,
  };
}

export async function POST(request: Request) {
  try {
    const token = request.headers.get('authorization')?.replace('Bearer ', '');
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const supabase = createServiceClient();
    const { data: { user } } = await supabase.auth.getUser(token);
    if (!user) {
      return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
    }

    const termIds = TURNUSY_V_PRODEJI.map((t) => t.termId);

    // Místo drží každá nezrušená přihláška (i nezaplacená), stejně jako v Registracích.
    const { data: regs, error: regError } = await supabase
      .from('registrations')
      .select('term_id')
      .in('term_id', termIds)
      .neq('status', 'cancelled');
    if (regError) {
      return NextResponse.json({ error: 'Načtení registrací selhalo' }, { status: 500 });
    }
    const obsazenost = new Map<string, number>();
    for (const r of regs ?? []) {
      obsazenost.set(r.term_id, (obsazenost.get(r.term_id) ?? 0) + 1);
    }

    const { data: existujici } = await supabase
      .from('camps')
      .select('id, web_source_id, enrolled_count')
      .in('web_source_id', termIds);
    const podleTurnusu = new Map((existujici ?? []).map((c) => [c.web_source_id as string, c]));

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const zmenyObsazenosti: { title: string; rozdil: number; obsazeno: number; kapacita: number }[] = [];

    for (const t of TURNUSY_V_PRODEJI) {
      const obsazeno = obsazenost.get(t.termId) ?? 0;
      const radek = radekTurnusu(t, obsazeno);
      const stary = podleTurnusu.get(t.termId);

      if (stary) {
        const { error } = await supabase.from('camps').update(radek).eq('id', stary.id);
        if (error) { skipped++; continue; }
        updated++;
        const rozdil = obsazeno - (stary.enrolled_count ?? 0);
        if (rozdil !== 0) {
          zmenyObsazenosti.push({ title: radek.title, rozdil, obsazeno, kapacita: t.capacity });
        }
      } else {
        const { error } = await supabase.from('camps').insert({
          ...radek,
          color: radek.program ? BARVA[radek.program] : '#10B981',
          created_by: user.id,
        });
        if (error) skipped++;
        else created++;
      }
    }

    if (zmenyObsazenosti.length > 0) {
      const { data: admins } = await supabase
        .from('users')
        .select('id')
        .in('role', ['admin', 'developer']);
      if (admins && admins.length > 0) {
        await supabase.from('notifications').insert(
          zmenyObsazenosti.flatMap((z) => {
            const akce = z.rozdil > 0 ? 'přihlášení' : 'odhlášení';
            return admins.map((admin: { id: string }) => ({
              user_id: admin.id,
              type: 'camp_enrollment',
              title: `${z.title}: ${akce}`,
              message: `${Math.abs(z.rozdil)}× ${akce} (${z.obsazeno}/${z.kapacita})`,
              link: '/camps',
            }));
          })
        );
      }
    }

    return NextResponse.json({
      success: true,
      created,
      updated,
      skipped,
      remindersCreated: 0,
      total: TURNUSY_V_PRODEJI.length,
    });
  } catch (error) {
    console.error('Sync camps error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
