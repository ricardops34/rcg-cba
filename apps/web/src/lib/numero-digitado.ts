/** "1.234,5" ou "1234.5" → 1234.5; vazio ou inválido → 0. */
export function decimalDigitado(texto: string) {
  const t = texto.trim();
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? n : 0;
}
