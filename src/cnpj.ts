/**
 * CNPJ normalization and check-digit validation.
 * Supports the alphanumeric CNPJ (Receita Federal, from July 2026): the first 12 characters
 * may be A–Z or 0–9 and each character is valued as (ASCII code − 48).
 */
export function normalizarCnpj(input: string): string {
  return input.toUpperCase().replace(/[.\-/\s]/g, "");
}

function digito(base: string): number {
  let peso = 2;
  let soma = 0;
  for (let i = base.length - 1; i >= 0; i--) {
    soma += (base.charCodeAt(i) - 48) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

export function cnpjValido(input: string): boolean {
  const c = normalizarCnpj(input);
  if (!/^[A-Z0-9]{12}\d{2}$/.test(c)) return false;
  if (/^(\d)\1{13}$/.test(c)) return false;
  const d1 = digito(c.slice(0, 12));
  const d2 = digito(c.slice(0, 12) + d1);
  return c.endsWith(`${d1}${d2}`);
}
