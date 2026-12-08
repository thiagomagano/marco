import { formatCurrency, formatQuantity } from "./money.ts";
import { formatDateSaoPauloBr, formatYmdBr } from "./date-utils.ts";
import {
  type ComissaoVendedorRelatorio,
  formatPercentualComissao,
  gerarNomeArquivoComissaoPdf,
} from "./comissoes.ts";
import type { ComissaoRealizadaVendedor } from "./conciliacao-faturamento.ts";
import {
  wrapTextLines,
  loadBrandLogoImage,
  drawCanvasLetterhead,
  getPrintableLetterheadHtml,
  imprimirHtmlEmPapel,
  escapeHtml,
  gerarPdfDeCanvases,
} from "./pedido-share.ts";

export interface ComissaoDocumentoData {
  anoMes: string;
  labelMesAno: string;
  labelCurto: string;
  inicioStr: string;
  fimStr: string;
  dataGeracao: string;
  frigorificoNome?: string | null;
  vendedor: ComissaoVendedorRelatorio;
}

export { gerarNomeArquivoComissaoPdf };

/**
 * Gera o HTML formatado em A4 timbrado para impressão direta em papel ou "Salvar como PDF".
 */
export function gerarHtmlImpressaoA4Comissao(
  doc: ComissaoDocumentoData
): string {
  const { vendedor } = doc;
  const taxaLabel = formatPercentualComissao(vendedor.percentualComissao);
  const periodoBr = `${formatYmdBr(doc.inicioStr)} a ${formatYmdBr(doc.fimStr)}`;
  const dataGeracaoStr = new Date(doc.dataGeracao).toLocaleString("pt-BR");
  const frigorificoLabel = doc.frigorificoNome?.trim() || null;

  const linhasHtml =
    vendedor.pedidos.length === 0
      ? `<tr><td colspan="6" class="empty-cell">Nenhum pedido confirmado neste período.</td></tr>`
      : vendedor.pedidos
          .map((p, idx) => {
            const bg = idx % 2 === 1 ? ' class="zebra"' : "";
            return `<tr${bg}>
              <td class="col-center">${escapeHtml(formatDateSaoPauloBr(p.dataConfirmacao))}</td>
              <td class="col-mono">${escapeHtml(p.numero)}</td>
              <td class="col-bold">${escapeHtml(p.clienteNome)}</td>
              <td>${escapeHtml(p.frigorificoNome)}</td>
              <td class="col-right">${escapeHtml(formatCurrency(p.totalEstimado))}</td>
              <td class="col-right col-bold">${escapeHtml(formatCurrency(p.valorComissao))}</td>
            </tr>`;
          })
          .join("");

  const notaArredondamentoHtml =
    vendedor.diferencaArredondamento !== 0
      ? `<p class="rounding-note">* O total da comissão a receber (${escapeHtml(
          formatCurrency(vendedor.valorComissao)
        )}) é calculado aplicando ${escapeHtml(
          taxaLabel
        )} diretamente sobre o total mensal de vendas confirmadas (${escapeHtml(
          formatCurrency(vendedor.totalVendas)
        )}).</p>`
      : "";

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>Relatório de Comissões — ${escapeHtml(vendedor.vendedorNome)}${frigorificoLabel ? ` (${escapeHtml(frigorificoLabel)})` : ""} (${escapeHtml(doc.labelCurto)})</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 12mm;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #0f172a;
      font-size: 11px;
      line-height: 1.35;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .letterhead {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #f8fafc;
      border: 1.5px solid #0f172a;
      border-bottom: 3.5px solid #0f172a;
      padding: 10px 14px;
      margin-bottom: 12px;
    }
    .letterhead-brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .letterhead-logo {
      max-height: 48px;
      max-width: 120px;
      object-fit: contain;
      border-radius: 6px;
    }
    .letterhead-company {
      font-size: 14px;
      font-weight: 800;
      color: #0f172a;
      letter-spacing: 0.02em;
    }
    .letterhead-subtitle {
      font-size: 10px;
      font-weight: 600;
      color: #475569;
    }
    .letterhead-doc {
      text-align: right;
    }
    .letterhead-doc-type {
      font-size: 9px;
      font-weight: 800;
      text-transform: uppercase;
      color: #334155;
      letter-spacing: 0.05em;
    }
    .letterhead-doc-ref {
      font-size: 13px;
      font-weight: 800;
      color: #000000;
      margin-top: 2px;
    }
    .letterhead-doc-date {
      font-size: 9px;
      color: #475569;
      margin-top: 2px;
    }
    .info-box {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 10px 14px;
      margin-bottom: 12px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      background: #ffffff;
    }
    .vendor-name {
      font-size: 15px;
      font-weight: 800;
      color: #0f172a;
    }
    .vendor-meta {
      font-size: 10px;
      color: #475569;
      margin-top: 2px;
    }
    .period-meta {
      text-align: right;
      font-size: 10px;
      color: #334155;
    }
    .period-meta strong {
      color: #0f172a;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin-bottom: 14px;
    }
    .kpi-card {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 8px 10px;
      background: #f8fafc;
    }
    .kpi-card.highlight {
      border: 1.5px solid #0f172a;
      background: #eff6ff;
    }
    .kpi-label {
      font-size: 8.5px;
      font-weight: 700;
      text-transform: uppercase;
      color: #475569;
      letter-spacing: 0.04em;
    }
    .kpi-card.highlight .kpi-label {
      color: #1e3a8a;
    }
    .kpi-value {
      font-size: 14px;
      font-weight: 800;
      color: #0f172a;
      margin-top: 3px;
    }
    .kpi-card.highlight .kpi-value {
      color: #1d4ed8;
    }
    .kpi-sub {
      font-size: 9px;
      color: #64748b;
      margin-top: 1px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      border: 1.5px solid #0f172a;
    }
    thead {
      display: table-header-group;
    }
    tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    th {
      background: #e2e8f0;
      color: #0f172a;
      font-size: 8.5px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      padding: 7px 6px;
      border-bottom: 1.5px solid #0f172a;
      text-align: left;
    }
    td {
      padding: 6px;
      border-bottom: 1px solid #e2e8f0;
      font-size: 10px;
      vertical-align: middle;
    }
    tr.zebra td {
      background: #f8fafc;
    }
    .col-center { text-align: center; }
    .col-right { text-align: right; white-space: nowrap; }
    .col-mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 700; white-space: nowrap; }
    .col-bold { font-weight: 700; }
    .empty-cell {
      text-align: center;
      padding: 20px;
      color: #64748b;
    }
    tfoot td {
      background: #f1f5f9;
      border-top: 1.5px solid #0f172a;
      font-weight: 800;
      font-size: 10.5px;
      padding: 8px 6px;
    }
    .rounding-note {
      font-size: 9px;
      color: #475569;
      margin: 8px 0 0;
    }
    .doc-footer {
      margin-top: 14px;
      padding-top: 8px;
      border-top: 1px solid #cbd5e1;
      display: flex;
      justify-content: space-between;
      font-size: 9px;
      color: #64748b;
    }
  </style>
