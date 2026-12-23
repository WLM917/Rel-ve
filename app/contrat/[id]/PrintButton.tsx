'use client';
export function PrintButton() {
  return <button className="btn gold" onClick={() => window.print()}>Imprimer ou enregistrer en PDF</button>;
}
