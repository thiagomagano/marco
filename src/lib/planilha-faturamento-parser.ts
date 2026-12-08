import * as XLSX from "xlsx";
import Decimal from "decimal.js";
import {
  type LinhaFaturamentoExtraida,
  type TipoNotaFaturada,
  parseValorBrasileiro,
  parseDataBrParaYmd,
  extrairNotaEParcelaDoTitulo,
} from "./pdf-valupi-parser.ts";
import { isValidYmd } from "./date-utils.ts";

Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

export interface MapeamentoColunasFaturamento {
  linhaCabecalho: number; // índice 0-based
  colTitulo: number | null;
  colCodigoCliente: number | null;
  colClienteNome: number | null;
  colClienteCnpj: number | null;
  colDataEmissao: number | null;
  colDataVencimento: number | null;
  colValor: number | null;
  colPesoKg: number | null;
  colSituacao: number | null;
}

export interface PreviewPlanilhaFaturamento {
  formato: "EXCEL_CSV";
  abaNome: string;
  cabecalhos: string[];
  amostraLinhas: string[][];
  totalLinhasBrutas: number;
  mapeamentoSugerido: MapeamentoColunasFaturamento;
}

function normHeader(h: string): string {
  return (h || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function parseExcelDateCell(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;

  if (typeof value === "number" && Number.isFinite(value) && value > 20000 && value < 80000) {
    // Serial de data Excel (base 1899-12-30)
    const utcMs = Math.round((value - 25569) * 86400 * 1000);
    const d = new Date(utcMs);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(d.getUTCDate()).padStart(2, "0");
    const ymd = `${yyyy}-${mm}-${dd}`;
    return isValidYmd(ymd) ? ymd : null;
  }

  const str = String(value).trim();
  if (!str) return null;
  const br = parseDataBrParaYmd(str);
  if (br) return br;

  // ISO parcial YYYY-MM-DD...
  const isoMatch = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch && isValidYmd(isoMatch[1])) return isoMatch[1];

  return null;
}

function lerMatrizPlanilha(input: Buffer | Uint8Array): {
  abaNome: string;
  rows: unknown[][];
} {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: false });
  const abaNome = workbook.SheetNames[0];
  if (!abaNome) {
    throw new Error("A planilha não possui nenhuma aba legível.");
  }
  const sheet = workbook.Sheets[abaNome];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: "",
  });
  return { abaNome, rows };
}

function detectarLinhaCabecalho(rows: unknown[][]): number {
  const limit = Math.min(rows.length, 15);
  for (let i = 0; i < limit; i++) {
    const nonEmpty = (rows[i] || []).filter((c) => String(c ?? "").trim() !== "");
    if (nonEmpty.length >= 3) {
      return i;
    }
  }
  return 0;
}

function sugerirMapeamento(
  cabecalhos: string[],
  linhaCabecalho: number
): MapeamentoColunasFaturamento {
  const norms = cabecalhos.map(normHeader);
  const findFirst = (patterns: RegExp[]): number | null => {
    for (const pat of patterns) {
      const idx = norms.findIndex((h) => pat.test(h));
      if (idx !== -1) return idx;
    }
    return null;
  };

  return {
    linhaCabecalho,
    colTitulo: findFirst([
      /\btitulo\b/,
      /\bnota\b/,
      /\bnf\b/,
      /\bnum.*nf\b/,
      /\bdocumento\b/,
    ]),
    colCodigoCliente: findFirst([
      /\bcli.*for\b/,
      /\bcod.*cli/,
      /\bcodigo\b/,
    ]),
    colClienteNome: findFirst([
      /\bcliente\b/,
      /\brazao\b/,
      /\bnome\b/,
      /\bdestinatario\b/,
    ]),
    colClienteCnpj: findFirst([/\bcnpj\b/, /\bcpf\b/]),
    colDataEmissao: findFirst([
      /\bemissao\b/,
      /\bdata.*nf\b/,
      /\bfaturamento\b/,
      /\bdata\b/,
    ]),
    colDataVencimento: findFirst([/\bvencimento\b/, /\bvencto\b/]),
    colValor: findFirst([
      /\bvalor\b/,
      /\btotal\b/,
      /\bliquido\b/,
      /\bfaturado\b/,
    ]),
    colPesoKg: findFirst([/\bpeso\b/, /\bkg\b/]),
    colSituacao: findFirst([/\bsituacao\b/, /\bstatus\b/, /\btipo\b/]),
  };
}

