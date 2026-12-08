import { NextResponse } from "next/server";
import { prisma } from "@/lib/db.ts";
import { requireAuth } from "@/lib/session.ts";
import {
  getCurrentYearMonthSaoPaulo,
  getMonthRangeSaoPaulo,
  isValidYearMonth,
  parseCalendarDateToSaoPauloNoon,
  shiftDateString,
  parseSaoPauloDateStart,
  parseSaoPauloDateEnd,
} from "@/lib/date-utils.ts";
import {
  parsePdfValupiAtak,
  type LinhaFaturamentoExtraida,
} from "@/lib/pdf-valupi-parser.ts";
import {
  extrairLinhasPlanilhaFaturamento,
  type MapeamentoColunasFaturamento,
} from "@/lib/planilha-faturamento-parser.ts";
import { conciliarLinhasFaturamento } from "@/lib/conciliacao-faturamento.ts";

export async function GET(request: Request) {
  try {
    await requireAuth();

    const { searchParams } = new URL(request.url);
    const mesParam = searchParams.get("mes")?.trim();
    const anoMes = mesParam || getCurrentYearMonthSaoPaulo();
    const frigorificoIdParam = searchParams.get("frigorificoId")?.trim() || "";
    const frigorificoId =
      frigorificoIdParam && frigorificoIdParam.toUpperCase() !== "TODOS"
        ? frigorificoIdParam
        : null;

    if (!isValidYearMonth(anoMes)) {
      return NextResponse.json(
        { error: "Parâmetro 'mes' inválido. Use AAAA-MM." },
        { status: 400 }
      );
    }

    const importacoes = await prisma.importacaoFaturamento.findMany({
      where: {
        anoMes,
        ...(frigorificoId ? { frigorificoId } : {}),
      },
      include: {
        frigorifico: { select: { id: true, nomeFantasia: true } },
        itens: {
          select: {
            tipo: true,
            vendedorId: true,
            valorFaturado: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const resumo = importacoes.map((imp) => {
      let qtdNormais = 0;
      let qtdDevolucoes = 0;
      let qtdIgnoradas = 0;
      let qtdPendentes = 0;
      let totalFaturadoLiquido = 0;

      for (const it of imp.itens) {
        if (it.tipo === "IGNORADA") {
          qtdIgnoradas += 1;
          continue;
        }
        if (it.tipo === "DEVOLUCAO") {
          qtdDevolucoes += 1;
        } else {
          qtdNormais += 1;
        }
        totalFaturadoLiquido += it.valorFaturado;
        if (!it.vendedorId) {
          qtdPendentes += 1;
        }
      }

      return {
        id: imp.id,
        anoMes: imp.anoMes,
        frigorificoId: imp.frigorificoId,
        frigorificoNome: imp.frigorifico.nomeFantasia,
        formatoOrigem: imp.formatoOrigem,
        arquivoNome: imp.arquivoNome,
        status: imp.status,
        periodoInicioStr: imp.periodoInicioStr,
        periodoFimStr: imp.periodoFimStr,
        totalArquivoInformado: imp.totalArquivoInformado,
        qtdTitulosArquivo: imp.qtdTitulosArquivo,
        qtdTitulosTotal: imp.itens.length,
        qtdNormais,
        qtdDevolucoes,
        qtdIgnoradas,
        qtdPendentes,
        totalFaturadoLiquido: Math.round(totalFaturadoLiquido * 100) / 100,
        createdAt: imp.createdAt.toISOString(),
      };
    });

    return NextResponse.json(resumo);
  } catch (error) {
    const message =
      (error as Error).message || "Erro ao listar importações de faturamento.";
    const status = message === "Não autenticado" ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

function isUploadedFile(
  value: unknown
): value is Blob & { name?: string; type?: string } {
  return (
    value !== null &&
    typeof value === "object" &&
    typeof (value as Blob).arrayBuffer === "function"
  );
}

export async function POST(request: Request) {
  try {
    await requireAuth();

    const formData = await request.formData();
    const arquivo = formData.get("arquivo");
    const frigorificoId = String(formData.get("frigorificoId") || "").trim();
    const anoMes = String(formData.get("anoMes") || "").trim();
    const observacoes = String(formData.get("observacoes") || "").trim() || null;
    const mapeamentoJson = String(formData.get("mapeamentoJson") || "").trim();

    if (!isUploadedFile(arquivo)) {
      return NextResponse.json(
        { error: "Arquivo do relatório é obrigatório." },
        { status: 400 }
      );
    }
    if (!frigorificoId) {
      return NextResponse.json(
        { error: "Selecione o frigorífico correspondente ao relatório." },
        { status: 400 }
      );
    }
    if (!isValidYearMonth(anoMes)) {
      return NextResponse.json(
        { error: "Informe uma competência mensal válida (AAAA-MM)." },
        { status: 400 }
      );
    }

    const frigorifico = await prisma.frigorifico.findUnique({
      where: { id: frigorificoId },
      select: { id: true, nomeFantasia: true },
    });
    if (!frigorifico) {
      return NextResponse.json(
        { error: "Frigorífico selecionado não encontrado." },
        { status: 404 }
      );
    }

    const nomeArquivo = arquivo.name || "relatorio";
    const ext = nomeArquivo.split(".").pop()?.toLowerCase() || "";
    const buffer = Buffer.from(await arquivo.arrayBuffer());
    const isPdf =
      ext === "pdf" ||
      arquivo.type === "application/pdf" ||
      buffer.subarray(0, 4).toString("latin1") === "%PDF";

    let formatoOrigem: "PDF_VALUPI_ATAK" | "EXCEL_CSV";
    let linhas: LinhaFaturamentoExtraida[];
    let periodoInicioStr: string | null = null;
    let periodoFimStr: string | null = null;
    let totalArquivoInformado: number | null = null;
    let qtdTitulosArquivo: number | null = null;
    let mapeamentoParaSalvar: MapeamentoColunasFaturamento | null = null;

    if (isPdf) {
      const parsed = parsePdfValupiAtak(buffer);
      formatoOrigem = "PDF_VALUPI_ATAK";
      linhas = parsed.linhas;
      periodoInicioStr = parsed.periodoInicioStr;
      periodoFimStr = parsed.periodoFimStr;
      totalArquivoInformado =
        parsed.conferencia.totalDeclarado ?? parsed.conferencia.totalExtraido;
      qtdTitulosArquivo =
        parsed.conferencia.qtdDeclarada ?? parsed.conferencia.qtdExtraida;
    } else if (ext === "xlsx" || ext === "xls" || ext === "csv") {
      if (!mapeamentoJson) {
        return NextResponse.json(
          { error: "Mapeamento de colunas obrigatório para planilhas Excel/CSV." },
          { status: 400 }
        );
      }
      const mapeamento = JSON.parse(mapeamentoJson) as MapeamentoColunasFaturamento;
      const extraido = extrairLinhasPlanilhaFaturamento(buffer, mapeamento);
      formatoOrigem = "EXCEL_CSV";
      linhas = extraido.linhas;
      totalArquivoInformado = extraido.totalExtraido;
      qtdTitulosArquivo = extraido.linhas.length;
      mapeamentoParaSalvar = mapeamento;
    } else {
      return NextResponse.json(
        { error: "Formato não suportado. Envie PDF, Excel (.xlsx/.xls) ou CSV." },
        { status: 400 }
      );
    }

    // Janela de pedidos candidatos do frigorífico (15 dias antes do mês até 7 dias depois)
    const range = getMonthRangeSaoPaulo(anoMes);
    const pedInicio = parseSaoPauloDateStart(shiftDateString(range.inicioStr, -15))!;
    const pedFim = parseSaoPauloDateEnd(shiftDateString(range.fimStr, 7))!;

    const [clientes, aliases, pedidos] = await Promise.all([
      prisma.cliente.findMany({
        select: {
          id: true,
          razaoSocialOuNome: true,
          nomeFantasia: true,
          cnpjNormalized: true,
          vendedorId: true,
          ativo: true,
        },
      }),
      prisma.clienteFrigorificoAlias.findMany({
        where: { frigorificoId },
        select: {
          codigoExterno: true,
          clienteId: true,
          vendedorId: true,
        },
      }),
      prisma.pedido.findMany({
        where: {
          frigorificoId,
          status: "CONFIRMADO",
          OR: [
            { dataConfirmacao: { gte: pedInicio, lte: pedFim } },
            { dataEmbarque: { gte: pedInicio, lte: pedFim } },
          ],
        },
        select: {
          id: true,
          numero: true,
          clienteId: true,
          vendedorId: true,
          totalEstimado: true,
          dataConfirmacao: true,
          dataEmbarque: true,
        },
      }),
    ]);

    const conciliadas = conciliarLinhasFaturamento({
      linhas,
      clientes,
      aliases,
      pedidos,
    });

    const qtdPendentes = conciliadas.filter(
      (c) => c.tipo !== "IGNORADA" && !c.vendedorId
    ).length;

    const importacaoCriada = await prisma.$transaction(async (tx) => {
      if (mapeamentoParaSalvar) {
        await tx.frigorifico.update({
          where: { id: frigorificoId },
          data: {
            configImportacaoNotas: JSON.stringify(mapeamentoParaSalvar),
          },
        });
      }

      return tx.importacaoFaturamento.create({
        data: {
          anoMes,
          frigorificoId,
          formatoOrigem,
          arquivoNome: nomeArquivo,
          status: qtdPendentes === 0 ? "CONCLUIDO" : "EM_CONFERENCIA",
          periodoInicioStr,
          periodoFimStr,
          totalArquivoInformado,
          qtdTitulosArquivo,
          observacoes,
          itens: {
            create: conciliadas.map((c) => ({
              ordemLinha: c.ordemLinha,
              titulo: c.titulo,
              numeroNota: c.numeroNota,
              parcela: c.parcela,
              nossoNumero: c.nossoNumero,
              codigoClienteExterno: c.codigoClienteExterno,
              clienteNomeArquivo: c.clienteNomeArquivo,
              clienteCnpjArquivo: c.clienteCnpjArquivo,
              dataEmissao: parseCalendarDateToSaoPauloNoon(c.dataEmissaoYmd)!,
              dataVencimento: c.dataVencimentoYmd
                ? parseCalendarDateToSaoPauloNoon(c.dataVencimentoYmd)
                : null,
              valorFaturado: c.valorFaturado,
              pesoFaturadoKg: c.pesoFaturadoKg,
              situacaoArquivo: c.situacaoArquivo,
              operacaoArquivo: c.operacaoArquivo,
              percentualArquivo: c.percentualArquivo,
              comissaoArquivo: c.comissaoArquivo,
              tipo: c.tipo,
              statusConciliacao: c.statusConciliacao,
              clienteId: c.clienteId,
              pedidoId: c.pedidoId,
              vendedorId: c.vendedorId,
            })),
          },
        },
        include: {
          frigorifico: { select: { id: true, nomeFantasia: true } },
        },
      });
    });

    return NextResponse.json(
      {
        id: importacaoCriada.id,
        anoMes: importacaoCriada.anoMes,
        frigorificoNome: importacaoCriada.frigorifico.nomeFantasia,
        qtdTitulosTotal: conciliadas.length,
        qtdPendentes,
        qtdAutomaticos: conciliadas.filter(
          (c) => c.tipo !== "IGNORADA" && Boolean(c.vendedorId)
        ).length,
      },
      { status: 201 }
    );
  } catch (error) {
    const message =
      (error as Error).message || "Erro ao importar relatório de faturamento.";
    const status = message === "Não autenticado" ? 401 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
