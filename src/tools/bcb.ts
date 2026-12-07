import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { addDays, brToIso, ISO_DATE, parseIso, toBcbOdata, toBr, todayBr, toIso } from "../dates.js";
import { getJson } from "../http.js";
import { ok, safe } from "../result.js";
import { INDICADORES, SERIES } from "../series.js";

const PTAX = "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata";
const SGS = "https://api.bcb.gov.br/dados/serie/bcdata.sgs";

const moeda = z
  .string()
  .regex(/^[A-Za-z]{3}$/, "Use a 3-letter ISO code, e.g. USD")
  .transform((s) => s.toUpperCase());
const isoDate = z.string().regex(ISO_DATE, "Use YYYY-MM-DD");

interface Boletim {
  cotacaoCompra: number;
  cotacaoVenda: number;
  dataHoraCotacao: string;
  tipoBoletim: string;
}

export interface Ptax {
  moeda: string;
  data: string;
  compra: number;
  venda: number;
  boletim: string;
  data_hora: string;
}

/**
 * PTAX for a currency on a date. Weekends/holidays have no bulletin, so it looks back
 * up to 10 days and returns the most recent one, preferring the closing bulletin.
 */
export async function ptax(codigo: string, data?: string): Promise<Ptax> {
  const fim = data ? parseIso(data) : todayBr();
  const inicio = addDays(fim, -10);
  const url =
    `${PTAX}/CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)` +
    `?@moeda='${codigo}'&@dataInicial='${toBcbOdata(inicio)}'&@dataFinalCotacao='${toBcbOdata(fim)}'&$format=json`;
  const { value } = await getJson<{ value: Boletim[] }>(url);
  if (!value?.length) {
    throw new Error(`No PTAX found for ${codigo} up to ${toIso(fim)}. Check the currency code (list: https://www.bcb.gov.br/estabilidadefinanceira/historicocotacoes).`);
  }
  const ultimoDia = value[value.length - 1].dataHoraCotacao.slice(0, 10);
  const doDia = value.filter((b) => b.dataHoraCotacao.startsWith(ultimoDia));
  const b = doDia.find((x) => x.tipoBoletim === "Fechamento") ?? doDia[doDia.length - 1];
  return {
    moeda: codigo,
    data: ultimoDia,
    compra: b.cotacaoCompra,
    venda: b.cotacaoVenda,
    boletim: b.tipoBoletim,
    data_hora: b.dataHoraCotacao,
  };
}

export function registerBcbTools(server: McpServer): void {
  server.registerTool(
    "cotacao_ptax",
    {
      title: "Cotação PTAX (Banco Central)",
      description:
        "Official PTAX exchange rate (BRL per unit of foreign currency) published by Banco Central do Brasil. " +
        "If the date has no bulletin (weekend/holiday), returns the latest previous business day.",
      inputSchema: {
        moeda: moeda.describe("ISO currency code, e.g. USD, EUR, GBP"),
        data: isoDate.optional().describe("Date (YYYY-MM-DD). Defaults to today in Brasília."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    safe(async ({ moeda, data }) => ok({ ...(await ptax(moeda, data)), fonte: "BCB PTAX" })),
  );

  server.registerTool(
    "converter_moeda",
    {
      title: "Converter moeda pela PTAX",
      description:
        "Converts an amount between BRL and foreign currencies (or between two foreign currencies) using the PTAX selling rate.",
      inputSchema: {
        valor: z.number().positive().describe("Amount to convert"),
        de: moeda.describe("Source currency (ISO code, BRL allowed)"),
        para: moeda.describe("Target currency (ISO code, BRL allowed)"),
        data: isoDate.optional().describe("Rate date (YYYY-MM-DD). Defaults to today."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    safe(async ({ valor, de, para, data }) => {
      const taxa = async (c: string) => (c === "BRL" ? null : await ptax(c, data));
      const [origem, destino] = await Promise.all([taxa(de), taxa(para)]);
      const emReais = valor * (origem?.venda ?? 1);
      const convertido = emReais / (destino?.venda ?? 1);
      return ok({
        valor,
        de,
        para,
        resultado: Math.round(convertido * 100) / 100,
        taxas: [origem, destino].filter(Boolean),
        observacao: "Uses the PTAX selling rate; banks and brokers add spread and fees.",
      });
    }),
  );

  server.registerTool(
    "serie_bcb",
    {
      title: "Indicadores econômicos (BCB/SGS)",
      description:
        `Time series from Banco Central's SGS: ${INDICADORES.join(", ")}. ` +
        "Use `indicador` for the catalog or `codigo` for any SGS series code. " +
        "Returns the last N values, or a date range.",
      inputSchema: {
        indicador: z.enum(INDICADORES).optional().describe("Catalog indicator"),
        codigo: z.number().int().positive().optional().describe("Any SGS series code (overrides indicador)"),
        ultimos: z.number().int().min(1).max(20).optional().describe("Last N values (1–20). Default 12."),
        inicio: isoDate.optional().describe("Range start (YYYY-MM-DD)"),
        fim: isoDate.optional().describe("Range end (YYYY-MM-DD). Defaults to today."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    safe(async ({ indicador, codigo, ultimos, inicio, fim }) => {
      if (!indicador && !codigo) throw new Error("Provide `indicador` or `codigo`.");
      const meta = indicador ? SERIES[indicador] : undefined;
      const cod = codigo ?? meta!.codigo;
      const hoje = todayBr();
      const ate = toIso(hoje);
      type Ponto = { data: string; valor: number };
      const buscar = async (url: string): Promise<Ponto[]> =>
        (await getJson<{ data: string; valor: string }[]>(url))
          .map((p) => ({ data: brToIso(p.data), valor: Number(p.valor) }))
          // Some series (e.g. the Selic target) are published ahead of time; drop future dates.
          .filter((p) => p.data <= ate);
      const faixa = (de: Date, a: Date) => `${SGS}.${cod}/dados?formato=json&dataInicial=${toBr(de)}&dataFinal=${toBr(a)}`;

      let valores: Ponto[];
      if (inicio) {
        valores = await buscar(faixa(parseIso(inicio), fim ? parseIso(fim) : hoje));
      } else {
        const n = ultimos ?? 12;
        valores = await buscar(`${SGS}.${cod}/dados/ultimos/${n}?formato=json`);
        if (valores.length < n) {
          // "Last N" included future-dated points: ask for a window that ends today instead.
          const dias = { diária: 2 * n + 40, mensal: 31 * (n + 4), trimestral: 92 * (n + 3) }[meta?.periodicidade ?? "mensal"];
          valores = (await buscar(faixa(addDays(hoje, -(meta ? dias : 3650)), hoje))).slice(-n);
        }
      }
      return ok({
        codigo: cod,
        ...(meta && { nome: meta.nome, unidade: meta.unidade, periodicidade: meta.periodicidade }),
        valores,
        fonte: `BCB SGS ${cod}`,
      });
    }),
  );
}
