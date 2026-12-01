/** Catalog of commonly used BCB SGS time series (https://www3.bcb.gov.br/sgspub). */

export interface Serie {
  codigo: number;
  nome: string;
  unidade: string;
  periodicidade: "diária" | "mensal" | "trimestral";
}

export const SERIES = {
  selic_meta: { codigo: 432, nome: "Meta Selic definida pelo Copom", unidade: "% a.a.", periodicidade: "diária" },
  selic_efetiva: { codigo: 1178, nome: "Taxa Selic efetiva anualizada (base 252)", unidade: "% a.a.", periodicidade: "diária" },
  cdi: { codigo: 4389, nome: "CDI anualizado (base 252)", unidade: "% a.a.", periodicidade: "diária" },
  ipca: { codigo: 433, nome: "IPCA — variação mensal", unidade: "% a.m.", periodicidade: "mensal" },
  ipca_12m: { codigo: 13522, nome: "IPCA — acumulado em 12 meses", unidade: "%", periodicidade: "mensal" },
  igpm: { codigo: 189, nome: "IGP-M — variação mensal", unidade: "% a.m.", periodicidade: "mensal" },
  desemprego: { codigo: 24369, nome: "Taxa de desocupação (PNAD Contínua)", unidade: "%", periodicidade: "mensal" },
} as const satisfies Record<string, Serie>;

export type Indicador = keyof typeof SERIES;
export const INDICADORES = Object.keys(SERIES) as [Indicador, ...Indicador[]];
