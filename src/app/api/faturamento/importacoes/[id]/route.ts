import { NextResponse } from "next/server";
import { prisma } from "@/lib/db.ts";
import { requireAuth } from "@/lib/session.ts";
import {
  getMonthRangeSaoPaulo,
  shiftDateString,
  parseSaoPauloDateStart,
  parseSaoPauloDateEnd,
} from "@/lib/date-utils.ts";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireAuth();
    const { id } = await params;

    const importacao = await prisma.importacaoFaturamento.findUnique({
      where: { id },
      include: {
        frigorifico: {
          select: { id: true, nomeFantasia: true },
        },
        itens: {
          orderBy: { ordemLinha: "asc" },
          include: {
            vendedor: {
              select: { id: true, nome: true, ativo: true, percentualComissao: true },
            },
            cliente: {
              select: { id: true, razaoSocialOuNome: true, nomeFantasia: true },
            },
            pedido: {
              select: {
                id: true,
                numero: true,
                totalEstimado: true,
                dataConfirmacao: true,
                dataEmbarque: true,
              },
            },
          },
        },
      },
    });

    if (!importacao) {
      return NextResponse.json(
        { error: "Lote de importação não encontrado." },
        { status: 404 }
      );
    }

    const range = getMonthRangeSaoPaulo(importacao.anoMes);
    const pedInicio = parseSaoPauloDateStart(shiftDateString(range.inicioStr, -15))!;
    const pedFim = parseSaoPauloDateEnd(shiftDateString(range.fimStr, 7))!;

    const [vendedores, pedidosCandidatos] = await Promise.all([
      prisma.vendedor.findMany({
        select: {
          id: true,
          nome: true,
          ativo: true,
          percentualComissao: true,
        },
        orderBy: { nome: "asc" },
      }),
      prisma.pedido.findMany({
        where: {
          frigorificoId: importacao.frigorificoId,
          status: "CONFIRMADO",
          OR: [
            { dataConfirmacao: { gte: pedInicio, lte: pedFim } },
            { dataEmbarque: { gte: pedInicio, lte: pedFim } },
          ],
        },
        select: {
          id: true,
          numero: true,
          totalEstimado: true,
          dataConfirmacao: true,
          dataEmbarque: true,
          clienteId: true,
          vendedorId: true,
          cliente: {
            select: { razaoSocialOuNome: true, nomeFantasia: true },
          },
          vendedor: {
            select: { nome: true },
          },
        },
        orderBy: [{ dataConfirmacao: "desc" }, { numero: "desc" }],
      }),
    ]);

    return NextResponse.json({
      importacao,
      vendedores,
      pedidosCandidatos,
    });
  } catch (error) {
    const message =
      (error as Error).message || "Erro ao carregar lote de conciliação.";
    const status = message === "Não autenticado" ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireAuth();
    const { id } = await params;
    const body = await request.json();

    const existente = await prisma.importacaoFaturamento.findUnique({
      where: { id },
      select: { id: true, status: true, observacoes: true },
    });
    if (!existente) {
      return NextResponse.json(
        { error: "Lote de importação não encontrado." },
        { status: 404 }
      );
    }

    const statusPermitidos = ["EM_CONFERENCIA", "CONCLUIDO"];
    const novoStatus =
      body.status && statusPermitidos.includes(body.status)
        ? body.status
        : existente.status;

    const atualizado = await prisma.importacaoFaturamento.update({
      where: { id },
      data: {
        status: novoStatus,
        observacoes:
          body.observacoes !== undefined
            ? String(body.observacoes || "").trim() || null
            : existente.observacoes,
      },
    });

    return NextResponse.json(atualizado);
  } catch (error) {
    const message =
      (error as Error).message || "Erro ao atualizar lote de importação.";
    const status = message === "Não autenticado" ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireAuth();
    const { id } = await params;

    const existente = await prisma.importacaoFaturamento.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existente) {
      return NextResponse.json(
        { error: "Lote de importação não encontrado." },
        { status: 404 }
      );
    }

    await prisma.importacaoFaturamento.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    const message =
      (error as Error).message || "Erro ao excluir lote de importação.";
    const status = message === "Não autenticado" ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
