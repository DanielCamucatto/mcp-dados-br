import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { SERIES } from "./series.js";
import { registerBcbTools } from "./tools/bcb.js";
import { registerBrasilApiTools } from "./tools/brasilapi.js";

export const VERSION = "0.1.0";

export function createServer(): McpServer {
  const server = new McpServer(
    { name: "mcp-dados-br", version: VERSION },
    {
      instructions:
        "Brazilian public data. Use cotacao_ptax/converter_moeda for official exchange rates, serie_bcb for Selic, CDI, IPCA, IGP-M and unemployment, " +
        "and consultar_cep, consultar_cnpj, feriados_nacionais for registry data. Always cite the date and source returned by the tool.",
    },
  );

  registerBcbTools(server);
  registerBrasilApiTools(server);

  server.registerResource(
    "indicadores",
    "dados-br://indicadores",
    {
      title: "Catálogo de indicadores",
      description: "SGS series available by name in serie_bcb, with code, unit and frequency.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(SERIES, null, 2) }],
    }),
  );

  server.registerPrompt(
    "panorama_economico",
    {
      title: "Panorama econômico",
      description: "Short briefing on the Brazilian economy: Selic, inflation, unemployment and the dollar.",
      argsSchema: { publico: z.string().optional().describe("Who the briefing is for, e.g. 'investidor iniciante'") },
    },
    ({ publico }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              "Monte um panorama curto da economia brasileira hoje" +
              (publico ? ` para ${publico}` : "") +
              ". Use serie_bcb (selic_meta, ipca_12m, desemprego, ultimos: 3) e cotacao_ptax (USD). " +
              "Para cada indicador, diga o valor, a data e se está subindo ou caindo. Termine com 2 frases de leitura geral, citando as fontes.",
          },
        },
      ],
    }),
  );

  return server;
}
