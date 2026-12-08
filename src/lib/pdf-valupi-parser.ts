import zlib from "node:zlib";
import Decimal from "decimal.js";
import { isValidYmd } from "./date-utils.ts";

Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

export type TipoNotaFaturada = "NORMAL" | "DEVOLUCAO" | "IGNORADA";

export interface LinhaFaturamentoExtraida {
  ordemLinha: number;
  titulo: string;
  numeroNota: string;
  parcela: string | null;
  nossoNumero: string | null;
  codigoClienteExterno: string | null;
  clienteNomeArquivo: string;
  clienteCnpjArquivo: string | null;
  dataEmissaoYmd: string;
  dataVencimentoYmd: string | null;
  valorFaturado: number;
  pesoFaturadoKg: number | null;
  situacaoArquivo: string | null;
  operacaoArquivo: string | null;
  percentualArquivo: number | null;
  comissaoArquivo: number | null;
  tipoSugerido: TipoNotaFaturada;
}

export interface ConferenciaPdfResult {
  qtdExtraida: number;
  qtdDeclarada: number | null;
  totalExtraido: number;
  totalDeclarado: number | null;
  confereQtd: boolean;
  confereTotal: boolean;
  confereTudo: boolean;
}

export interface PdfValupiParseResult {
  formato: "PDF_VALUPI_ATAK";
  frigorificoNomeArquivo: string | null;
  frigorificoCnpjArquivo: string | null;
  representanteArquivo: string | null;
  periodoInicioStr: string | null;
  periodoFimStr: string | null;
  anoMesSugerido: string | null;
  linhas: LinhaFaturamentoExtraida[];
  conferencia: ConferenciaPdfResult;
  paginasLidas: number;
}

interface PositionedText {
  x: number;
  y: number;
  text: string;
}

// Mapa parcial de bytes 0x80..0x9F de Windows-1252 para Unicode
const WIN1252_EXTRA: Record<number, number> = {
  0x80: 0x20ac,
  0x82: 0x201a,
  0x83: 0x0192,
  0x84: 0x201e,
  0x85: 0x2026,
  0x86: 0x2020,
  0x87: 0x2021,
  0x88: 0x02c6,
  0x89: 0x2030,
  0x8a: 0x0160,
  0x8b: 0x2039,
  0x8c: 0x0152,
  0x8e: 0x017d,
  0x91: 0x2018,
  0x92: 0x2019,
  0x93: 0x201c,
  0x94: 0x201d,
  0x95: 0x2022,
  0x96: 0x2013,
  0x97: 0x2014,
  0x98: 0x02dc,
  0x99: 0x2122,
  0x9a: 0x0161,
  0x9b: 0x203a,
  0x9c: 0x0153,
  0x9e: 0x017e,
  0x9f: 0x0178,
};

function decodePdfLiteralString(raw: string): string {
  const chars: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "\\" && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === "n") {
        chars.push("\n");
        i += 1;
      } else if (next === "r") {
        chars.push("\r");
        i += 1;
      } else if (next === "t") {
        chars.push("\t");
        i += 1;
      } else if (next === "b") {
        chars.push("\b");
        i += 1;
      } else if (next === "f") {
        chars.push("\f");
        i += 1;
      } else if (next === "(" || next === ")" || next === "\\") {
        chars.push(next);
        i += 1;
      } else if (next === "\r" || next === "\n") {
        // Quebra de linha escapada
        if (next === "\r" && raw[i + 2] === "\n") i += 2;
        else i += 1;
      } else if (/[0-7]/.test(next)) {
        let octal = next;
        let advance = 1;
        if (i + 2 < raw.length && /[0-7]/.test(raw[i + 2])) {
          octal += raw[i + 2];
          advance += 1;
          if (i + 3 < raw.length && /[0-7]/.test(raw[i + 3])) {
            octal += raw[i + 3];
            advance += 1;
          }
        }
        const code = parseInt(octal, 8);
        chars.push(String.fromCharCode(WIN1252_EXTRA[code] ?? code));
        i += advance;
      } else {
        chars.push(next);
        i += 1;
      }
    } else {
      const code = raw.charCodeAt(i);
      chars.push(String.fromCharCode(WIN1252_EXTRA[code] ?? code));
    }
  }
  return chars.join("");
}

/**
 * Extrai todos os blocos de texto posicionados (x, y) de um stream de conteúdo PDF.
 */
