// La fecha es un recurso narrativo, no seguridad real (el código de una web estática puede inspeccionarse).
export function okPw(entrada) {
  const s = String(entrada).trim().toLowerCase().replace(/\s+/g, ' ').replace(/\s*([\/.\-])\s*/g, '$1');
  return /^20[\/.\-]02[\/.\-]2026$/.test(s) || s === '20022026' || /^20 de febrero (de|del) 2026$/.test(s);
}
