import webpush from 'web-push';
import { one, q } from './db';

async function keys() {
  const pub = await one<{ value: string }>("select value from settings where key='vapid_public'");
  if (pub) {
    const priv = await one<{ value: string }>("select value from settings where key='vapid_private'");
    return { publicKey: pub.value, privateKey: priv!.value };
  }
  const k = webpush.generateVAPIDKeys();
  await q(
    "insert into settings(key, value) values ('vapid_public', $1), ('vapid_private', $2) on conflict (key) do nothing",
    [k.publicKey, k.privateKey]);
  return keys();
}

export async function vapidPublicKey() {
  return (await keys()).publicKey;
}

export async function sendPush(userIds: string[], payload: { title: string; body: string; url?: string }, origin: string) {
  if (!userIds.length) return 0;
  const subs = await q('select id, endpoint, p256dh, auth from push_subs where user_id = any($1::uuid[])', [userIds]);
  if (!subs.length) return 0;
  const k = await keys();
  const subject = origin.startsWith('https://') ? origin : 'mailto:contact@releve.app';
  webpush.setVapidDetails(subject, k.publicKey, k.privateKey);
  let sent = 0;
  await Promise.all(subs.map(async (s: any) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload), { TTL: 86400 });
      sent++;
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) await q('delete from push_subs where id=$1', [s.id]);
    }
  }));
  return sent;
}