function extractPositionedTextFromStream(content: string): PositionedText[] {
  const results: PositionedText[] = [];
  let inText = false;
  let tx = 0;
  let ty = 0;
  let leading = 0;

  // Tokenizador simples de operadores PDF relevantes dentro de BT ... ET
  let i = 0;
  const len = content.length;
  const numStack: number[] = [];
  let lastString: string | null = null;
  let lastArrayStrings: string[] | null = null;

  const isWhitespace = (c: string) =>
    c === " " || c === "\t" || c === "\r" || c === "\n" || c === "\f" || c === "\0";
  const isDelimiter = (c: string) =>
    isWhitespace(c) ||
    c === "(" ||
    c === ")" ||
    c === "[" ||
    c === "]" ||
    c === "<" ||
    c === ">" ||
    c === "/" ||
    c === "%";

  const readLiteralString = (): string => {
    // content[i] === "("
    i += 1;
    let depth = 1;
    let buf = "";
    while (i < len && depth > 0) {
      const c = content[i];
      if (c === "\\" && i + 1 < len) {
        buf += c + content[i + 1];
        i += 2;
        continue;
      }
      if (c === "(") {
        depth += 1;
        buf += c;
      } else if (c === ")") {
        depth -= 1;
        if (depth > 0) buf += c;
      } else {
        buf += c;
      }
      i += 1;
    }
    return decodePdfLiteralString(buf);
  };

  const readHexString = (): string => {
    // content[i] === "<"
    i += 1;
    let hex = "";
    while (i < len && content[i] !== ">") {
      if (!isWhitespace(content[i])) hex += content[i];
      i += 1;
    }
    if (i < len && content[i] === ">") i += 1;
    if (hex.length % 2 === 1) hex += "0";
    let out = "";
    for (let k = 0; k < hex.length; k += 2) {
      const byte = parseInt(hex.slice(k, k + 2), 16);
      if (!Number.isNaN(byte)) {
        out += String.fromCharCode(WIN1252_EXTRA[byte] ?? byte);
      }
    }
    return out;
  };

  while (i < len) {
    const c = content[i];

    if (isWhitespace(c)) {
      i += 1;
      continue;
    }

    // Comentário PDF
    if (c === "%") {
      while (i < len && content[i] !== "\n" && content[i] !== "\r") i += 1;
      continue;
    }

    // String literal (...)
    if (c === "(") {
      lastString = readLiteralString();
      lastArrayStrings = null;
      continue;
    }

    // Array [...] (usado por TJ)
    if (c === "[") {
      i += 1;
      const parts: string[] = [];
      while (i < len && content[i] !== "]") {
        if (content[i] === "(") {
          parts.push(readLiteralString());
        } else if (content[i] === "<" && content[i + 1] !== "<") {
          parts.push(readHexString());
        } else {
          i += 1;
        }
      }
      if (i < len && content[i] === "]") i += 1;
      lastArrayStrings = parts;
      lastString = null;
      continue;
    }

    // Dicionário << ... >> ou hex string <...>
    if (c === "<") {
      if (content[i + 1] === "<") {
        i += 2;
      } else {
        lastString = readHexString();
        lastArrayStrings = null;
      }
      continue;
    }
    if (c === ">") {
      i += 1;
      continue;
    }

    // Nome /Fonte
    if (c === "/") {
      i += 1;
      while (i < len && !isDelimiter(content[i])) i += 1;
      continue;
    }

    // Número ou operador
    const start = i;
    while (i < len && !isDelimiter(content[i])) i += 1;
    const token = content.slice(start, i);

    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(token)) {
      numStack.push(Number(token));
      continue;
    }

    // Operadores
    if (token === "BT") {
      inText = true;
      tx = 0;
      ty = 0;
      numStack.length = 0;
    } else if (token === "ET") {
      inText = false;
      numStack.length = 0;
    } else if (inText && token === "Tm") {
      if (numStack.length >= 6) {
        const f = numStack[numStack.length - 1];
        const e = numStack[numStack.length - 2];
        tx = e;
        ty = f;
      }
      numStack.length = 0;
    } else if (inText && (token === "Td" || token === "TD")) {
      if (numStack.length >= 2) {
        const dy = numStack[numStack.length - 1];
        const dx = numStack[numStack.length - 2];
        tx += dx;
        ty += dy;
        if (token === "TD") leading = -dy;
      }
      numStack.length = 0;
    } else if (inText && token === "TL") {
      if (numStack.length >= 1) {
        leading = numStack[numStack.length - 1];
      }
      numStack.length = 0;
    } else if (inText && token === "T*") {
      ty -= leading;
      numStack.length = 0;
    } else if (inText && (token === "Tj" || token === "'")) {
      if (token === "'") ty -= leading;
      if (lastString !== null && lastString.trim()) {
        results.push({ x: tx, y: ty, text: lastString.trim() });
      }
      lastString = null;
      numStack.length = 0;
    } else if (inText && token === "TJ") {
      if (lastArrayStrings && lastArrayStrings.length > 0) {
        const joined = lastArrayStrings.join("").trim();
        if (joined) {
          results.push({ x: tx, y: ty, text: joined });
        }
      }
      lastArrayStrings = null;
      numStack.length = 0;
    } else {
      numStack.length = 0;
    }
  }

  return results;
}