</head>
<body>
  ${getPrintableLetterheadHtml(
    "Relatório de Comissões",
    doc.labelMesAno.toUpperCase(),
    `Emissão: ${dataGeracaoStr}`
  )}

  <div class="info-box">
    <div>
      <div class="vendor-name">${escapeHtml(vendedor.vendedorNome)}</div>
      <div class="vendor-meta">
        ${vendedor.vendedorTelefone ? `Telefone: ${escapeHtml(vendedor.vendedorTelefone)} &bull; ` : ""}${frigorificoLabel ? `<strong>Frigorífico: ${escapeHtml(frigorificoLabel)}</strong> &bull; ` : ""}Critério: Pedidos confirmados no período
      </div>
    </div>
    <div class="period-meta">
      <div>Período: <strong>${escapeHtml(periodoBr)}</strong></div>
      <div>Taxa aplicada: <strong>${escapeHtml(taxaLabel)}</strong></div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="kpi-label">Total de Vendas</div>
      <div class="kpi-value">${escapeHtml(formatCurrency(vendedor.totalVendas))}</div>
      <div class="kpi-sub">Pedidos confirmados</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Qtd. de Pedidos</div>
      <div class="kpi-value">${vendedor.qtdPedidos}</div>
      <div class="kpi-sub">${vendedor.totalPesoKg > 0 ? escapeHtml(formatQuantity(vendedor.totalPesoKg, "kg")) : "No período"}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Taxa de Comissão</div>
      <div class="kpi-value">${escapeHtml(taxaLabel)}</div>
      <div class="kpi-sub">Sobre vendas confirmadas</div>
    </div>
    <div class="kpi-card highlight">
      <div class="kpi-label">Comissão a Receber</div>
      <div class="kpi-value">${escapeHtml(formatCurrency(vendedor.valorComissao))}</div>
      <div class="kpi-sub">Competência ${escapeHtml(doc.labelCurto)}</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th class="col-center" style="width: 11%;">Data Conf.</th>
        <th style="width: 12%;">Pedido</th>
        <th style="width: 31%;">Cliente</th>
        <th style="width: 19%;">Frigorífico</th>
        <th class="col-right" style="width: 14%;">Valor Pedido</th>
        <th class="col-right" style="width: 13%;">Comissão</th>
      </tr>
    </thead>
    <tbody>
      ${linhasHtml}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="4">TOTAL DO PERÍODO (${vendedor.qtdPedidos} ${vendedor.qtdPedidos === 1 ? "pedido" : "pedidos"})</td>
        <td class="col-right">${escapeHtml(formatCurrency(vendedor.totalVendas))}</td>
        <td class="col-right">${escapeHtml(formatCurrency(vendedor.valorComissao))}</td>
      </tr>
    </tfoot>
  </table>

  ${notaArredondamentoHtml}

  <div class="doc-footer">
    <span>Relatório de Comissões &bull; Sistema Marco Comercial</span>
    <span>Emitido em ${escapeHtml(dataGeracaoStr)}</span>
  </div>
