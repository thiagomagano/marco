import { NextResponse } from "next/server";
import { prisma } from "@/lib/db.ts";
import { requireAuth } from "@/lib/session.ts";
import {
  getCurrentYearMonthSaoPaulo,
  getMonthRangeSaoPaulo,
  isValidYearMonth,
} from "@/lib/date-utils.ts";
import { compilarRelatorioComissoes } from "@/lib/comissoes.ts";

export async function GET(request: Request) {
  try {
    await requireAuth();

    const { searchParams } = new URL(request.url);
    const mesParam = searchParams.get("mes")?.trim();
    const anoMes = mesParam || getCurrentYearMonthSaoPaulo();

    if (!isValidYearMonth(anoMes)) {
      return NextResponse.json(
        { error: "Parâmetro 'mes' inválido. Utilize o formato AAAA-MM (ex.: 2026-12)." },
        { status: 400 }
      );
    }

    const range = getMonthRangeSaoPaulo(anoMes);

    const [vendedores, pedidos] = await Promise.all([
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
      prisma.pedido.findMany({
        where: {
          status: "CONFIRMADO",
          dataConfirmacao: {
            gte: range.inicio,
            lte: range.fim,
          },
        },
        select: {
          id: true,
          numero: true,
          status: true,
          totalEstimado: true,
          pesoInformadoKg: true,
          dataConfirmacao: true,
          vendedorId: true,
          vendedor: {
            select: {
              id: true,
              nome: true,
              telefone: true,
              ativo: true,
              percentualComissao: true,
            },
          },
          cliente: {
            select: {
              razaoSocialOuNome: true,
              nomeFantasia: true,
            },
          },
          frigorifico: {
            select: {
              nomeFantasia: true,
            },
          },
        },
        orderBy: [
          { dataConfirmacao: "asc" },
          { numero: "asc" },
        ],
      }),
    ]);

    const relatorio = compilarRelatorioComissoes({
      anoMes,
      vendedores,
      pedidos,
    });

    return NextResponse.json(relatorio);
  } catch (error) {
    const message = (error as Error).message || "Erro ao gerar relatório de comissões.";
    const status = message === "Não autenticado" ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
