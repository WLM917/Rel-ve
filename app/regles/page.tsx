import Link from 'next/link';
import { RULES, type RuleKey } from '@/lib/rules';

export const metadata = {
  title: 'Relève · Les règles du temps de travail expliquées simplement',
  description: "Repos de 11 h, pause de 20 min, durées maximales, 48 h par semaine, mineurs, travail de nuit, jours fériés, heures sup : les règles de la convention HCR et du Code du travail, en clair.",
};

const ORDER: RuleKey[] = ['repos', 'pause', 'jour', 'amplitude', 'semaine', 'moyenne', 'hebdo', 'nuit', 'mineurs', 'embauche', 'feries', 'heuresSup', 'complementaires'];
const CHECK: Partial<Record<RuleKey, string>> = {
  repos: 'Alerte sur le planning et sur ce qui a été badgé',
  pause: 'Vérifiée avec la badgeuse (et rappel sur le planning pour les mineurs)',
  jour: 'Alerte sur le planning et sur ce qui a été badgé, selon le poste',
  amplitude: 'Alerte sur le planning',
  semaine: 'Alerte sur le planning',
  moyenne: 'Alerte sur le planning (moyenne des 12 dernières semaines)',
  hebdo: 'Alerte sur le planning',
  nuit: 'Heures de nuit comptées dans l’export paie, interdiction vérifiée pour les mineurs',
  mineurs: 'Toutes les règles appliquées dès que la case « Moins de 18 ans » est cochée',
  feries: 'Signalés sur le planning, heures comptées dans l’export paie',
  heuresSup: 'Calculées chaque semaine, par taux, visibles par l’employé et la direction',
  complementaires: 'Comptées à part dans l’export paie',
  embauche: 'Alerte sur le planning si quelqu’un y figure avant sa date d’embauche',
};

export default function Page() {
  return (
    <main className="wrap" style={{ paddingTop: 32, paddingBottom: 60, maxWidth: 900 }}>
      <div className="stack" style={{ gap: 20 }}>
        <Link href="/" className="mute small">← Relève</Link>
        <div className="stack" style={{ gap: 8 }}>
          <h1>Les règles du temps de travail, expliquées simplement</h1>
          <p className="soft" style={{ margin: 0 }}>
            Ce que dit la convention collective des hôtels, cafés et restaurants (HCR) et le Code du travail, avec un exemple pour chaque règle.
            Relève vérifie tout ça pendant que vous faites le planning, et vous prévient avant de publier.
          </p>
        </div>
        <nav className="card stack" style={{ gap: 6 }} aria-label="Sommaire">
          {ORDER.map((k) => <a key={k} href={`#${k}`}>{RULES[k].title}</a>)}
        </nav>
        {ORDER.map((k) => {
          const r = RULES[k];
          return (
            <section key={k} id={k} className="card stack" style={{ gap: 10, scrollMarginTop: 20 }}>
              <h2 style={{ font: '400 28px var(--title)', color: 'var(--gold2)', margin: 0 }}>{r.title}</h2>
              <p style={{ margin: 0, fontSize: 18 }}>{r.short}</p>
              <p className="soft" style={{ margin: 0 }}>{r.explain}</p>
              <div className="card line" style={{ padding: '10px 14px' }}><b>Exemple :</b> {r.example}</div>
              <div className="grid2">
                <div><div className="mute small">Convention HCR</div><div>{r.hcr}</div></div>
                <div><div className="mute small">Code du travail</div><div>{r.code}</div></div>
              </div>
              {CHECK[k] && <div className="small" style={{ color: 'var(--plus)' }}>✓ Dans Relève : {CHECK[k]}</div>}
              <a className="mute small" href={r.source} target="_blank" rel="noopener noreferrer">Source</a>
            </section>
          );
        })}
        <p className="mute small" style={{ margin: 0 }}>
          Ces explications résument les règles générales. Un accord d'entreprise, une dérogation de l'inspection du travail ou un cas particulier
          peuvent changer les chiffres : en cas de doute, demandez à votre comptable ou à l'inspection du travail.
        </p>
      </div>
    </main>
  );
}