export function parseMapeamentoSalvo(
  jsonStr: string | null | undefined
): MapeamentoColunasFaturamento | null {
  if (!jsonStr) return null;
  try {
    const parsed = JSON.parse(jsonStr);
    if (parsed && typeof parsed === "object") {
      return {
        linhaCabecalho:
          typeof parsed.linhaCabecalho === "number" ? parsed.linhaCabecalho : 0,
        colTitulo: typeof parsed.colTitulo === "number" ? parsed.colTitulo : null,
        colCodigoCliente:
          typeof parsed.colCodigoCliente === "number" ? parsed.colCodigoCliente : null,
        colClienteNome:
          typeof parsed.colClienteNome === "number" ? parsed.colClienteNome : null,
        colClienteCnpj:
          typeof parsed.colClienteCnpj === "number" ? parsed.colClienteCnpj : null,
        colDataEmissao:
          typeof parsed.colDataEmissao === "number" ? parsed.colDataEmissao : null,
        colDataVencimento:
          typeof parsed.colDataVencimento === "number"
            ? parsed.colDataVencimento
            : null,
        colValor: typeof parsed.colValor === "number" ? parsed.colValor : null,
        colPesoKg: typeof parsed.colPesoKg === "number" ? parsed.colPesoKg : null,
        colSituacao:
          typeof parsed.colSituacao === "number" ? parsed.colSituacao : null,
      };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Gera prévia da planilha (Excel ou CSV) e sugere o mapeamento de colunas.
 */
export function lerPreviewPlanilhaFaturamento(
  input: Buffer | Uint8Array,
  mapeamentoSalvo?: MapeamentoColunasFaturamento | null
): PreviewPlanilhaFaturamento {
  const { abaNome, rows } = lerMatrizPlanilha(input);
  if (rows.length === 0) {
    throw new Error("A planilha está vazia.");
  }

  const linhaCabecalho =
    mapeamentoSalvo && mapeamentoSalvo.linhaCabecalho < rows.length
      ? mapeamentoSalvo.linhaCabecalho
      : detectarLinhaCabecalho(rows);

  const rawHeaders = rows[linhaCabecalho] || [];
  const cabecalhos = rawHeaders.map((c, idx) => {
    const text = String(c ?? "").trim();
    return text || `Coluna ${idx + 1}`;
  });

  const autoMap = sugerirMapeamento(cabecalhos, linhaCabecalho);
  const mapeamentoSugerido =
    mapeamentoSalvo &&
    (mapeamentoSalvo.colValor === null || mapeamentoSalvo.colValor < cabecalhos.length) &&
    (mapeamentoSalvo.colClienteNome === null ||
      mapeamentoSalvo.colClienteNome < cabecalhos.length)
      ? {
          ...autoMap,
          ...mapeamentoSalvo,
          linhaCabecalho,
        }
      : autoMap;

  const amostraLinhas = rows
    .slice(linhaCabecalho + 1, linhaCabecalho + 9)
    .map((r) =>
      cabecalhos.map((_, idx) => String(r?.[idx] ?? "").trim())
    );

  return {
    formato: "EXCEL_CSV",
    abaNome,
    cabecalhos,
    amostraLinhas,
    totalLinhasBrutas: Math.max(0, rows.length - linhaCabecalho - 1),
    mapeamentoSugerido,
  };
}

/**
 * Extrai linhas estruturadas de faturamento a partir de Excel/CSV usando o mapeamento informado.
 */
export function extrairLinhasPlanilhaFaturamento(
  input: Buffer | Uint8Array,
  mapeamento: MapeamentoColunasFaturamento
): {
  linhas: LinhaFaturamentoExtraida[];
  totalExtraido: number;
  anoMesSugerido: string | null;
} {
  if (
    mapeamento.colClienteNome === null ||
    mapeamento.colValor === null ||
    mapeamento.colDataEmissao === null
  ) {
    throw new Error(
      "Mapeie pelo menos as colunas obrigatórias: Cliente (Nome), Data de Emissão e Valor."
    );
  }

  const { rows } = lerMatrizPlanilha(input);
  const linhas: LinhaFaturamentoExtraida[] = [];
  let ordemLinha = 0;

  for (let i = mapeamento.linhaCabecalho + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const getCell = (col: number | null) =>
      col !== null && col >= 0 ? r[col] : undefined;

    const clienteNome = String(getCell(mapeamento.colClienteNome) ?? "").trim();
    const valorRaw = getCell(mapeamento.colValor);
    const dataRaw = getCell(mapeamento.colDataEmissao);

    // Pula linhas vazias ou de totalização no rodapé
    if (!clienteNome && (valorRaw === "" || valorRaw === undefined)) continue;
    if (/^(total|subtotal|total geral|resumo)\b/i.test(clienteNome)) continue;

    const valorFaturado = parseValorBrasileiro(
      typeof valorRaw === "number" ? valorRaw : String(valorRaw ?? "")
    );
    const dataEmissaoYmd = parseExcelDateCell(dataRaw);

    if (!clienteNome || valorFaturado === null || !dataEmissaoYmd) {
      continue;
    }

    const tituloRaw = String(getCell(mapeamento.colTitulo) ?? "").trim();
    const titulo = tituloRaw || `LINHA-${i + 1}`;
    const { numeroNota, parcela } = extrairNotaEParcelaDoTitulo(titulo);
    const codigoClienteExterno =
      String(getCell(mapeamento.colCodigoCliente) ?? "").trim() || null;
    const clienteCnpjArquivo =
      String(getCell(mapeamento.colClienteCnpj) ?? "").trim() || null;
    const dataVencimentoYmd = parseExcelDateCell(
      getCell(mapeamento.colDataVencimento)
    );
    const pesoRaw = getCell(mapeamento.colPesoKg);
    const pesoFaturadoKg =
      pesoRaw !== undefined && pesoRaw !== ""
        ? parseValorBrasileiro(typeof pesoRaw === "number" ? pesoRaw : String(pesoRaw))
        : null;
    const situacaoArquivo =
      String(getCell(mapeamento.colSituacao) ?? "").trim() || null;

    const sitLower = (situacaoArquivo || "").toLowerCase();
    let tipoSugerido: TipoNotaFaturada = "NORMAL";
    if (sitLower.includes("cancelad")) {
      tipoSugerido = "IGNORADA";
    } else if (valorFaturado < 0 || sitLower.includes("devol")) {
      tipoSugerido = "DEVOLUCAO";
    }

    ordemLinha += 1;
    linhas.push({
      ordemLinha,
      titulo,
      numeroNota,
      parcela,
      nossoNumero: null,
      codigoClienteExterno,
      clienteNomeArquivo: clienteNome,
      clienteCnpjArquivo,
      dataEmissaoYmd,
      dataVencimentoYmd,
      valorFaturado,
      pesoFaturadoKg,
      situacaoArquivo,
      operacaoArquivo: null,
      percentualArquivo: null,
      comissaoArquivo: null,
      tipoSugerido,
    });
  }

  if (linhas.length === 0) {
    throw new Error(
      "Nenhuma linha válida de faturamento foi encontrada com o mapeamento selecionado."
    );
  }

  let totalDec = new Decimal(0);
  const contagemMes = new Map<string, number>();
  for (const l of linhas) {
    if (l.tipoSugerido !== "IGNORADA") {
      totalDec = totalDec.plus(l.valorFaturado);
    }
    const ym = l.dataEmissaoYmd.slice(0, 7);
    contagemMes.set(ym, (contagemMes.get(ym) || 0) + 1);
  }

  const anoMesSugerido =
    Array.from(contagemMes.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  return {
    linhas,
    totalExtraido: totalDec.toDecimalPlaces(2).toNumber(),
    anoMesSugerido,
  };
}
