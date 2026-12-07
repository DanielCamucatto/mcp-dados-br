import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cnpjValido, normalizarCnpj } from "../cnpj.js";
import { ApiError, getJson } from "../http.js";
import { ok, safe } from "../result.js";

const BRASIL_API = "https://brasilapi.com.br/api";
const DAY = 24 * 60 * 60_000;

/** BrasilAPI answers 404 for unknown CEP/CNPJ; turn that into a clear message. */
async function lookup<T>(url: string, notFound: string): Promise<T> {
  try {
    return await getJson<T>(url, { ttlMs: DAY });
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) throw new Error(notFound);
    throw err;
  }
}

interface Cep {
  cep: string;
  state: string;
  city: string;
  neighborhood?: string;
  street?: string;
  location?: { coordinates?: { latitude?: string; longitude?: string } };
}

interface Cnpj {
  cnpj: string;
  razao_social: string;
  nome_fantasia: string | null;
  descricao_situacao_cadastral: string;
  data_inicio_atividade: string;
  cnae_fiscal: number;
  cnae_fiscal_descricao: string;
  descricao_porte: string;
  natureza_juridica: string;
  municipio: string;
  uf: string;
  opcao_pelo_simples: boolean | null;
  capital_social: number;
}

interface Feriado {
  date: string;
  name: string;
  type: string;
}

export function registerBrasilApiTools(server: McpServer): void {
  server.registerTool(
    "consultar_cep",
    {
      title: "Consultar CEP",
      description: "Looks up a Brazilian postal code (CEP): street, neighborhood, city, state and coordinates when available.",
      inputSchema: { cep: z.string().describe("CEP with or without hyphen, e.g. 01001-000") },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    safe(async ({ cep }) => {
      const digits = cep.replace(/\D/g, "");
      if (digits.length !== 8) throw new Error("CEP must have 8 digits.");
      const r = await lookup<Cep>(`${BRASIL_API}/cep/v2/${digits}`, `CEP ${digits} not found.`);
      return ok({
        cep: r.cep,
        logradouro: r.street || null,
        bairro: r.neighborhood || null,
        cidade: r.city,
        uf: r.state,
        coordenadas: r.location?.coordinates?.latitude
          ? { lat: Number(r.location.coordinates.latitude), lon: Number(r.location.coordinates.longitude) }
          : null,
        fonte: "BrasilAPI",
      });
    }),
  );

  server.registerTool(
    "consultar_cnpj",
    {
      title: "Consultar CNPJ",
      description:
        "Company registration data from Receita Federal (via BrasilAPI): legal name, status, main activity (CNAE), size and location. " +
        "Validates check digits first, including the new alphanumeric CNPJ. Partner (QSA) personal data is intentionally omitted.",
      inputSchema: { cnpj: z.string().describe("CNPJ with or without punctuation") },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    safe(async ({ cnpj }) => {
      const c = normalizarCnpj(cnpj);
      if (!cnpjValido(c)) throw new Error(`Invalid CNPJ: ${cnpj} (check digits do not match).`);
      const r = await lookup<Cnpj>(`${BRASIL_API}/cnpj/v1/${c}`, `CNPJ ${c} not found.`);
      return ok({
        cnpj: r.cnpj,
        razao_social: r.razao_social,
        nome_fantasia: r.nome_fantasia || null,
        situacao: r.descricao_situacao_cadastral,
        abertura: r.data_inicio_atividade,
        atividade_principal: { cnae: r.cnae_fiscal, descricao: r.cnae_fiscal_descricao },
        natureza_juridica: r.natureza_juridica,
        porte: r.descricao_porte,
        simples_nacional: r.opcao_pelo_simples,
        capital_social: r.capital_social,
        municipio: r.municipio,
        uf: r.uf,
        fonte: "Receita Federal via BrasilAPI",
      });
    }),
  );

  server.registerTool(
    "feriados_nacionais",
    {
      title: "Feriados nacionais",
      description: "Brazilian national holidays for a year, including movable ones (Carnival, Good Friday, Corpus Christi).",
      inputSchema: { ano: z.number().int().min(1900).max(2199).describe("Year, e.g. 2027") },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    safe(async ({ ano }) => {
      const r = await getJson<Feriado[]>(`${BRASIL_API}/feriados/v1/${ano}`, { ttlMs: DAY });
      return ok({ ano, total: r.length, feriados: r.map((f) => ({ data: f.date, nome: f.name, tipo: f.type })) });
    }),
  );
}