/**
 * Extrai todos os streams de texto de páginas de um PDF.
 */
function extractPdfPageTextStreams(buffer: Buffer): PositionedText[][] {
  const latin1 = buffer.toString("latin1");
  const pages: PositionedText[][] = [];

  let idx = 0;
  while ((idx = latin1.indexOf("stream", idx)) !== -1) {
    // Evita casar com "endstream"
    if (idx >= 3 && latin1.slice(idx - 3, idx) === "end") {
      idx += 6;
      continue;
    }

    let start = idx + 6;
    if (latin1[start] === "\r" && latin1[start + 1] === "\n") {
      start += 2;
    } else if (latin1[start] === "\n" || latin1[start] === "\r") {
      start += 1;
    } else {
      idx += 6;
      continue;
    }

    const end = latin1.indexOf("endstream", start);
    if (end === -1) break;

    const raw = buffer.subarray(start, end);
    let content = "";
    try {
      content = zlib.inflateSync(raw).toString("latin1");
    } catch {
      // Pode ser stream não-comprimido
      content = raw.toString("latin1");
    }

    if (
      content.includes("BT") &&
      content.includes("ET") &&
      (content.includes("Tj") || content.includes("TJ")) &&
      !content.includes("begincmap")
    ) {
      const items = extractPositionedTextFromStream(content);
      if (items.length > 0) {
        pages.push(items);
      }
    }

    idx = end + 9;
  }

  return pages;
}

/**
 * Agrupa itens posicionados da página em linhas visuais (ordenando de cima para baixo
 * e da esquerda para a direita dentro de cada linha).
 */
function groupItemsIntoVisualRows(items: PositionedText[]): PositionedText[][] {
  // No sistema de coordenadas PDF, Y maior está mais acima (ou menos negativo quando há translação)
  const sorted = [...items].sort((a, b) => {
    if (Math.abs(b.y - a.y) > 2.5) return b.y - a.y;
    return a.x - b.x;
  });

  const rows: PositionedText[][] = [];
  for (const item of sorted) {
    const lastRow = rows[rows.length - 1];
    if (lastRow && Math.abs(lastRow[0].y - item.y) <= 2.5) {
      lastRow.push(item);
    } else {
      rows.push([item]);
    }
  }

  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
  }
  return rows;
}

/**
 * Converte valor monetário/numérico brasileiro com suporte a parênteses negativos:
 * "2.099,20" -> 2099.2
 * "(3.386,50)" -> -3386.5
 * "-1.200,00" -> -1200
 */
export function parseValorBrasileiro(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? new Decimal(raw).toDecimalPlaces(2).toNumber() : null;
  }

  let s = raw.trim();
  if (!s) return null;

  let negativo = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    negativo = true;
    s = s.slice(1, -1).trim();
  }
  if (s.startsWith("-")) {
    negativo = true;
    s = s.slice(1).trim();
  }

  // Remove símbolo R$ e espaços
  s = s.replace(/^R\$\s*/i, "").replace(/\s+/g, "");

  // Se tiver vírgula, assume padrão BR (ponto = milhar, vírgula = decimal)
  if (s.includes(",")) {
    s = s.replace(/\./g, "").replace(",", ".");
  }

  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const val = new Decimal(s);
  const signed = negativo ? val.negated() : val;
  return signed.toDecimalPlaces(2).toNumber();
}

