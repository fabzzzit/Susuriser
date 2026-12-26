// Calcula cuentas con precisión, sin usar el modelo. Devuelve null si el texto no es una cuenta.
export function calcular(texto: string): string | null {
  const limpio = texto.toLowerCase().replace(/[¿?=]/g, '').trim()
    .replace(/^(cu[aá]nto (es|da|son)|calcul[aá](r|me)?)\s*/, '');
  const m = limpio.match(/^([\d\s.,+\-*/x×÷()]+?)\s*(mm|cm|km|m)?$/);
  if (!m || !/\d\)*\s*[+\-*/x×÷]\s*\(*-?\d/.test(m[1])) return null;
  const e = m[1].replace(/\s/g, '').replace(/[x×]/g, '*').replace(/÷/g, '/')
    .replace(/\d{1,3}(\.\d{3})+(?!\d)/g, n => n.replace(/\./g, '')).replace(/,/g, '.');
  const t: string[] = e.match(/\d+(\.\d+)?|[+\-*/()]/g) ?? [];
  if (t.join('') !== e) return null;
  let i = 0;
  const factor = (): number => {
    const x = t[i++];
    if (x === '-') return -factor();
    if (x === '(') { const v = suma(); if (t[i++] !== ')') return NaN; return v; }
    return x && /^\d/.test(x) ? Number(x) : NaN;
  };
  const producto = (): number => {
    let v = factor();
    while (t[i] === '*' || t[i] === '/') v = t[i++] === '*' ? v * factor() : v / factor();
    return v;
  };
  const suma = (): number => {
    let v = producto();
    while (t[i] === '+' || t[i] === '-') v = t[i++] === '+' ? v + producto() : v - producto();
    return v;
  };
  const r = suma();
  if (i !== t.length || !Number.isFinite(r)) return null;
  const [ent, dec] = String(Math.round(r * 1e8) / 1e8).split('.');
  const num = ent.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (dec ? ',' + dec : '');
  return `${m[1].trim()} = ${num}${m[2] ? ' ' + m[2] : ''}\n\nPrimero van las multiplicaciones y divisiones, y después las sumas y restas.`;
}
