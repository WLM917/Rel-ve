# Relève

Planning d'équipe pour hôtels, restaurants et commerces.

- **Responsable** : planning de la semaine, publication avec notification, « qui a vu le planning », équipe (salariés et intérimaires avec dates de mission), effectif aux étages (départs et recouches → personnes nécessaires), message de renfort pour l'agence d'intérim, heures badgées, badgeuse.
- **Employé** : son planning sur le téléphone, notification à chaque changement avec bouton « J'ai vu », ses heures, son code de badgeuse.
- **Intérimaire** : son planning jusqu'à la fin de sa mission ; son accès se ferme tout seul le lendemain.
- **Badgeuse** : une page à ouvrir sur une tablette à l'entrée ; chacun tape son code à 4 chiffres puis Début de service, Début de pause, Fin de pause ou Fin de service.

## Mettre en ligne sur Vercel

1. Sur [vercel.com/new](https://vercel.com/new), importez ce dépôt GitHub et cliquez sur **Deploy**.
2. Dans le projet Vercel, onglet **Storage** → **Create Database** → **Neon** (Postgres, offre gratuite) → reliez-la au projet. Vercel ajoute tout seul la variable `DATABASE_URL`.
3. Onglet **Deployments** → sur le dernier déploiement, **Redeploy**, pour que la base soit prise en compte.
4. Ouvrez le site, cliquez sur **Créer mon établissement**. Les tables de la base se créent toutes seules au premier passage.

Vous préférez Supabase ? Mettez sa chaîne de connexion (mode « Transaction pooler ») dans la variable `DATABASE_URL` du projet Vercel, puis redéployez.

Aucune autre clé n'est nécessaire : la clé des sessions et les clés des notifications sont créées au premier lancement et gardées dans la base.

Facultatif : `SUPPORT_ADMINS` (votre e-mail de connexion à Relève, plusieurs séparés par des virgules) ouvre la page `/support`, où arrivent les problèmes signalés depuis l'aide (`/aide`). Avec les notifications activées sur ce compte, vous êtes prévenu à chaque signalement.

## Notifications sur téléphone

- **Android** : l'employé ouvre le site dans Chrome, onglet Profil → **Activer les notifications**.
- **iPhone** : il faut d'abord ajouter le site à l'écran d'accueil (Safari → Partager → « Sur l'écran d'accueil »), l'ouvrir depuis l'icône, puis activer les notifications dans l'onglet Profil (iOS 16.4 ou plus récent).

## Travailler en local

```bash
npm install
DATABASE_URL=postgres://utilisateur:motdepasse@localhost:5432/releve npm run dev
```

## Technique

Next.js (App Router), Postgres (`pg`), notifications Web Push (`web-push`), mots de passe chiffrés avec scrypt, sessions signées dans un cookie. Le nom de l'appli est dans `lib/util.ts` (`APP_NAME`) et dans les textes des pages.