export function parsePercentualBrasileiro(raw: string | null | undefined): number | null {
  if (!raw) return null;
  let s = raw.trim();
  if (!s) return null;
  let negativo = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    negativo = true;
    s = s.slice(1, -1).trim();
  }
  if (s.startsWith("-")) {
    negativo = true;
    s = s.slice(1).trim();
  }
  s = s.replace("%", "").replace(/\./g, "").replace(",", ".").trim();
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const val = new Decimal(s);
  return (negativo ? val.negated() : val).toDecimalPlaces(3).toNumber();
}

/**
 * Converte data DD/MM/AA ou DD/MM/AAAA para YYYY-MM-DD.
 */
export function parseDataBrParaYmd(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  const maybeYmd: string | null = s;
  if (isValidYmd(maybeYmd)) return maybeYmd;

  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/);
  if (!m) return null;
  const dd = m[1];
  const mm = m[2];
  let yyyy = m[3];
  if (yyyy.length === 2) {
    const yy = Number(yyyy);
    yyyy = String(yy <= 79 ? 2000 + yy : 1900 + yy);
  }
  const ymd = `${yyyy}-${mm}-${dd}`;
  return isValidYmd(ymd) ? ymd : null;
}

/**
 * Extrai número da nota e parcela a partir do título do ERP Atak:
 * "200-NE-006-41229-1" -> { numeroNota: "41229", parcela: "1" }
 * "200-ADE-006-42251-1" -> { numeroNota: "42251", parcela: "1" }
 */
export function extrairNotaEParcelaDoTitulo(titulo: string): {
  numeroNota: string;
  parcela: string | null;
} {
  const limpo = (titulo || "").trim();
  const atakMatch = limpo.match(/^\d+-[A-Z]+-\d+-(\d+)-(\d+)$/i);
  if (atakMatch) {
    return {
      numeroNota: atakMatch[1],
      parcela: atakMatch[2],
    };
  }

  const simples = limpo.match(/^(\d+)[/-](\d+)$/);
  if (simples) {
    return {
      numeroNota: simples[1],
      parcela: simples[2],
    };
  }

  return {
    numeroNota: limpo || "-",
    parcela: null,
  };
}

const TITULO_ATAK_REGEX = /^\d{2,4}-[A-Z]{2,5}-\d{2,4}-\d+-\d+$/i;
const DATA_CURTA_REGEX = /^\d{2}\/\d{2}\/\d{2,4}$/;
const CNPJ_REGEX = /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/;

/**
 * Faz o parse completo do relatório PDF WRPAG024 - PROVISÃO DE COMISSÃO DE VENDA
 * gerado pelo ERP Atak (usado pelo Frigorífico Valupi).
 */
