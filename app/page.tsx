import Link from 'next/link';
import { DemoButton } from '@/components/Demo';
import { FREE_PHASE, INCLUDED, PLANS, rangeLabel, TRIAL_DAYS } from '@/lib/plans';
import { ROLES } from '@/lib/roles';

function BigBell() {
  return (
    <svg viewBox="0 0 460 330" role="img" aria-label="Sonnette de comptoir dorée" style={{ width: '100%', height: 'auto', display: 'block' }}>
      <defs>
        <linearGradient id="hd" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fbeebf" /><stop offset=".5" stopColor="#d8b25c" /><stop offset="1" stopColor="#8f6420" /></linearGradient>
        <linearGradient id="hb" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#f6e2a8" /><stop offset="1" stopColor="#8f6420" /></linearGradient>
      </defs>
      <rect x="196" y="20" width="68" height="30" rx="13" fill="#17130a" />
      <rect x="219" y="48" width="22" height="34" fill="#17130a" />
      <path d="M50 276A180 180 0 0 1 410 276Z" fill="url(#hd)" />
      <path d="M92 250A142 142 0 0 1 174 132" fill="none" stroke="#fffae6" strokeWidth="12" strokeLinecap="round" />
      <rect x="10" y="276" width="440" height="40" rx="20" fill="url(#hb)" />
    </svg>
  );
}

const SECTORS = ['Hôtels', 'Restaurants', 'Brasseries', 'Cafés et bars', 'Restauration rapide', 'Traiteurs', 'Boulangeries', 'Commerces'];

const FEATURES = [
  ['Le planning dans la poche', "Chaque employé voit ses horaires de la semaine sur son téléphone, sans rien installer depuis un store."],
  ['Prévenu à chaque changement', "Une notification part dès que vous publiez une modification, et l'employé confirme qu'il l'a vue."],
  ['Une badgeuse sur tablette', "Début de service, pause, fin de service : chacun tape son code, les heures se comptent toutes seules."],
  ['Une messagerie d’équipe', "Annonces du responsable avec « vu par », groupes par service, messages privés et photos, sans passer par WhatsApp."],
  ['Effectif et renforts', "Chambres pour un hôtel, couverts pour un restaurant, clients pour un commerce : l'appli dit combien de personnes il manque et prépare le message pour l'agence."],
  ['Le droit du travail vérifié', "Repos de 11 h, pause de 20 min, durées maximales, 48 h par semaine, mineurs, jours fériés : chaque règle est vérifiée et expliquée simplement (convention HCR ou Code du travail)."],
  ['Pilotage de la masse salariale', "Le coût de votre planning face à votre chiffre d'affaires, le ratio et le CA par heure, jour par jour. Et les heures où deux cadres coûtent en même temps."],
  ['Heures sup et export paie', "Compteur d'heures sup et d'heures dues pour chacun, majorations calculées (10, 20, 50 % en HCR) et fichier du mois prêt pour le comptable."],
  ["Le dossier d'embauche", "DPAE rappelée et suivie, contrat signé en ligne par le salarié, documents rangés dans son dossier. Rien n'est oublié à l'arrivée d'un nouveau."],
];