</body>
</html>`;
}

export function imprimirComissaoEmPapel(doc: ComissaoDocumentoData): void {
  const html = gerarHtmlImpressaoA4Comissao(doc);
  imprimirHtmlEmPapel(html);
}

/**
 * Renderiza páginas A4 individuais (794x1123px em 2x DPI) com paginação limpa por linha,
 * evitando que qualquer linha de pedido seja cortada entre páginas.
 */
export async function renderizarPaginasA4ComissaoCanvas(
  doc: ComissaoDocumentoData
): Promise<HTMLCanvasElement[]> {
  const FONT_SANS =
    "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  const FONT_MONO =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  const PAGE_W = 794;
  const PAGE_H = 1123;
  const MARGIN = 40;
  const CONTENT_W = PAGE_W - MARGIN * 2; // 714
  const SCALE = 2;
  const FOOTER_H = 28;
  const BOTTOM_LIMIT = PAGE_H - MARGIN - FOOTER_H;

  const { vendedor } = doc;
  const taxaLabel = formatPercentualComissao(vendedor.percentualComissao);
  const periodoBr = `${formatYmdBr(doc.inicioStr)} a ${formatYmdBr(doc.fimStr)}`;
  const dataGeracaoStr = new Date(doc.dataGeracao).toLocaleString("pt-BR");
  const frigorificoLabel = doc.frigorificoNome?.trim() || null;

  const measureCanvas = document.createElement("canvas");
  const mCtx = measureCanvas.getContext("2d");
  if (!mCtx) {
    throw new Error("Contexto Canvas 2D indisponível neste navegador.");
  }

  const brandLogo = await loadBrandLogoImage();

  // Colunas: Data (76) | Pedido (82) | Cliente (220) | Frigorífico (134) | Valor (104) | Comissão (98) = 714
  const colWidths = [76, 82, 220, 134, 104, 98];
  const colStarts: number[] = [];
  let accX = MARGIN;
  for (const w of colWidths) {
    colStarts.push(accX);
    accX += w;
  }

  // Mede cada linha de pedido antes de paginar
  const measuredRows = vendedor.pedidos.map((p) => {
    mCtx.font = `700 10px ${FONT_SANS}`;
    const clienteLines = wrapTextLines(mCtx, p.clienteNome || "-", colWidths[2] - 12);
    mCtx.font = `400 9.5px ${FONT_SANS}`;
    const frigLines = wrapTextLines(mCtx, p.frigorificoNome || "-", colWidths[3] - 12);
    const maxLines = Math.max(clienteLines.length, frigLines.length, 1);
    const h = Math.max(25, maxLines * 13 + 11);
    return { pedido: p, clienteLines, frigLines, h };
  });

  const letterheadH = 70;
  const vendorBoxH = frigorificoLabel ? 64 : 54;
  const kpiH = 62;
  const tableHeaderH = 24;
  const totalRowH = 28;
  const roundingNoteText =
    vendedor.diferencaArredondamento !== 0
      ? `* Total da comissão (${formatCurrency(vendedor.valorComissao)}) calculado aplicando ${taxaLabel} sobre o total mensal de vendas confirmadas (${formatCurrency(vendedor.totalVendas)}).`
      : "";
  mCtx.font = `400 8.5px ${FONT_SANS}`;
  const roundingNoteLines = roundingNoteText
    ? wrapTextLines(mCtx, roundingNoteText, CONTENT_W)
    : [];
  const roundingNoteH =
    roundingNoteLines.length > 0 ? roundingNoteLines.length * 12 + 10 : 0;

  const contHeaderH = 34;

  // Pagina as linhas antes de desenhar para saber o total exato de páginas ("Página X de Y")
  type PagePlan = {
    isFirst: boolean;
    rows: typeof measuredRows;
    includeTotals: boolean;
    includeRoundingNote: boolean;
  };

  const pagesPlan: PagePlan[] = [];
  let rowIndex = 0;

  while (true) {
    const isFirst = pagesPlan.length === 0;
    let cursorY = MARGIN;
    if (isFirst) {
      cursorY += letterheadH + 10 + vendorBoxH + 10 + kpiH + 12 + tableHeaderH;
    } else {
      cursorY += contHeaderH + 10 + tableHeaderH;
    }

    const pageRows: typeof measuredRows = [];

    if (measuredRows.length === 0) {
      // Sem pedidos: apenas 1 página com linha vazia + totais
      pagesPlan.push({
        isFirst: true,
        rows: [],
        includeTotals: true,
        includeRoundingNote: false,
      });
      break;
    }

    while (rowIndex < measuredRows.length) {
      const candidate = measuredRows[rowIndex];
      const isLastRow = rowIndex === measuredRows.length - 1;
      const neededAfter = isLastRow ? totalRowH + roundingNoteH : 0;

      if (cursorY + candidate.h + neededAfter <= BOTTOM_LIMIT) {
        pageRows.push(candidate);
        cursorY += candidate.h;
        rowIndex += 1;
      } else if (pageRows.length === 0) {
        // Garante avanço mesmo se a primeira linha + totais estourarem
        pageRows.push(candidate);
        cursorY += candidate.h;
        rowIndex += 1;
        break;
      } else {
        break;
      }
    }

    const finishedAllRows = rowIndex >= measuredRows.length;
    if (finishedAllRows) {
      const fitsTotals = cursorY + totalRowH + roundingNoteH <= BOTTOM_LIMIT;
      if (fitsTotals) {
        pagesPlan.push({
          isFirst,
          rows: pageRows,
          includeTotals: true,
          includeRoundingNote: roundingNoteLines.length > 0,
        });
        break;
      } else {
        pagesPlan.push({
          isFirst,
          rows: pageRows,
          includeTotals: false,
          includeRoundingNote: false,
        });
        pagesPlan.push({
          isFirst: false,
          rows: [],
          includeTotals: true,
          includeRoundingNote: roundingNoteLines.length > 0,
        });
        break;
      }
    } else {
      pagesPlan.push({
        isFirst,
        rows: pageRows,
        includeTotals: false,
        includeRoundingNote: false,
      });
    }
  }

  const totalPages = pagesPlan.length;
  const pageCanvases: HTMLCanvasElement[] = [];

  const drawTableHeader = (ctx: CanvasRenderingContext2D, y: number) => {
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(MARGIN, y, CONTENT_W, tableHeaderH);
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(MARGIN, y + tableHeaderH);
    ctx.lineTo(MARGIN + CONTENT_W, y + tableHeaderH);
    ctx.stroke();

    const headers = [
      { text: "DATA CONF.", align: "center" as const },
      { text: "PEDIDO", align: "left" as const },
      { text: "CLIENTE", align: "left" as const },
      { text: "FRIGORÍFICO", align: "left" as const },
      { text: "VALOR PEDIDO", align: "right" as const },
      { text: "COMISSÃO", align: "right" as const },
    ];

    ctx.fillStyle = "#0f172a";
    ctx.font = `800 8.5px ${FONT_SANS}`;
    headers.forEach((h, i) => {
      ctx.textAlign = h.align;
      const xPos =
        h.align === "center"
          ? colStarts[i] + colWidths[i] / 2
          : h.align === "right"
          ? colStarts[i] + colWidths[i] - 7
          : colStarts[i] + 6;
      ctx.fillText(h.text, xPos, y + 15);
    });
  };

  for (let pIdx = 0; pIdx < totalPages; pIdx++) {
    const plan = pagesPlan[pIdx];
    const canvas = document.createElement("canvas");
    canvas.width = PAGE_W * SCALE;
    canvas.height = PAGE_H * SCALE;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Erro ao inicializar página A4 do relatório de comissões.");
    }

    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);

    let y = MARGIN;
    const x0 = MARGIN;
    const xRight = MARGIN + CONTENT_W;

    if (plan.isFirst) {
      // 1. Cabeçalho Timbrado
      drawCanvasLetterhead(ctx, brandLogo, {
        x: x0,
        y,
        width: CONTENT_W,
        height: letterheadH,
        padX: 14,
        fontFamily: FONT_SANS,
        docTitle: "Relatório de Comissões",
        docRef: doc.labelMesAno.toUpperCase(),
        docDate: `Emissão: ${dataGeracaoStr}`,
        borderColor: "#0f172a",
        outerBorder: true,
      });
      y += letterheadH + 10;

      // 2. Identificação do Vendedor, Frigorífico (se filtrado) e Período
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(x0, y, CONTENT_W, vendorBoxH);
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.strokeRect(x0, y, CONTENT_W, vendorBoxH);

      ctx.textAlign = "left";
      ctx.fillStyle = "#0f172a";
      ctx.font = `800 15px ${FONT_SANS}`;
      ctx.fillText(vendedor.vendedorNome, x0 + 12, y + 22);

      if (frigorificoLabel) {
        ctx.fillStyle = "#1e3a8a";
        ctx.font = `700 10.5px ${FONT_SANS}`;
        ctx.fillText(`Frigorífico: ${frigorificoLabel}`, x0 + 12, y + 38);

        ctx.fillStyle = "#475569";
        ctx.font = `400 9.5px ${FONT_SANS}`;
        const metaEsquerda = [
          vendedor.vendedorTelefone ? `Tel: ${vendedor.vendedorTelefone}` : null,
          "Critério: Pedidos confirmados no período",
        ]
          .filter(Boolean)
          .join("  •  ");
        ctx.fillText(metaEsquerda, x0 + 12, y + 53);
      } else {
        ctx.fillStyle = "#475569";
        ctx.font = `400 10px ${FONT_SANS}`;
        const metaEsquerda = [
          vendedor.vendedorTelefone ? `Tel: ${vendedor.vendedorTelefone}` : null,
          "Critério: Pedidos confirmados no período",
        ]
          .filter(Boolean)
          .join("  •  ");
        ctx.fillText(metaEsquerda, x0 + 12, y + 41);
      }

      ctx.textAlign = "right";
      ctx.fillStyle = "#334155";
      ctx.font = `600 10px ${FONT_SANS}`;
      ctx.fillText(`Período: ${periodoBr}`, xRight - 12, y + 22);
      ctx.fillStyle = "#0f172a";
      ctx.font = `700 10px ${FONT_SANS}`;
      ctx.fillText(`Taxa aplicada: ${taxaLabel}`, xRight - 12, y + 40);

      y += vendorBoxH + 10;

      // 3. Faixa de 4 KPIs
      const kpiGap = 8;
      const kpiW = (CONTENT_W - kpiGap * 3) / 4;
      const kpis = [
        {
          label: "TOTAL DE VENDAS",
          value: formatCurrency(vendedor.totalVendas),
          sub: "Pedidos confirmados",
          highlight: false,
        },
        {
          label: "QTD. DE PEDIDOS",
          value: String(vendedor.qtdPedidos),
          sub:
            vendedor.totalPesoKg > 0
              ? formatQuantity(vendedor.totalPesoKg, "kg")
              : "No período",
          highlight: false,
        },
        {
          label: "TAXA DE COMISSÃO",
          value: taxaLabel,
          sub: "Sobre vendas confirmadas",
          highlight: false,
        },
        {
          label: "COMISSÃO A RECEBER",
          value: formatCurrency(vendedor.valorComissao),
          sub: `Competência ${doc.labelCurto}`,
          highlight: true,
        },
      ];

      kpis.forEach((kpi, idx) => {
        const kx = x0 + idx * (kpiW + kpiGap);
        ctx.fillStyle = kpi.highlight ? "#eff6ff" : "#f8fafc";
        ctx.fillRect(kx, y, kpiW, kpiH);
        ctx.strokeStyle = kpi.highlight ? "#0f172a" : "#cbd5e1";
        ctx.lineWidth = kpi.highlight ? 1.5 : 1;
        ctx.strokeRect(kx, y, kpiW, kpiH);

        ctx.textAlign = "left";
        ctx.fillStyle = kpi.highlight ? "#1e3a8a" : "#475569";
        ctx.font = `800 8px ${FONT_SANS}`;
        ctx.fillText(kpi.label, kx + 10, y + 16);

        ctx.fillStyle = kpi.highlight ? "#1d4ed8" : "#0f172a";
        ctx.font = `800 14px ${FONT_SANS}`;
        ctx.fillText(kpi.value, kx + 10, y + 38);

        ctx.fillStyle = "#64748b";
        ctx.font = `400 8.5px ${FONT_SANS}`;
        ctx.fillText(kpi.sub, kx + 10, y + 53);
      });

      y += kpiH + 12;
    } else {
      // Cabeçalho compacto de continuação nas páginas seguintes
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(x0, y, CONTENT_W, contHeaderH);
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1;
      ctx.strokeRect(x0, y, CONTENT_W, contHeaderH);

      ctx.textAlign = "left";
      ctx.fillStyle = "#0f172a";
      ctx.font = `800 11px ${FONT_SANS}`;
      ctx.fillText(
        `RELATÓRIO DE COMISSÕES — ${vendedor.vendedorNome.toUpperCase()}`,
        x0 + 10,
        y + 21
      );

      ctx.textAlign = "right";
      ctx.fillStyle = "#475569";
      ctx.font = `600 9.5px ${FONT_SANS}`;
      ctx.fillText(
        frigorificoLabel
          ? `${doc.labelMesAno} • ${frigorificoLabel} (Continuação)`
          : `${doc.labelMesAno} (Continuação)`,
        xRight - 10,
        y + 21
      );

      y += contHeaderH + 10;
    }

    // 4. Tabela de Pedidos
    const tableStartY = y;
    drawTableHeader(ctx, y);
    y += tableHeaderH;

    if (plan.rows.length === 0 && !plan.includeTotals) {
      // Não ocorre normalmente
    } else if (vendedor.pedidos.length === 0 && plan.isFirst) {
      const emptyH = 44;
      ctx.fillStyle = "#64748b";
      ctx.font = `400 10.5px ${FONT_SANS}`;
      ctx.textAlign = "center";
      ctx.fillText(
        "Nenhum pedido confirmado neste período.",
        x0 + CONTENT_W / 2,
        y + 26
      );
      y += emptyH;
    } else {
      plan.rows.forEach((row, idx) => {
        const { pedido: p, clienteLines, frigLines, h } = row;
        if (idx % 2 === 1) {
          ctx.fillStyle = "#f8fafc";
          ctx.fillRect(x0, y, CONTENT_W, h);
        }

        ctx.strokeStyle = "#e2e8f0";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x0, y + h);
        ctx.lineTo(xRight, y + h);
        ctx.stroke();

        const baseTextY = y + 16;

        // Data confirmação
        ctx.fillStyle = "#334155";
        ctx.font = `400 9.5px ${FONT_SANS}`;
        ctx.textAlign = "center";
        ctx.fillText(
          formatDateSaoPauloBr(p.dataConfirmacao),
          colStarts[0] + colWidths[0] / 2,
          baseTextY
        );

        // Pedido
        ctx.fillStyle = "#0f172a";
        ctx.font = `700 9.5px ${FONT_MONO}`;
        ctx.textAlign = "left";
        ctx.fillText(p.numero, colStarts[1] + 6, baseTextY);

        // Cliente
        ctx.fillStyle = "#0f172a";
        ctx.font = `700 10px ${FONT_SANS}`;
        let cY = baseTextY;
        for (const line of clienteLines) {
          ctx.fillText(line, colStarts[2] + 6, cY);
          cY += 13;
        }

        // Frigorífico
        ctx.fillStyle = "#334155";
        ctx.font = `400 9.5px ${FONT_SANS}`;
        let fY = baseTextY;
        for (const line of frigLines) {
          ctx.fillText(line, colStarts[3] + 6, fY);
          fY += 13;
        }

        // Valor do pedido
        ctx.fillStyle = "#0f172a";
        ctx.font = `500 10px ${FONT_SANS}`;
        ctx.textAlign = "right";
        ctx.fillText(
          formatCurrency(p.totalEstimado),
          colStarts[4] + colWidths[4] - 7,
          baseTextY
        );

        // Comissão
        ctx.fillStyle = "#0f172a";
        ctx.font = `700 10px ${FONT_SANS}`;
        ctx.fillText(
          formatCurrency(p.valorComissao),
          colStarts[5] + colWidths[5] - 7,
          baseTextY
        );

        y += h;
      });
    }

    // Linha de totais no final da última página
    if (plan.includeTotals) {
      ctx.fillStyle = "#f1f5f9";
      ctx.fillRect(x0, y, CONTENT_W, totalRowH);
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(xRight, y);
      ctx.stroke();

      ctx.fillStyle = "#0f172a";
      ctx.font = `800 10px ${FONT_SANS}`;
      ctx.textAlign = "left";
      ctx.fillText(
        `TOTAL DO PERÍODO (${vendedor.qtdPedidos} ${
          vendedor.qtdPedidos === 1 ? "pedido" : "pedidos"
        })`,
        x0 + 8,
        y + 18
      );

      ctx.textAlign = "right";
      ctx.fillText(
        formatCurrency(vendedor.totalVendas),
        colStarts[4] + colWidths[4] - 7,
        y + 18
      );
      ctx.fillStyle = "#1d4ed8";
      ctx.fillText(
        formatCurrency(vendedor.valorComissao),
        colStarts[5] + colWidths[5] - 7,
        y + 18
      );

      y += totalRowH;
    }

    // Borda externa da tabela nesta página
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x0, tableStartY, CONTENT_W, y - tableStartY);

    // Nota discreta de arredondamento (se aplicável)
    if (plan.includeRoundingNote && roundingNoteLines.length > 0) {
      y += 14;
      ctx.fillStyle = "#475569";
      ctx.font = `400 8.5px ${FONT_SANS}`;
      ctx.textAlign = "left";
      for (const line of roundingNoteLines) {
        ctx.fillText(line, x0, y);
        y += 12;
      }
    }

    // Rodapé fixo no pé da folha A4
    const footerY = PAGE_H - MARGIN - 8;
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, footerY - 12);
    ctx.lineTo(xRight, footerY - 12);
    ctx.stroke();

    ctx.fillStyle = "#64748b";
    ctx.font = `400 8.5px ${FONT_SANS}`;
    ctx.textAlign = "left";
    ctx.fillText(
      `Relatório de Comissões • Sistema Marco Comercial • Emitido em ${dataGeracaoStr}`,
      x0,
      footerY
    );

    ctx.textAlign = "right";
    ctx.font = `600 8.5px ${FONT_SANS}`;
    ctx.fillText(`Página ${pIdx + 1} de ${totalPages}`, xRight, footerY);

    pageCanvases.push(canvas);
  }

  return pageCanvases;
}

/**
 * Gera o Blob PDF (application/pdf) pronto para download e envio ao vendedor.
 */
export async function gerarArquivoPdfComissao(
  doc: ComissaoDocumentoData
): Promise<Blob> {
  const pageCanvases = await renderizarPaginasA4ComissaoCanvas(doc);
  return gerarPdfDeCanvases(pageCanvases);
}

// ============================================================================
// PDF A4 TIMBRADO — COMISSÃO REALIZADA (BASEADA EM NOTAS / TÍTULOS FATURADOS)
// ============================================================================

export interface ComissaoRealizadaDocumentoData {
  anoMes: string;
  labelMesAno: string;
  labelCurto: string;
  inicioStr: string;
  fimStr: string;
  dataGeracao: string;
  frigorificoNome?: string | null;
  vendedor: ComissaoRealizadaVendedor;
}

export function gerarNomeArquivoComissaoRealizadaPdf(
  nomeVendedor: string,
  anoMes: string,
  nomeFrigorifico?: string | null
): string {
  const base = gerarNomeArquivoComissaoPdf(nomeVendedor, anoMes, nomeFrigorifico);
  return base.replace(/^comissao-/, "comissao-faturada-");
}

function formatTituloExibicaoPdf(titulo: string, numeroNota: string, parcela: string | null): string {
  if (titulo && titulo.length <= 20) return titulo;
  return parcela ? `NF ${numeroNota}-${parcela}` : `NF ${numeroNota}`;
}

export function gerarHtmlImpressaoA4ComissaoRealizada(
  doc: ComissaoRealizadaDocumentoData
): string {
  const { vendedor } = doc;
  const taxaLabel = formatPercentualComissao(vendedor.percentualComissao);
  const periodoBr = `${formatYmdBr(doc.inicioStr)} a ${formatYmdBr(doc.fimStr)}`;
  const dataGeracaoStr = new Date(doc.dataGeracao).toLocaleString("pt-BR");
  const frigorificoLabel = doc.frigorificoNome?.trim() || null;

  const linhasHtml =
    vendedor.notas.length === 0
      ? `<tr><td colspan="6" class="empty-cell">Nenhum título faturado conciliado neste período.</td></tr>`
      : vendedor.notas
          .map((n, idx) => {
            const isDev = n.tipo === "DEVOLUCAO";
            const rowClass = isDev ? ' class="devolucao"' : idx % 2 === 1 ? ' class="zebra"' : "";
            const tituloLabel = formatTituloExibicaoPdf(n.titulo, n.numeroNota, n.parcela);
            const clienteLabel = isDev ? `${n.clienteNome} (Devolução)` : n.clienteNome;
            return `<tr${rowClass}>
              <td class="col-center">${escapeHtml(formatDateSaoPauloBr(n.dataEmissao))}</td>
              <td class="col-mono">${escapeHtml(tituloLabel)}</td>
              <td class="col-bold">${escapeHtml(clienteLabel)}</td>
              <td>${escapeHtml(n.frigorificoNome)}</td>
              <td class="col-right">${escapeHtml(formatCurrency(n.valorFaturado))}</td>
              <td class="col-right col-bold">${escapeHtml(formatCurrency(n.valorComissao))}</td>
            </tr>`;
          })
          .join("");

  const notaArredondamentoHtml =
    vendedor.diferencaArredondamento !== 0
      ? `<p class="rounding-note">* O total da comissão a receber (${escapeHtml(
          formatCurrency(vendedor.valorComissao)
        )}) é calculado aplicando ${escapeHtml(
          taxaLabel
        )} diretamente sobre o total mensal faturado líquido (${escapeHtml(
          formatCurrency(vendedor.totalFaturadoLiquido)
        )}).</p>`
      : "";

  const subTitulos =
    vendedor.qtdDevolucoes > 0
      ? `Inclui ${vendedor.qtdDevolucoes} devolução(ões) (${formatCurrency(vendedor.totalDevolucoes)})`
      : "Notas faturadas no período";

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>Relatório de Comissões Faturadas — ${escapeHtml(vendedor.vendedorNome)}${frigorificoLabel ? ` (${escapeHtml(frigorificoLabel)})` : ""} (${escapeHtml(doc.labelCurto)})</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #0f172a;
      font-size: 11px;
      line-height: 1.35;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .letterhead {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #f8fafc;
      border: 1.5px solid #0f172a;
      border-bottom: 3.5px solid #0f172a;
      padding: 10px 14px;
      margin-bottom: 12px;
    }
    .letterhead-brand { display: flex; align-items: center; gap: 12px; }
    .letterhead-logo { max-height: 48px; max-width: 120px; object-fit: contain; border-radius: 6px; }
    .letterhead-company { font-size: 14px; font-weight: 800; color: #0f172a; letter-spacing: 0.02em; }
    .letterhead-subtitle { font-size: 10px; font-weight: 600; color: #475569; }
    .letterhead-doc { text-align: right; }
    .letterhead-doc-type { font-size: 9px; font-weight: 800; text-transform: uppercase; color: #334155; letter-spacing: 0.05em; }
    .letterhead-doc-ref { font-size: 13px; font-weight: 800; color: #000000; margin-top: 2px; }
    .letterhead-doc-date { font-size: 9px; color: #475569; margin-top: 2px; }
    .info-box {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 10px 14px;
      margin-bottom: 12px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      background: #ffffff;
    }
    .vendor-name { font-size: 15px; font-weight: 800; color: #0f172a; }
    .vendor-meta { font-size: 10px; color: #475569; margin-top: 2px; }
    .period-meta { text-align: right; font-size: 10px; color: #334155; }
    .period-meta strong { color: #0f172a; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
    .kpi-card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
    .kpi-card.highlight { border: 1.5px solid #0f172a; background: #eff6ff; }
    .kpi-label { font-size: 8.5px; font-weight: 700; text-transform: uppercase; color: #475569; letter-spacing: 0.04em; }
    .kpi-card.highlight .kpi-label { color: #1e3a8a; }
    .kpi-value { font-size: 14px; font-weight: 800; color: #0f172a; margin-top: 3px; }
    .kpi-card.highlight .kpi-value { color: #1d4ed8; }
    .kpi-sub { font-size: 9px; color: #64748b; margin-top: 1px; }
    table { width: 100%; border-collapse: collapse; border: 1.5px solid #0f172a; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    th {
      background: #e2e8f0;
      color: #0f172a;
      font-size: 8.5px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      padding: 7px 6px;
      border-bottom: 1.5px solid #0f172a;
      text-align: left;
    }
    td { padding: 6px; border-bottom: 1px solid #e2e8f0; font-size: 9.5px; vertical-align: middle; }
    tr.zebra td { background: #f8fafc; }
    tr.devolucao td { background: #fef2f2; color: #b91c1c; }
    .col-center { text-align: center; }
    .col-right { text-align: right; white-space: nowrap; }
    .col-mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 700; white-space: nowrap; font-size: 9px; }
    .col-bold { font-weight: 700; }
    .empty-cell { text-align: center; padding: 20px; color: #64748b; }
    tfoot td {
      background: #f1f5f9;
      border-top: 1.5px solid #0f172a;
      font-weight: 800;
      font-size: 10.5px;
      padding: 8px 6px;
    }
    .rounding-note { font-size: 9px; color: #475569; margin: 8px 0 0; }
    .doc-footer {
      margin-top: 14px;
      padding-top: 8px;
      border-top: 1px solid #cbd5e1;
      display: flex;
      justify-content: space-between;
      font-size: 9px;
      color: #64748b;
    }
  </style>
</head>
<body>
  ${getPrintableLetterheadHtml(
    "Relatório de Comissões (Faturado)",
    doc.labelMesAno.toUpperCase(),
    `Emissão: ${dataGeracaoStr}`
  )}

  <div class="info-box">
    <div>
      <div class="vendor-name">${escapeHtml(vendedor.vendedorNome)}</div>
      <div class="vendor-meta">
        ${vendedor.vendedorTelefone ? `Telefone: ${escapeHtml(vendedor.vendedorTelefone)} &bull; ` : ""}${frigorificoLabel ? `<strong>Frigorífico: ${escapeHtml(frigorificoLabel)}</strong> &bull; ` : ""}Base: Valores reais faturados (notas/títulos conciliados)
      </div>
    </div>
    <div class="period-meta">
      <div>Período: <strong>${escapeHtml(periodoBr)}</strong></div>
      <div>Taxa aplicada: <strong>${escapeHtml(taxaLabel)}</strong></div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="kpi-label">Total Faturado Líquido</div>
      <div class="kpi-value">${escapeHtml(formatCurrency(vendedor.totalFaturadoLiquido))}</div>
      <div class="kpi-sub">${vendedor.qtdDevolucoes > 0 ? `Bruto: ${escapeHtml(formatCurrency(vendedor.totalVendasBruto))}` : "Valores reais em NF"}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Títulos Faturados</div>
      <div class="kpi-value">${vendedor.qtdTitulos}</div>
      <div class="kpi-sub">${escapeHtml(subTitulos)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Taxa de Comissão</div>
      <div class="kpi-value">${escapeHtml(taxaLabel)}</div>
      <div class="kpi-sub">Sobre o faturado líquido</div>
    </div>
    <div class="kpi-card highlight">
      <div class="kpi-label">Comissão a Receber</div>
      <div class="kpi-value">${escapeHtml(formatCurrency(vendedor.valorComissao))}</div>
      <div class="kpi-sub">Competência ${escapeHtml(doc.labelCurto)}</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th class="col-center" style="width: 11%;">Emissão</th>
        <th style="width: 17%;">Título / NF</th>
        <th style="width: 28%;">Cliente</th>
        <th style="width: 17%;">Frigorífico</th>
        <th class="col-right" style="width: 14%;">Valor NF</th>
        <th class="col-right" style="width: 13%;">Comissão</th>
      </tr>
    </thead>
    <tbody>
      ${linhasHtml}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="4">TOTAL FATURADO (${vendedor.qtdTitulos} ${vendedor.qtdTitulos === 1 ? "título" : "títulos"})</td>
        <td class="col-right">${escapeHtml(formatCurrency(vendedor.totalFaturadoLiquido))}</td>
        <td class="col-right">${escapeHtml(formatCurrency(vendedor.valorComissao))}</td>
      </tr>
    </tfoot>
  </table>

  ${notaArredondamentoHtml}

  <div class="doc-footer">
    <span>Relatório de Comissões Faturadas &bull; Sistema Marco Comercial</span>
    <span>Emitido em ${escapeHtml(dataGeracaoStr)}</span>
  </div>
</body>
</html>`;
}

