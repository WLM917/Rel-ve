import { newToken } from './auth';
import { tx } from './db';
import { UserError } from './http';
import { addDays, DEFAULT_PRESETS, mondayOf, shortDay, today, weekLabel } from './util';

// Hôtel inventé pour la démo : [nom, poste, contrat, semaine type, code badgeuse]
const TEAM: [string, string, 'salarie' | 'interim', string, string][] = [
  ['Inès Morel', 'Réception', 'salarie', 'MMRSSRS', '2580'],
  ['Hugo Perrin', 'Réception', 'salarie', 'NNNRRNN', '3141'],
  ['Chloé Martin', 'Réception', 'salarie', 'RRMMRRM', '4826'],
  ['Awa Diallo', 'Étages', 'salarie', 'MMRMMMR', '5719'],
  ['Léa Fontaine', 'Étages', 'salarie', 'RMMMRMM', '6093'],
  ['Fatou Camara', 'Étages', 'interim', 'MRMRMMM', '7350'],
  ['Thomas Girard', 'Restaurant', 'salarie', 'SSRSSSR', '8462'],
];
const T: Record<string, [string, string, string]> = { M: ['Matin', '07:00', '14:30'], S: ['Soir', '14:30', '22:00'], N: ['Nuit', '22:00', '05:30'] };
const OCC = [[22, 40], [18, 44], [24, 38], [20, 42], [30, 40], [38, 34], [36, 20]];
const SEEN = ['Hugo Perrin', 'Chloé Martin', 'Awa Diallo', 'Thomas Girard'];

export async function createDemo() {
  return tx(async (c) => {
    await c.query("delete from orgs where is_demo and created_at < now() - interval '1 day'");
    const recent = (await c.query("select count(*)::int as n from orgs where is_demo and created_at > now() - interval '1 hour'")).rows[0].n;
    if (recent > 150) throw new UserError('Beaucoup de démos sont ouvertes en ce moment, réessayez dans quelques minutes.');

    const mon = mondayOf(today()), prev = addDays(mon, -7);
    const org = (await c.query(
      `insert into orgs(name, kind, kiosk_token, presets, is_demo) values ('Hôtel Sérénade', 'Hôtel', $1, $2, true) returning id`,
      [newToken(18), JSON.stringify(DEFAULT_PRESETS)])).rows[0].id;
    const manager = (await c.query(`insert into users(org_id, role, name) values ($1, 'manager', 'Karim Benali') returning id`, [org])).rows[0].id;

    const ids: Record<string, string> = {};
    for (const [name, poste, contract, , pin] of TEAM) {
      const interim = contract === 'interim';
      ids[name] = (await c.query(
        `insert into users(org_id, role, name, poste, contract, mission_start, mission_end, weekly_hours, badge_pin, invite_token)
         values ($1, 'employee', $2, $3, $4, $5, $6, 35, $7, $8) returning id`,
        [org, name, poste, contract, interim ? prev : null, interim ? addDays(mon, 20) : null, pin, newToken()])).rows[0].id;
    }

    // Chloé est à temps partiel (3 jours par semaine).
    await c.query('update users set weekly_hours = 21 where id = $1', [ids['Chloé Martin']]);

    // Deux semaines de planning déjà publiées (la précédente et celle en cours).
    const u: string[] = [], d: string[] = [], s: string[] = [], e: string[] = [], l: string[] = [];
    const LAST_WEEK: Record<string, string> = { 'Inès Morel': 'MMMSSRS', 'Awa Diallo': 'RMRMMMR' };
    for (const week of [prev, mon]) {
      for (const [name, , , normal] of TEAM) {
        const pat = week === prev && LAST_WEEK[name] ? LAST_WEEK[name] : normal;
        [...pat].forEach((ch, i) => {
          if (ch === 'R') return;
          const [label, start, end] = T[ch];
          u.push(ids[name]); d.push(addDays(week, i)); s.push(start); e.push(end); l.push(label);
        });
      }
    }
    await c.query(
      `insert into shifts(org_id, user_id, day, d_on, d_start, d_end, d_label, p_on, p_start, p_end, p_label)
       select $1, x.u, x.d, true, x.s, x.e, x.l, true, x.s, x.e, x.l
         from unnest($2::uuid[], $3::date[], $4::text[], $5::text[], $6::text[]) as x(u, d, s, e, l)`, [org, u, d, s, e, l]);

    // Notifications de la semaine : 4 personnes sur 7 ont déjà cliqué sur « J'ai vu ».
    for (const [name, , , pat] of TEAM) {
      const lines = [...pat].map((ch, i) => (ch === 'R' ? null : `${shortDay(addDays(mon, i))} : ${T[ch][1]}–${T[ch][2]}`)).filter(Boolean);
      await c.query(
        `insert into notifications(org_id, user_id, week_start, title, body, seen_at) values ($1, $2, $3, $4, $5, $6)`,
        [org, ids[name], mon, `Votre planning ${weekLabel(mon)} est disponible`, lines.join('\n'), SEEN.includes(name) ? new Date() : null]);
    }

    // Un changement pas encore publié : Inès passe du soir au matin jeudi.
    await c.query(
      `update shifts set d_start = '07:00', d_end = '14:30', d_label = 'Matin' where user_id = $1 and day = $2`,
      [ids['Inès Morel'], addDays(mon, 3)]);

    // Les chambres de la semaine pour l'écran Effectif.
    for (let i = 0; i < 7; i++)
      await c.query('insert into occupancy(org_id, day, departs, recouches) values ($1, $2, $3, $4)', [org, addDays(mon, i), OCC[i][0], OCC[i][1]]);

    // Les pointages déjà passés, avec une pause de 30 minutes.
    await c.query(`
      with s as (
        select user_id,
               ((day::text || ' ' || p_start)::timestamp at time zone 'Europe/Paris') + make_interval(mins => (floor(random() * 9) - 4)::int) as t0,
               (((case when p_end <= p_start then day + 1 else day end)::text || ' ' || p_end)::timestamp at time zone 'Europe/Paris')
                 + make_interval(mins => (floor(random() * 9) - 2)::int) as t3
          from shifts where org_id = $1 and p_on
      )
      insert into clock_events(org_id, user_id, kind, at)
      select $1, s.user_id, k.kind, k.at from s, lateral (values
        ('start', s.t0), ('pause_start', s.t0 + interval '3 hours'), ('pause_end', s.t0 + interval '3 hours 30 minutes'), ('end', s.t3)
      ) as k(kind, at)
      where k.at < now() and s.t0 > now() - interval '9 days'`, [org]);

    return { manager };
  });
}
