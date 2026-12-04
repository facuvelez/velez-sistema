export const norm = (s: unknown) =>
  String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
export function parsePrecio(raw: unknown): number {
  let s = String(raw ?? '').replace(/[^\d.,-]/g, '').trim();
  if (!s) return NaN;
  const lastComma = s.lastIndexOf(','); const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma > -1) {
    const parts = s.split(','); const last = parts[parts.length - 1];
    s = (parts.length > 2 || last.length === 3) ? parts.join('') : s.replace(',', '.');
  } else if (lastDot > -1) {
    const parts = s.split('.'); const last = parts[parts.length - 1];
    if (parts.length > 2 || last.length === 3) s = parts.join('');
  }
  return parseFloat(s);
}