export function imprimirComissaoRealizadaEmPapel(
  doc: ComissaoRealizadaDocumentoData
): void {
  const html = gerarHtmlImpressaoA4ComissaoRealizada(doc);
  imprimirHtmlEmPapel(html);
}

/**
 * Renderiza páginas A4 individuais (794x1123px em 2x DPI) para o relatório de comissão faturada (real).
 */
export async function renderizarPaginasA4ComissaoRealizadaCanvas(
  doc: ComissaoRealizadaDocumentoData
): Promise<HTMLCanvasElement[]> {
  const FONT_SANS =
    "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  const FONT_MONO =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  const PAGE_W = 794;
  const PAGE_H = 1123;
  const MARGIN = 40;
  const CONTENT_W = PAGE_W - MARGIN * 2; // 714
  const SCALE = 2;
  const FOOTER_H = 28;
  const BOTTOM_LIMIT = PAGE_H - MARGIN - FOOTER_H;

  const { vendedor } = doc;
  const taxaLabel = formatPercentualComissao(vendedor.percentualComissao);
  const periodoBr = `${formatYmdBr(doc.inicioStr)} a ${formatYmdBr(doc.fimStr)}`;
  const dataGeracaoStr = new Date(doc.dataGeracao).toLocaleString("pt-BR");
  const frigorificoLabel = doc.frigorificoNome?.trim() || null;

  const measureCanvas = document.createElement("canvas");
  const mCtx = measureCanvas.getContext("2d");
  if (!mCtx) {
    throw new Error("Contexto Canvas 2D indisponível neste navegador.");
  }

  const brandLogo = await loadBrandLogoImage();

  // Emissão (72) | Título/NF (124) | Cliente (200) | Frigorífico (118) | Valor NF (102) | Comissão (98) = 714
  const colWidths = [72, 124, 200, 118, 102, 98];
  const colStarts: number[] = [];
  let accX = MARGIN;
  for (const w of colWidths) {
    colStarts.push(accX);
    accX += w;
  }

  const measuredRows = vendedor.notas.map((n) => {
    const isDev = n.tipo === "DEVOLUCAO";
    const clienteDisplay = isDev ? `${n.clienteNome} (Devol.)` : n.clienteNome;
    mCtx.font = `700 9.5px ${FONT_SANS}`;
    const clienteLines = wrapTextLines(mCtx, clienteDisplay || "-", colWidths[2] - 10);
    mCtx.font = `400 9px ${FONT_SANS}`;
    const frigLines = wrapTextLines(mCtx, n.frigorificoNome || "-", colWidths[3] - 10);
    const maxLines = Math.max(clienteLines.length, frigLines.length, 1);
    const h = Math.max(24, maxLines * 12.5 + 10);
    return { nota: n, isDev, clienteLines, frigLines, h };
  });

  const letterheadH = 70;
  const vendorBoxH = frigorificoLabel ? 64 : 54;
  const kpiH = 62;
  const tableHeaderH = 24;
  const totalRowH = 28;
  const roundingNoteText =
    vendedor.diferencaArredondamento !== 0
      ? `* Total da comissão (${formatCurrency(vendedor.valorComissao)}) calculado aplicando ${taxaLabel} sobre o total mensal faturado líquido (${formatCurrency(vendedor.totalFaturadoLiquido)}).`
      : "";
  mCtx.font = `400 8.5px ${FONT_SANS}`;
  const roundingNoteLines = roundingNoteText
    ? wrapTextLines(mCtx, roundingNoteText, CONTENT_W)
    : [];
  const roundingNoteH =
    roundingNoteLines.length > 0 ? roundingNoteLines.length * 12 + 10 : 0;
  const contHeaderH = 34;

  type PagePlan = {
    isFirst: boolean;
    rows: typeof measuredRows;
    includeTotals: boolean;
    includeRoundingNote: boolean;
  };

  const pagesPlan: PagePlan[] = [];
  let rowIndex = 0;

  while (true) {
    const isFirst = pagesPlan.length === 0;
    let cursorY = MARGIN;
    if (isFirst) {
      cursorY += letterheadH + 10 + vendorBoxH + 10 + kpiH + 12 + tableHeaderH;
    } else {
      cursorY += contHeaderH + 10 + tableHeaderH;
    }

    const pageRows: typeof measuredRows = [];

    if (measuredRows.length === 0) {
      pagesPlan.push({
        isFirst: true,
        rows: [],
        includeTotals: true,
        includeRoundingNote: false,
      });
      break;
    }

    while (rowIndex < measuredRows.length) {
      const candidate = measuredRows[rowIndex];
      const isLastRow = rowIndex === measuredRows.length - 1;
      const neededAfter = isLastRow ? totalRowH + roundingNoteH : 0;

      if (cursorY + candidate.h + neededAfter <= BOTTOM_LIMIT) {
        pageRows.push(candidate);
        cursorY += candidate.h;
        rowIndex += 1;
      } else if (pageRows.length === 0) {
        pageRows.push(candidate);
        cursorY += candidate.h;
        rowIndex += 1;
        break;
      } else {
        break;
      }
    }

    const finishedAllRows = rowIndex >= measuredRows.length;
    if (finishedAllRows) {
      const fitsTotals = cursorY + totalRowH + roundingNoteH <= BOTTOM_LIMIT;
      if (fitsTotals) {
        pagesPlan.push({
          isFirst,
          rows: pageRows,
          includeTotals: true,
          includeRoundingNote: roundingNoteLines.length > 0,
        });
        break;
      } else {
        pagesPlan.push({
          isFirst,
          rows: pageRows,
          includeTotals: false,
          includeRoundingNote: false,
        });
        pagesPlan.push({
          isFirst: false,
          rows: [],
          includeTotals: true,
          includeRoundingNote: roundingNoteLines.length > 0,
        });
        break;
      }
    } else {
      pagesPlan.push({
        isFirst,
        rows: pageRows,
        includeTotals: false,
        includeRoundingNote: false,
      });
    }
  }

  const totalPages = pagesPlan.length;
  const pageCanvases: HTMLCanvasElement[] = [];

  const drawTableHeader = (ctx: CanvasRenderingContext2D, y: number) => {
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(MARGIN, y, CONTENT_W, tableHeaderH);
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(MARGIN, y + tableHeaderH);
    ctx.lineTo(MARGIN + CONTENT_W, y + tableHeaderH);
    ctx.stroke();

    const headers = [
      { text: "EMISSÃO", align: "center" as const },
      { text: "TÍTULO / NF", align: "left" as const },
      { text: "CLIENTE", align: "left" as const },
      { text: "FRIGORÍFICO", align: "left" as const },
      { text: "VALOR NF", align: "right" as const },
      { text: "COMISSÃO", align: "right" as const },
    ];

    ctx.fillStyle = "#0f172a";
    ctx.font = `800 8.5px ${FONT_SANS}`;
    headers.forEach((h, i) => {
      ctx.textAlign = h.align;
      const xPos =
        h.align === "center"
          ? colStarts[i] + colWidths[i] / 2
          : h.align === "right"
          ? colStarts[i] + colWidths[i] - 7
          : colStarts[i] + 5;
      ctx.fillText(h.text, xPos, y + 15);
    });
  };

  for (let pIdx = 0; pIdx < totalPages; pIdx++) {
    const plan = pagesPlan[pIdx];
    const canvas = document.createElement("canvas");
    canvas.width = PAGE_W * SCALE;
    canvas.height = PAGE_H * SCALE;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Erro ao inicializar página A4 do relatório de comissões faturadas.");
    }

    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);

    let y = MARGIN;
    const x0 = MARGIN;
    const xRight = MARGIN + CONTENT_W;

    if (plan.isFirst) {
      drawCanvasLetterhead(ctx, brandLogo, {
        x: x0,
        y,
        width: CONTENT_W,
        height: letterheadH,
        padX: 14,
        fontFamily: FONT_SANS,
        docTitle: "Relatório de Comissões (Faturado)",
        docRef: doc.labelMesAno.toUpperCase(),
        docDate: `Emissão: ${dataGeracaoStr}`,
        borderColor: "#0f172a",
        outerBorder: true,
      });
      y += letterheadH + 10;

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(x0, y, CONTENT_W, vendorBoxH);
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.strokeRect(x0, y, CONTENT_W, vendorBoxH);

      ctx.textAlign = "left";
      ctx.fillStyle = "#0f172a";
      ctx.font = `800 15px ${FONT_SANS}`;
      ctx.fillText(vendedor.vendedorNome, x0 + 12, y + 22);

      const metaEsquerda = [
        vendedor.vendedorTelefone ? `Tel: ${vendedor.vendedorTelefone}` : null,
        "Base: Valores reais faturados (notas conciliadas)",
      ]
        .filter(Boolean)
        .join("  •  ");

      if (frigorificoLabel) {
        ctx.fillStyle = "#1e3a8a";
        ctx.font = `700 10.5px ${FONT_SANS}`;
        ctx.fillText(`Frigorífico: ${frigorificoLabel}`, x0 + 12, y + 38);
        ctx.fillStyle = "#475569";
        ctx.font = `400 9.5px ${FONT_SANS}`;
        ctx.fillText(metaEsquerda, x0 + 12, y + 53);
      } else {
        ctx.fillStyle = "#475569";
        ctx.font = `400 10px ${FONT_SANS}`;
        ctx.fillText(metaEsquerda, x0 + 12, y + 41);
      }

      ctx.textAlign = "right";
      ctx.fillStyle = "#334155";
      ctx.font = `600 10px ${FONT_SANS}`;
      ctx.fillText(`Período: ${periodoBr}`, xRight - 12, y + 22);
      ctx.fillStyle = "#0f172a";
      ctx.font = `700 10px ${FONT_SANS}`;
      ctx.fillText(`Taxa aplicada: ${taxaLabel}`, xRight - 12, y + 40);

      y += vendorBoxH + 10;

      const kpiGap = 8;
      const kpiW = (CONTENT_W - kpiGap * 3) / 4;
      const kpis = [
        {
          label: "TOTAL FATURADO",
          value: formatCurrency(vendedor.totalFaturadoLiquido),
          sub:
            vendedor.qtdDevolucoes > 0
              ? `Bruto: ${formatCurrency(vendedor.totalVendasBruto)}`
              : "Valores reais em NF",
          highlight: false,
        },
        {
          label: "TÍTULOS FATURADOS",
          value: String(vendedor.qtdTitulos),
          sub:
            vendedor.qtdDevolucoes > 0
              ? `${vendedor.qtdDevolucoes} devolução(ões)`
              : "No período",
          highlight: false,
        },
        {
          label: "TAXA DE COMISSÃO",
          value: taxaLabel,
          sub: "Sobre faturado líquido",
          highlight: false,
        },
        {
          label: "COMISSÃO A RECEBER",
          value: formatCurrency(vendedor.valorComissao),
          sub: `Competência ${doc.labelCurto}`,
          highlight: true,
        },
      ];

      kpis.forEach((kpi, idx) => {
        const kx = x0 + idx * (kpiW + kpiGap);
        ctx.fillStyle = kpi.highlight ? "#eff6ff" : "#f8fafc";
        ctx.fillRect(kx, y, kpiW, kpiH);
        ctx.strokeStyle = kpi.highlight ? "#0f172a" : "#cbd5e1";
        ctx.lineWidth = kpi.highlight ? 1.5 : 1;
        ctx.strokeRect(kx, y, kpiW, kpiH);

        ctx.textAlign = "left";
        ctx.fillStyle = kpi.highlight ? "#1e3a8a" : "#475569";
        ctx.font = `800 8px ${FONT_SANS}`;
        ctx.fillText(kpi.label, kx + 10, y + 16);

        ctx.fillStyle = kpi.highlight ? "#1d4ed8" : "#0f172a";
        ctx.font = `800 14px ${FONT_SANS}`;
        ctx.fillText(kpi.value, kx + 10, y + 38);

        ctx.fillStyle = "#64748b";
        ctx.font = `400 8.5px ${FONT_SANS}`;
        ctx.fillText(kpi.sub, kx + 10, y + 53);
      });

      y += kpiH + 12;
    } else {
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(x0, y, CONTENT_W, contHeaderH);
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1;
      ctx.strokeRect(x0, y, CONTENT_W, contHeaderH);

      ctx.textAlign = "left";
      ctx.fillStyle = "#0f172a";
      ctx.font = `800 11px ${FONT_SANS}`;
      ctx.fillText(
        `COMISSÕES FATURADAS — ${vendedor.vendedorNome.toUpperCase()}`,
        x0 + 10,
        y + 21
      );

      ctx.textAlign = "right";
      ctx.fillStyle = "#475569";
      ctx.font = `600 9.5px ${FONT_SANS}`;
      ctx.fillText(
        frigorificoLabel
          ? `${doc.labelMesAno} • ${frigorificoLabel} (Continuação)`
          : `${doc.labelMesAno} (Continuação)`,
        xRight - 10,
        y + 21
      );

      y += contHeaderH + 10;
    }

    const tableStartY = y;
    drawTableHeader(ctx, y);
    y += tableHeaderH;

    if (vendedor.notas.length === 0 && plan.isFirst) {
      const emptyH = 44;
      ctx.fillStyle = "#64748b";
      ctx.font = `400 10.5px ${FONT_SANS}`;
      ctx.textAlign = "center";
      ctx.fillText(
        "Nenhum título faturado conciliado neste período.",
        x0 + CONTENT_W / 2,
        y + 26
      );
      y += emptyH;
    } else {
      plan.rows.forEach((row, idx) => {
        const { nota: n, isDev, clienteLines, frigLines, h } = row;
        if (isDev) {
          ctx.fillStyle = "#fef2f2";
          ctx.fillRect(x0, y, CONTENT_W, h);
        } else if (idx % 2 === 1) {
          ctx.fillStyle = "#f8fafc";
          ctx.fillRect(x0, y, CONTENT_W, h);
        }

        ctx.strokeStyle = "#e2e8f0";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x0, y + h);
        ctx.lineTo(xRight, y + h);
        ctx.stroke();

        const baseTextY = y + 15.5;
        const primaryColor = isDev ? "#b91c1c" : "#0f172a";
        const secondaryColor = isDev ? "#b91c1c" : "#334155";

        ctx.fillStyle = secondaryColor;
        ctx.font = `400 9px ${FONT_SANS}`;
        ctx.textAlign = "center";
        ctx.fillText(
          formatDateSaoPauloBr(n.dataEmissao),
          colStarts[0] + colWidths[0] / 2,
          baseTextY
        );

        ctx.fillStyle = primaryColor;
        ctx.font = `700 8.5px ${FONT_MONO}`;
        ctx.textAlign = "left";
        ctx.fillText(
          formatTituloExibicaoPdf(n.titulo, n.numeroNota, n.parcela),
          colStarts[1] + 5,
          baseTextY
        );

        ctx.fillStyle = primaryColor;
        ctx.font = `700 9.5px ${FONT_SANS}`;
        let cY = baseTextY;
        for (const line of clienteLines) {
          ctx.fillText(line, colStarts[2] + 5, cY);
          cY += 12.5;
        }

        ctx.fillStyle = secondaryColor;
        ctx.font = `400 9px ${FONT_SANS}`;
        let fY = baseTextY;
        for (const line of frigLines) {
          ctx.fillText(line, colStarts[3] + 5, fY);
          fY += 12.5;
        }

        ctx.fillStyle = primaryColor;
        ctx.font = `500 9.5px ${FONT_SANS}`;
        ctx.textAlign = "right";
        ctx.fillText(
          formatCurrency(n.valorFaturado),
          colStarts[4] + colWidths[4] - 7,
          baseTextY
        );

        ctx.fillStyle = primaryColor;
        ctx.font = `700 9.5px ${FONT_SANS}`;
        ctx.fillText(
          formatCurrency(n.valorComissao),
          colStarts[5] + colWidths[5] - 7,
          baseTextY
        );

        y += h;
      });
    }

    if (plan.includeTotals) {
      ctx.fillStyle = "#f1f5f9";
      ctx.fillRect(x0, y, CONTENT_W, totalRowH);
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(xRight, y);
      ctx.stroke();

      ctx.fillStyle = "#0f172a";
      ctx.font = `800 10px ${FONT_SANS}`;
      ctx.textAlign = "left";
      ctx.fillText(
        `TOTAL FATURADO (${vendedor.qtdTitulos} ${
          vendedor.qtdTitulos === 1 ? "título" : "títulos"
        })`,
        x0 + 8,
        y + 18
      );

      ctx.textAlign = "right";
      ctx.fillText(
        formatCurrency(vendedor.totalFaturadoLiquido),
        colStarts[4] + colWidths[4] - 7,
        y + 18
      );
      ctx.fillStyle = "#1d4ed8";
      ctx.fillText(
        formatCurrency(vendedor.valorComissao),
        colStarts[5] + colWidths[5] - 7,
        y + 18
      );

      y += totalRowH;
    }

    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x0, tableStartY, CONTENT_W, y - tableStartY);

    if (plan.includeRoundingNote && roundingNoteLines.length > 0) {
      y += 14;
      ctx.fillStyle = "#475569";
      ctx.font = `400 8.5px ${FONT_SANS}`;
      ctx.textAlign = "left";
      for (const line of roundingNoteLines) {
        ctx.fillText(line, x0, y);
        y += 12;
      }
    }

    const footerY = PAGE_H - MARGIN - 8;
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, footerY - 12);
    ctx.lineTo(xRight, footerY - 12);
    ctx.stroke();

    ctx.fillStyle = "#64748b";
    ctx.font = `400 8.5px ${FONT_SANS}`;
    ctx.textAlign = "left";
    ctx.fillText(
      `Relatório de Comissões Faturadas • Sistema Marco Comercial • Emitido em ${dataGeracaoStr}`,
      x0,
      footerY
    );

    ctx.textAlign = "right";
    ctx.font = `600 8.5px ${FONT_SANS}`;
    ctx.fillText(`Página ${pIdx + 1} de ${totalPages}`, xRight, footerY);

    pageCanvases.push(canvas);
  }

  return pageCanvases;
}

export async function gerarArquivoPdfComissaoRealizada(
  doc: ComissaoRealizadaDocumentoData
): Promise<Blob> {
  const pageCanvases = await renderizarPaginasA4ComissaoRealizadaCanvas(doc);
  return gerarPdfDeCanvases(pageCanvases);
}
