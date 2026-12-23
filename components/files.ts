'use client';
// Lit un fichier choisi par l'utilisateur et le prépare pour l'envoi (les photos trop grandes sont réduites).
export async function readFileForUpload(file: File): Promise<{ data: string; name: string }> {
  const MAX = 3 * 1024 * 1024;
  if (file.type === 'application/pdf') {
    if (file.size > MAX) throw new Error('Ce PDF dépasse 3 Mo : réduisez-le ou prenez une photo à la place.');
    return { data: await asDataUrl(file), name: file.name };
  }
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type) && !/\.(jpe?g|png|webp|heic)$/i.test(file.name))
    throw new Error('Envoyez un PDF ou une photo.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Photo illisible : essayez en JPEG.')); i.src = url; });
    const scale = Math.min(1, 2000 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    let q = 0.85, data = c.toDataURL('image/jpeg', q);
    while (data.length * 0.75 > MAX && q > 0.4) { q -= 0.15; data = c.toDataURL('image/jpeg', q); }
    if (data.length * 0.75 > MAX) throw new Error('Photo trop lourde.');
    return { data, name: file.name.replace(/\.\w+$/, '') + '.jpg' };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function asDataUrl(file: File) {
  return new Promise<string>((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => ko(new Error('Lecture impossible.')); r.readAsDataURL(file); });
}

export const sizeText = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} Mo` : `${Math.max(1, Math.round(n / 1024))} Ko`);
