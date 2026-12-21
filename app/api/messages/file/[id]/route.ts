import { currentUser } from '@/lib/auth';
import { one } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await currentUser();
  if (!u || u.expired) return new Response('Non autorisé', { status: 401 });
  const f = await one<{ mime: string; data: Buffer }>(
    `select f.mime, f.data from message_files f
       join messages m on m.file_id = f.id
       join convs c on c.id = m.conv_id
      where f.id::text = $1 and f.org_id = $2 and not m.deleted
        and (c.all_members or exists (select 1 from conv_members cm where cm.conv_id = c.id and cm.user_id = $3))
      limit 1`, [String(id).slice(0, 40), u.org_id, u.id]);
  if (!f) return new Response('Introuvable', { status: 404 });
  return new Response(new Uint8Array(f.data), {
    headers: { 'content-type': f.mime, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' },
  });
}
