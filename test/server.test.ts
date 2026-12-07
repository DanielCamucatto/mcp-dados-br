import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearCache } from "../src/http.js";
import { createServer } from "../src/server.js";

type Route = [RegExp, unknown, number?];
let routes: Route[] = [];
const requested: string[] = [];

beforeEach(() => {
  clearCache();
  requested.length = 0;
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = decodeURIComponent(String(input));
    requested.push(url);
    const route = routes.find(([re]) => re.test(url));
    if (!route) return new Response("not mocked", { status: 500 });
    return new Response(JSON.stringify(route[1]), { status: route[2] ?? 200 });
  });
});
afterEach(() => vi.unstubAllGlobals());

async function connect() {
  const server = createServer();
  const client = new Client({ name: "test", version: "1.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

const boletins = {
  value: [
    { cotacaoCompra: 5.5, cotacaoVenda: 5.51, dataHoraCotacao: "2026-11-27 10:10:12", tipoBoletim: "Abertura" },
    { cotacaoCompra: 5.56, cotacaoVenda: 5.5686, dataHoraCotacao: "2026-11-27 13:06:00", tipoBoletim: "Fechamento" },
  ],
};

describe("mcp-dados-br", () => {
  it("marks every tool as read-only, non-destructive and idempotent", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(6);
    for (const tool of tools) {
      expect(tool.annotations, tool.name).toEqual({
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      });
    }
  });

  it("lists tools, the indicator resource and the prompt", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["consultar_cep", "consultar_cnpj", "converter_moeda", "cotacao_ptax", "feriados_nacionais", "serie_bcb"],
    );
    expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
    const res = await client.readResource({ uri: "dados-br://indicadores" });
    const [content] = res.contents;
    expect("text" in content && JSON.parse(content.text).selic_meta.codigo).toBe(432);
    const prompt = await client.getPrompt({ name: "panorama_economico", arguments: { publico: "estudantes" } });
    expect(JSON.stringify(prompt.messages)).toContain("estudantes");
  });

  it("returns the closing PTAX bulletin, looking back from a weekend", async () => {
    routes = [[/CotacaoMoedaPeriodo/, boletins]];
    const client = await connect();
    const r = await client.callTool({ name: "cotacao_ptax", arguments: { moeda: "usd", data: "2026-11-29" } });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toMatchObject({ moeda: "USD", data: "2026-11-27", venda: 5.5686, boletim: "Fechamento" });
    expect(requested[0]).toContain("@dataInicial='11-19-2026'&@dataFinalCotacao='11-29-2026'");
  });

  it("converts USD to BRL with the PTAX selling rate", async () => {
    routes = [[/CotacaoMoedaPeriodo/, boletins]];
    const client = await connect();
    const r = await client.callTool({ name: "converter_moeda", arguments: { valor: 5000, de: "USD", para: "BRL" } });
    expect(r.structuredContent).toMatchObject({ resultado: 27843 });
  });

  it("reads an SGS date range and drops future-dated points", async () => {
    routes = [[/sgs\.432\/dados\?formato=json&dataInicial=01\/01\/2020&dataFinal=31\/01\/2020/, [
      { data: "01/01/2020", valor: "4.50" },
      { data: "02/01/2020", valor: "4.50" },
      { data: "31/12/2199", valor: "1.00" },
    ]]];
    const client = await connect();
    const r = await client.callTool({ name: "serie_bcb", arguments: { indicador: "selic_meta", inicio: "2020-01-01", fim: "2020-01-31" } });
    const sc = r.structuredContent as { valores: { data: string; valor: number }[]; unidade: string };
    expect(sc.unidade).toBe("% a.a.");
    expect(sc.valores).toEqual([{ data: "2020-01-01", valor: 4.5 }, { data: "2020-01-02", valor: 4.5 }]);
  });

  it("falls back to a date window when the last N points are all in the future", async () => {
    routes = [
      [/sgs\.432\/dados\/ultimos\/2/, [{ data: "30/12/2199", valor: "1.00" }, { data: "31/12/2199", valor: "1.00" }]],
      [/sgs\.432\/dados\?formato=json&dataInicial=/, [
        { data: "01/01/2020", valor: "4.25" }, { data: "02/01/2020", valor: "4.50" }, { data: "03/01/2020", valor: "4.50" },
      ]],
    ];
    const client = await connect();
    const r = await client.callTool({ name: "serie_bcb", arguments: { indicador: "selic_meta", ultimos: 2 } });
    expect((r.structuredContent as { valores: unknown[] }).valores).toEqual([
      { data: "2020-01-02", valor: 4.5 }, { data: "2020-01-03", valor: 4.5 },
    ]);
  });

  it("validates CNPJ before calling the API and omits partner data", async () => {
    routes = [[/cnpj\/v1\/00000000000191/, {
      cnpj: "00000000000191", razao_social: "BANCO DO BRASIL SA", nome_fantasia: "", descricao_situacao_cadastral: "ATIVA",
      data_inicio_atividade: "1966-08-01", cnae_fiscal: 6422100, cnae_fiscal_descricao: "Bancos múltiplos, com carteira comercial",
      descricao_porte: "DEMAIS", natureza_juridica: "Sociedade de Economia Mista", municipio: "BRASILIA", uf: "DF",
      opcao_pelo_simples: null, capital_social: 1, qsa: [{ nome_socio: "PESSOA" }],
    }]];
    const client = await connect();
    const bad = await client.callTool({ name: "consultar_cnpj", arguments: { cnpj: "00.000.000/0001-90" } });
    expect(bad.isError).toBe(true);
    expect(requested).toHaveLength(0);
    const good = await client.callTool({ name: "consultar_cnpj", arguments: { cnpj: "00.000.000/0001-91" } });
    expect(good.structuredContent).toMatchObject({ razao_social: "BANCO DO BRASIL SA", nome_fantasia: null, uf: "DF" });
    expect(JSON.stringify(good)).not.toContain("PESSOA");
  });

  it("turns API 404s into readable tool errors", async () => {
    routes = [[/cep\/v2/, { message: "not found" }, 404]];
    const client = await connect();
    const r = await client.callTool({ name: "consultar_cep", arguments: { cep: "99999-999" } });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r.content)).toContain("CEP 99999999 not found");
  });
});