export function parsePdfValupiAtak(input: Buffer | Uint8Array): PdfValupiParseResult {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const pages = extractPdfPageTextStreams(buffer);

  if (pages.length === 0) {
    throw new Error(
      "Não foi possível extrair texto deste PDF. Verifique se o arquivo é o PDF original gerado pelo sistema do frigorífico (não escaneado)."
    );
  }

  let frigorificoNomeArquivo: string | null = null;
  let frigorificoCnpjArquivo: string | null = null;
  let representanteArquivo: string | null = null;
  let periodoInicioStr: string | null = null;
  let periodoFimStr: string | null = null;
  let qtdDeclarada: number | null = null;
  let totalDeclarado: number | null = null;

  const linhas: LinhaFaturamentoExtraida[] = [];
  let ordemLinha = 0;

  for (const pageItems of pages) {
    const rows = groupItemsIntoVisualRows(pageItems);

    // Captura posições X do cabeçalho da tabela nesta página (quando presente)
    let xNossoNumero = 122.5;
    let xCliFor = 202.5;
    let xNome = 245.25;
    let xEmissao = 418;
    let xVencimento = 484;

    for (const row of rows) {
      const joined = row.map((c) => c.text).join(" ");

      // Cabeçalho da empresa / CNPJ
      if (!frigorificoCnpjArquivo) {
        const cnpjMatch = joined.match(CNPJ_REGEX);
        if (cnpjMatch) {
          frigorificoCnpjArquivo = cnpjMatch[0];
          const firstText = row[0]?.text?.trim();
          if (firstText && !CNPJ_REGEX.test(firstText)) {
            frigorificoNomeArquivo = firstText;
          }
        }
      }

      // Representante
      if (!representanteArquivo && /^Vendedor:/i.test(joined)) {
        representanteArquivo = joined.replace(/^Vendedor:\s*/i, "").trim();
      }

      // Filtros utilizados: Data emissao entre DD/MM/AAAA e DD/MM/AAAA
      const periodoMatch = joined.match(
        /Data\s+emiss[aã]o\s+entre\s+(\d{2}\/\d{2}\/\d{4})\s+e\s+(\d{2}\/\d{2}\/\d{4})/i
      );
      if (periodoMatch) {
        periodoInicioStr = parseDataBrParaYmd(periodoMatch[1]);
        periodoFimStr = parseDataBrParaYmd(periodoMatch[2]);
      }

      // Totalizador de títulos e valor total do relatório
      const qtdeMatch = joined.match(/Qtde\.?\s*(?:Total\s*)?de\s*t[íi]tulos:\s*(\d+)/i);
      if (qtdeMatch) {
        qtdDeclarada = Number(qtdeMatch[1]);
      }

      if (/Total\s+do\s+vendedor/i.test(joined) || /^Total\s+Geral:/i.test(joined)) {
        // Pega o maior valor monetário à esquerda (ou o primeiro valor após o rótulo, que é o Valor Total)
        const valoresNaLinha = row
          .map((c) => ({ x: c.x, v: parseValorBrasileiro(c.text) }))
          .filter((item): item is { x: number; v: number } => item.v !== null);
        if (valoresNaLinha.length >= 2) {
          // Na linha "Total do vendedor ...: 209.258,17  5.234,83" o primeiro valor é o Valor Total
          totalDeclarado = valoresNaLinha[0].v;
        }
      }

      // Detecta cabeçalho da tabela para calibrar coordenadas X dinamicamente
      if (
        row.some((c) => /^T[íi]tulo$/i.test(c.text)) &&
        row.some((c) => /^Nome$/i.test(c.text))
      ) {
        const cNosso = row.find((c) => /Nosso\s+n[úu]mero/i.test(c.text));
        const cCli = row.find((c) => /Cli\.?\/For\.?/i.test(c.text));
        const cNome = row.find((c) => /^Nome$/i.test(c.text));
        const cEmis = row.find((c) => /^Emiss[aã]o$/i.test(c.text));
        const cVenc = row.find((c) => /^Vencimento$/i.test(c.text));
        if (cNosso) xNossoNumero = cNosso.x;
        if (cCli) xCliFor = cCli.x;
        if (cNome) xNome = cNome.x;
        if (cEmis) xEmissao = cEmis.x;
        if (cVenc) xVencimento = cVenc.x;
        continue;
      }

      // Detecta linha de título da tabela
      const firstCell = row[0];
      if (!firstCell || !TITULO_ATAK_REGEX.test(firstCell.text)) {
        continue;
      }

      const titulo = firstCell.text;
      const { numeroNota, parcela } = extrairNotaEParcelaDoTitulo(titulo);

      let nossoNumero: string | null = null;
      let codigoClienteExterno: string | null = null;
      const nomePartes: string[] = [];
      let dataEmissaoRaw: string | null = null;
      let dataVencimentoRaw: string | null = null;
      let situacaoArquivo: string | null = null;
      let operacaoArquivo: string | null = null;
      const numericosDireita: Array<{ x: number; raw: string }> = [];

      for (let k = 1; k < row.length; k++) {
        const cell = row[k];
        const t = cell.text;

        if (DATA_CURTA_REGEX.test(t)) {
          if (!dataEmissaoRaw && cell.x < (xEmissao + xVencimento) / 2 + 15) {
            dataEmissaoRaw = t;
          } else if (!dataVencimentoRaw) {
            dataVencimentoRaw = t;
          } else if (!dataEmissaoRaw) {
            dataEmissaoRaw = t;
          }
          continue;
        }

        if (/^(Aberto|Liquidado|Cancelado|Baixado|Parcial)$/i.test(t)) {
          situacaoArquivo = t;
          continue;
        }

        if (/^TREC[A-Z0-9]*$/i.test(t) || /^[A-Z]{4,10}$/.test(t) && cell.x > xVencimento + 100) {
          operacaoArquivo = t;
          continue;
        }

        // Região à esquerda do Nome: Nosso número (x ~122) e Cli./For. (x ~202)
        if (cell.x < xNome - 6) {
          const midNossoCli = (xNossoNumero + xCliFor) / 2;
          if (cell.x < midNossoCli) {
            nossoNumero = t;
          } else {
            codigoClienteExterno = t;
          }
          continue;
        }

        // Região do Nome (entre xNome e xEmissao)
        if (cell.x >= xNome - 6 && cell.x < xEmissao - 10) {
          nomePartes.push(t);
          continue;
        }

        // Região numérica à direita do Vencimento: Valor, Percentual, Comissão
        if (cell.x >= xVencimento + 20) {
          numericosDireita.push({ x: cell.x, raw: t });
        }
      }

      numericosDireita.sort((a, b) => a.x - b.x);
      const valorFaturado =
        numericosDireita.length >= 1
          ? parseValorBrasileiro(numericosDireita[0].raw)
          : null;
      const percentualArquivo =
        numericosDireita.length >= 2
          ? parsePercentualBrasileiro(numericosDireita[1].raw)
          : null;
      const comissaoArquivo =
        numericosDireita.length >= 3
          ? parseValorBrasileiro(numericosDireita[2].raw)
          : null;

      const dataEmissaoYmd = parseDataBrParaYmd(dataEmissaoRaw);
      const dataVencimentoYmd = parseDataBrParaYmd(dataVencimentoRaw);
      const clienteNomeArquivo = nomePartes.join(" ").trim();

      if (!dataEmissaoYmd || valorFaturado === null || !clienteNomeArquivo) {
        continue;
      }

      const situacaoLower = (situacaoArquivo || "").toLowerCase();
      const operacaoUpper = (operacaoArquivo || "").toUpperCase();
      let tipoSugerido: TipoNotaFaturada = "NORMAL";
      if (situacaoLower.includes("cancelad")) {
        tipoSugerido = "IGNORADA";
      } else if (
        valorFaturado < 0 ||
        operacaoUpper === "TRECAD" ||
        /-ADE-/i.test(titulo)
      ) {
        tipoSugerido = "DEVOLUCAO";
      }

      ordemLinha += 1;
      linhas.push({
        ordemLinha,
        titulo,
        numeroNota,
        parcela,
        nossoNumero,
        codigoClienteExterno,
        clienteNomeArquivo,
        clienteCnpjArquivo: null,
        dataEmissaoYmd,
        dataVencimentoYmd,
        valorFaturado,
        pesoFaturadoKg: null,
        situacaoArquivo,
        operacaoArquivo,
        percentualArquivo,
        comissaoArquivo,
        tipoSugerido,
      });
    }
  }

  if (linhas.length === 0) {
    throw new Error(
      "Nenhuma linha de título no padrão Valupi/Atak (WRPAG024) foi encontrada neste PDF."
    );
  }

  // Soma total dos valores extraídos (títulos cancelados têm valor 0,00; devoluções são negativas)
  let totalDec = new Decimal(0);
  for (const l of linhas) {
    if (l.tipoSugerido !== "IGNORADA") {
      totalDec = totalDec.plus(l.valorFaturado);
    }
  }
  const totalExtraido = totalDec.toDecimalPlaces(2).toNumber();

  // Competência sugerida: prioriza o período do rodapé; senão o mês mais frequente das emissões
  let anoMesSugerido: string | null = periodoInicioStr
    ? periodoInicioStr.slice(0, 7)
    : null;
  if (!anoMesSugerido && linhas.length > 0) {
    const contagem = new Map<string, number>();
    for (const l of linhas) {
      const ym = l.dataEmissaoYmd.slice(0, 7);
      contagem.set(ym, (contagem.get(ym) || 0) + 1);
    }
    anoMesSugerido =
      Array.from(contagem.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }

  const confereQtd = qtdDeclarada === null ? true : linhas.length === qtdDeclarada;
  const confereTotal =
    totalDeclarado === null
      ? true
      : new Decimal(totalExtraido).minus(totalDeclarado).abs().lte(0.01);

  return {
    formato: "PDF_VALUPI_ATAK",
    frigorificoNomeArquivo,
    frigorificoCnpjArquivo,
    representanteArquivo,
    periodoInicioStr,
    periodoFimStr,
    anoMesSugerido,
    linhas,
    conferencia: {
      qtdExtraida: linhas.length,
      qtdDeclarada,
      totalExtraido,
      totalDeclarado,
      confereQtd,
      confereTotal,
      confereTudo: confereQtd && confereTotal,
    },
    paginasLidas: pages.length,
  };
}
