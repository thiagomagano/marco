import { NextResponse } from "next/server";
import Decimal from "decimal.js";
import { prisma } from "@/lib/db.ts";
import { requireAuth } from "@/lib/session.ts";
import {
  getCurrentYearMonthSaoPaulo,
  isValidYearMonth,
} from "@/lib/date-utils.ts";
import {
  compilarComissoesRealizadas,
  type NotaFaturadaParaComissao,
  type ResumoImportacaoMes,
} from "@/lib/conciliacao-faturamento.ts";

export async function GET(request: Request) {
  try {
    await requireAuth();

    const { searchParams } = new URL(request.url);
    const mesParam = searchParams.get("mes")?.trim();
    const anoMes = mesParam || getCurrentYearMonthSaoPaulo();
    const frigorificoIdParam = searchParams.get("frigorificoId")?.trim() || "";
    const frigorificoIdFiltro =
      frigorificoIdParam && frigorificoIdParam.toUpperCase() !== "TODOS"
        ? frigorificoIdParam
        : null;

    if (!isValidYearMonth(anoMes)) {
      return NextResponse.json(
        { error: "Parâmetro 'mes' inválido. Use AAAA-MM (ex.: 2026-11)." },
        { status: 400 }
      );
    }

    const [vendedores, frigorificosTodos, importacoesTodasMes] =
      await Promise.all([
        prisma.vendedor.findMany({
          select: {
            id: true,
            nome: true,
            telefone: true,
            ativo: true,
            percentualComissao: true,
          },
          orderBy: { nome: "asc" },
        }),
        prisma.frigorifico.findMany({
          select: {
            id: true,
            nomeFantasia: true,
            ativo: true,
          },
          orderBy: { nomeFantasia: "asc" },
        }),
        prisma.importacaoFaturamento.findMany({
          where: { anoMes },
          include: {
            frigorifico: {
              select: { id: true, nomeFantasia: true },
            },
            itens: {
              orderBy: { ordemLinha: "asc" },
              include: {
                cliente: {
                  select: { razaoSocialOuNome: true, nomeFantasia: true },
                },
                pedido: {
                  select: { numero: true, totalEstimado: true },
                },
              },
            },
          },
          orderBy: { createdAt: "desc" },
        }),
      ]);

    const idsFrigComImportacao = new Set(
      importacoesTodasMes.map((i) => i.frigorificoId)
    );
    const frigorificosDisponiveis = frigorificosTodos.filter(
      (f) =>
        f.ativo ||
        idsFrigComImportacao.has(f.id) ||
        f.id === frigorificoIdFiltro
    );

    let frigorificoSelecionado: { id: string; nomeFantasia: string } | null =
      null;
    if (frigorificoIdFiltro) {
      const encontrado = frigorificosTodos.find(
        (f) => f.id === frigorificoIdFiltro
      );
      if (!encontrado) {
        return NextResponse.json(
          { error: "Frigorífico selecionado não encontrado." },
          { status: 404 }
        );
      }
      frigorificoSelecionado = {
        id: encontrado.id,
        nomeFantasia: encontrado.nomeFantasia,
      };
    }

    const importacoesFiltradas = frigorificoIdFiltro
      ? importacoesTodasMes.filter((i) => i.frigorificoId === frigorificoIdFiltro)
      : importacoesTodasMes;

    const notas: NotaFaturadaParaComissao[] = [];
    const resumosImportacao: ResumoImportacaoMes[] = [];

    for (const imp of importacoesFiltradas) {
      let qtdNormais = 0;
      let qtdDevolucoes = 0;
      let qtdIgnoradas = 0;
      let qtdPendentes = 0;
      let totalLiq = new Decimal(0);

      for (const it of imp.itens) {
        if (it.tipo === "IGNORADA") {
          qtdIgnoradas += 1;
        } else {
          if (it.tipo === "DEVOLUCAO") {
            qtdDevolucoes += 1;
          } else {
            qtdNormais += 1;
          }
          totalLiq = totalLiq.plus(it.valorFaturado || 0);
          if (!it.vendedorId) {
            qtdPendentes += 1;
          }
        }

        notas.push({
          id: it.id,
          importacaoId: imp.id,
          ordemLinha: it.ordemLinha,
          titulo: it.titulo,
          numeroNota: it.numeroNota,
          parcela: it.parcela,
          codigoClienteExterno: it.codigoClienteExterno,
          clienteNomeArquivo: it.clienteNomeArquivo,
          dataEmissao: it.dataEmissao,
          dataVencimento: it.dataVencimento,
          valorFaturado: it.valorFaturado,
          pesoFaturadoKg: it.pesoFaturadoKg,
          situacaoArquivo: it.situacaoArquivo,
          operacaoArquivo: it.operacaoArquivo,
          tipo: it.tipo,
          statusConciliacao: it.statusConciliacao,
          clienteId: it.clienteId,
          pedidoId: it.pedidoId,
          vendedorId: it.vendedorId,
          frigorificoId: imp.frigorificoId,
          frigorificoNome: imp.frigorifico.nomeFantasia,
          clienteNomeCadastro:
            it.cliente?.nomeFantasia || it.cliente?.razaoSocialOuNome || null,
          pedidoNumero: it.pedido?.numero ?? null,
          pedidoTotalEstimado: it.pedido?.totalEstimado ?? null,
        });
      }

      resumosImportacao.push({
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
        totalFaturadoLiquido: totalLiq.toDecimalPlaces(2).toNumber(),
        createdAt: imp.createdAt.toISOString(),
      });
    }

    const relatorio = compilarComissoesRealizadas({
      anoMes,
      vendedores,
      notas,
      importacoes: resumosImportacao,
      frigorificoSelecionado,
      frigorificosDisponiveis,
    });

    return NextResponse.json(relatorio);
  } catch (error) {
    const message =
      (error as Error).message || "Erro ao gerar relatório de comissões realizadas.";
    const status = message === "Não autenticado" ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