export default function Home() {
  return (
    <>
      <header className="top">
        <div className="wrap">
          <Link href="/" className="brand"><svg width="34" height="34" viewBox="0 0 64 64" aria-hidden="true" fill="#17130a"><rect x="27" y="9" width="10" height="7" rx="3" /><rect x="30" y="15" width="4" height="7" /><path d="M10 44A22 22 0 0 1 54 44Z" /><rect x="6" y="48" width="52" height="7" rx="3.5" /></svg>Relève</Link>
          <div className="row"><Link className="btn dark small" href="/connexion">Se connecter</Link></div>
        </div>
      </header>
      <section className="hero">
        <div className="wrap">
          <div className="stack" style={{ gap: 18, paddingBottom: 40 }}>
            <h1>Plus personne ne se déplace pour rien.</h1>
            <p>Relève envoie le planning sur le téléphone de chaque employé, le prévient dès qu'il change, compte ses heures et vous dit quand il manque du monde.</p>
            <div className="row">
              <Link className="btn dark" href="/inscription">Je suis patron ou directeur</Link>
              <Link className="btn" href="/rejoindre">Je suis employé ou manager</Link>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <span style={{ fontWeight: 600 }}>Essayer sans compte :</span>
              <DemoButton className="btn small" label="Démo restaurant" kind="restaurant" />
              <DemoButton className="btn small" label="Démo hôtel" kind="hotel" />
            </div>
            <div className="row" style={{ gap: 6 }}>{SECTORS.map((x) => <span key={x} className="pill" style={{ background: 'rgba(23,19,10,.08)', borderColor: 'rgba(23,19,10,.25)', color: '#17130a' }}>{x}</span>)}</div>
            <p className="small" style={{ margin: 0 }}>La direction inscrit l'établissement, l'équipe le retrouve dans l'appli. Déjà inscrit ? <Link href="/connexion" style={{ color: '#17130a', fontWeight: 600 }}>Se connecter</Link></p>
          </div>
          <BigBell />
        </div>
      </section>
      <main className="wrap" style={{ paddingTop: 40, paddingBottom: 48 }}>
        <div className="feat">
          {FEATURES.map(([t, d]) => (<div className="card" key={t}><h3>{t}</h3><div className="soft">{d}</div></div>))}
        </div>
        <div className="row" style={{ marginTop: 18 }}><Link className="btn small" href="/regles">Les règles du temps de travail, expliquées simplement →</Link></div>
        <section className="stack" style={{ gap: 16, marginTop: 48 }}>
          <div className="stack" style={{ gap: 6 }}>
            <h2 style={{ font: '400 clamp(28px, 4vw, 40px)/1.1 var(--title)', color: 'var(--gold2)', margin: 0 }}>Trois rôles, chacun à sa place</h2>
            <div className="soft">Chacun ne voit que ce qui le concerne. Un employé n'entre jamais dans l'espace de la direction.</div>
          </div>
          <div className="feat">
            {ROLES.map((r, i) => (
              <div className="card stack" key={r.key} style={{ gap: 6 }}>
                <span className="pill gold" style={{ alignSelf: 'flex-start' }}>{i + 1}</span>
                <h3>{r.title}</h3>
                <div className="mute small">{r.who}</div>
                <div className="soft">{r.does}</div>
              </div>
            ))}
          </div>
        </section>
        <section id="tarifs" className="stack" style={{ gap: 16, marginTop: 48 }}>
          <div className="stack" style={{ gap: 6 }}>
            <h2 style={{ font: '400 clamp(28px, 4vw, 40px)/1.1 var(--title)', color: 'var(--gold2)', margin: 0 }}>{FREE_PHASE ? 'Une formule selon la taille de l’équipe' : 'Un prix par établissement, selon la taille de l’équipe'}</h2>
            <div className="soft">{FREE_PHASE ? 'Relève est en phase de test : toutes les formules sont gratuites, sans paiement ni carte bancaire.' : `Le premier mois est offert (${TRIAL_DAYS} jours).`} Tout est compris : {INCLUDED.join(', ').toLowerCase()}.</div>
          </div>
          <div className="feat">
            {PLANS.map((p) => (
              <div className="card stack" key={p.id} style={{ gap: 6 }}>
                <h3>{p.name}</h3>
                <div className="soft">{rangeLabel(p)}</div>
                <div style={{ font: '400 34px var(--title)' }}>{FREE_PHASE ? <>Gratuit<span className="soft" style={{ font: "400 16px var(--body)" }}> pendant le test</span></> : p.price === null ? 'Sur devis' : <>{p.price} €<span className="soft" style={{ font: "400 16px var(--body)" }}> / mois</span></>}</div>
                <div className="mute small">{p.pitch}</div>
              </div>
            ))}
          </div>
          <div className="row"><Link className="btn gold" href="/inscription">Essayer gratuitement</Link></div>
        </section>
      </main>
      <footer className="footer"><div className="wrap row between"><span>Relève</span><Link href="/confidentialite">Confidentialité</Link></div></footer>
    </>
  );
}
