import { NextResponse } from "next/server";
import { prisma } from "@/lib/db.ts";
import { requireAuth } from "@/lib/session.ts";
import {
  calculateSubtotal,
  calculateOrderTotal,
  calculateReportedWeightKg,
} from "@/lib/money.ts";
import { parseAndValidatePedidoLogistica } from "@/lib/pedido-detalhes.ts";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireAuth();
    const { id } = await params;

    const pedido = await prisma.pedido.findUnique({
      where: { id },
      include: {
        frigorifico: true,
        cliente: true,
        vendedor: true,
        itens: {
          include: {
            produto: true,
          },
        },
      },
    });

    if (!pedido) {
      return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
    }

    return NextResponse.json(pedido);
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message || "Erro ao consultar pedido." },
      { status: 500 }
    );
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

    const pedidoExistente = await prisma.pedido.findUnique({
      where: { id },
      include: { itens: true },
    });

    if (!pedidoExistente) {
      return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
    }

    // AÇÃO 1: Cancelamento de Pedido
    if (body.action === "CANCELAR") {
      const { justificativa } = body;
      if (!justificativa || justificativa.trim().length < 5) {
        return NextResponse.json(
          { error: "A justificativa de cancelamento é obrigatória (mínimo de 5 caracteres)." },
          { status: 400 }
        );
      }

      if (pedidoExistente.status === "CANCELADO") {
        return NextResponse.json(
          { error: "Este pedido já está cancelado." },
          { status: 400 }
        );
      }

      const pedidoCancelado = await prisma.pedido.update({
        where: { id },
        data: {
          status: "CANCELADO",
          justificativaCancelamento: justificativa.trim(),
          dataCancelamento: new Date(),
        },
        include: {
          frigorifico: true,
          cliente: true,
          vendedor: true,
          itens: {
            include: {
              produto: true,
            },
          },
        },
      });

      return NextResponse.json(pedidoCancelado);
    }

    // REGRA DE SEGURANÇA: Pedidos cancelados não podem ser alterados ou reativados
    if (pedidoExistente.status === "CANCELADO") {
      return NextResponse.json(
        { error: "Pedidos cancelados não podem ser alterados ou reativados." },
        { status: 400 }
      );
    }

    // AÇÃO 2: Atualização de Pedido (Rascunho, Confirmação de Rascunho ou Edição de Pedido Confirmado)
    const {
      frigorificoId,
      clienteId,
      vendedorId,
      status, // "RASCUNHO" ou "CONFIRMADO"
      observacoes,
      dataEmbarque,
      dataEntregaPrevista,
      prazoPagamentoBoleto,
      itens,
    } = body;

    const isEditingConfirmed = pedidoExistente.status === "CONFIRMADO";

    if (isEditingConfirmed && status && status !== "CONFIRMADO") {
      return NextResponse.json(
        { error: "Pedidos confirmados não podem voltar para rascunho." },
        { status: 400 }
      );
    }

    const fId = frigorificoId || pedidoExistente.frigorificoId;
    const cId = clienteId || pedidoExistente.clienteId;
    const vId = vendedorId || pedidoExistente.vendedorId;
    const statusFinal = isEditingConfirmed
      ? "CONFIRMADO"
      : status === "CONFIRMADO"
      ? "CONFIRMADO"
      : "RASCUNHO";
    const exigeValidacaoConfirmado = statusFinal === "CONFIRMADO";

    // Valida entidades comerciais (exige ativo apenas quando houver troca, preservando cadastros antigos)
    const [frigorifico, cliente, vendedor] = await Promise.all([
      prisma.frigorifico.findUnique({ where: { id: fId } }),
      prisma.cliente.findUnique({ where: { id: cId } }),
      prisma.vendedor.findUnique({ where: { id: vId } }),
    ]);

    if (!frigorifico || (fId !== pedidoExistente.frigorificoId && !frigorifico.ativo)) {
      return NextResponse.json(
        { error: "Frigorífico selecionado não existe ou está inativo." },
        { status: 400 }
      );
    }

    if (!cliente || (cId !== pedidoExistente.clienteId && !cliente.ativo)) {
      return NextResponse.json(
        { error: "Cliente selecionado não existe ou está inativo." },
        { status: 400 }
      );
    }

    if (!vendedor || (vId !== pedidoExistente.vendedorId && !vendedor.ativo)) {
      return NextResponse.json(
        { error: "Vendedor selecionado não existe ou está inativo." },
        { status: 400 }
      );
    }

    if (
      (cId !== pedidoExistente.clienteId || vId !== pedidoExistente.vendedorId) &&
      cliente.vendedorId &&
      cliente.vendedorId !== vId
    ) {
      return NextResponse.json(
        { error: "O cliente selecionado não pertence à carteira do vendedor informado." },
        { status: 400 }
      );
    }

    if (exigeValidacaoConfirmado && (!itens || itens.length === 0)) {
      return NextResponse.json(
        { error: "Um pedido confirmado precisa conter pelo menos um item." },
        { status: 400 }
      );
    }

    const logistica = parseAndValidatePedidoLogistica({
      dataEmbarque,
      dataEntregaPrevista,
      prazoPagamentoBoleto,
      status: statusFinal,
      fallbackPrazoCliente: cliente.prazoPagamentoBoleto ?? null,
      existingDataEmbarque: pedidoExistente.dataEmbarque,
      existingDataEntregaPrevista: pedidoExistente.dataEntregaPrevista,
      existingPrazoPagamentoBoleto:
        cId === pedidoExistente.clienteId
          ? pedidoExistente.prazoPagamentoBoleto
          : undefined,
    });
    if (!logistica.valid) {
      return NextResponse.json({ error: logistica.error }, { status: 400 });
    }

    // Validação dos produtos no servidor
    const produtosOriginaisIds = new Set(pedidoExistente.itens.map((it) => it.produtoId));
    const itensProcessados: Array<{
      produtoId: string;
      produtoCodigoSnapshot: string;
      produtoNomeSnapshot: string;
      produtoUnidadeSnapshot: string;
      produtoEmbalagemSnapshot: string | null;
      quantidade: number;
      precoUnitario: number;
      subtotal: number;
      unidade: string;
    }> = [];
    if (itens && itens.length > 0) {
      const produtoIds = itens.map((i: { produtoId: string }) => i.produtoId);
      const produtosBanco = await prisma.produto.findMany({
        where: { id: { in: produtoIds } },
      });
      const produtosMap = new Map(produtosBanco.map((p) => [p.id, p]));

      for (const item of itens) {
        const prod = produtosMap.get(item.produtoId);
        if (!prod) {
          return NextResponse.json(
            { error: `Produto ${item.produtoId} não encontrado.` },
            { status: 400 }
          );
        }

        if (prod.frigorificoId !== fId) {
          return NextResponse.json(
            { error: `O produto "${prod.nome}" pertence a outro frigorífico.` },
            { status: 400 }
          );
        }

        if (!prod.ativo && !produtosOriginaisIds.has(prod.id)) {
          return NextResponse.json(
            { error: `O produto "${prod.nome}" está inativo e não pode ser adicionado ao pedido.` },
            { status: 400 }
          );
        }

        const qtd = Number(item.quantidade);
        const preco = Number(item.precoUnitario);

        if (exigeValidacaoConfirmado) {
          if (isNaN(qtd) || qtd <= 0) {
            return NextResponse.json(
              { error: `A quantidade de "${prod.nome}" deve ser maior que zero.` },
              { status: 400 }
            );
          }
          if (isNaN(preco) || preco <= 0) {
            return NextResponse.json(
              { error: `O preço de "${prod.nome}" deve ser informado e maior que zero.` },
              { status: 400 }
            );
          }
        }

        const subtotal = calculateSubtotal(qtd, preco);

        itensProcessados.push({
          produtoId: prod.id,
          produtoCodigoSnapshot: prod.codigo,
          produtoNomeSnapshot: prod.nome,
          produtoUnidadeSnapshot: prod.unidade,
          produtoEmbalagemSnapshot: prod.embalagem || null,
          quantidade: qtd,
          precoUnitario: preco,
          subtotal,
          unidade: prod.unidade,
        });
      }
    }

    const totalEstimado = calculateOrderTotal(itensProcessados);
    const pesoInformadoKg = calculateReportedWeightKg(itensProcessados);

    // Preserva dataConfirmacao original quando o pedido já estava confirmado
    const dataConfirmacaoFinal = isEditingConfirmed
      ? pedidoExistente.dataConfirmacao ?? new Date()
      : statusFinal === "CONFIRMADO"
      ? new Date()
      : null;

    // Registra dataUltimaEdicao sempre que um pedido já confirmado for editado
    const dataUltimaEdicaoFinal = isEditingConfirmed
      ? new Date()
      : pedidoExistente.dataUltimaEdicao;

    // Atualização atômica
    const pedidoAtualizado = await prisma.$transaction(async (tx) => {
      // Remove itens antigos
      await tx.pedidoItem.deleteMany({
        where: { pedidoId: id },
      });

      // Atualiza pedido
      return tx.pedido.update({
        where: { id },
        data: {
          frigorificoId: fId,
          clienteId: cId,
          vendedorId: vId,
          status: statusFinal,
          observacoes: observacoes !== undefined ? observacoes : pedidoExistente.observacoes,
          dataEmbarque: logistica.dataEmbarque,
          dataEntregaPrevista: logistica.dataEntregaPrevista,
          prazoPagamentoBoleto: logistica.prazoPagamentoBoleto,
          totalEstimado,
          pesoInformadoKg: pesoInformadoKg > 0 ? pesoInformadoKg : null,
          dataConfirmacao: dataConfirmacaoFinal,
          dataUltimaEdicao: dataUltimaEdicaoFinal,
          itens: {
            create: itensProcessados.map((it) => ({
              produtoId: it.produtoId,
              produtoCodigoSnapshot: it.produtoCodigoSnapshot,
              produtoNomeSnapshot: it.produtoNomeSnapshot,
              produtoUnidadeSnapshot: it.produtoUnidadeSnapshot,
              produtoEmbalagemSnapshot: it.produtoEmbalagemSnapshot,
              quantidade: it.quantidade,
              precoUnitario: it.precoUnitario,
              subtotal: it.subtotal,
            })),
          },
        },
        include: {
          frigorifico: true,
          cliente: true,
          vendedor: true,
          itens: {
            include: {
              produto: true,
            },
          },
        },
      });
    });

    return NextResponse.json(pedidoAtualizado);
  } catch (error) {
    console.error("Erro ao atualizar pedido:", error);
    return NextResponse.json(
      { error: (error as Error).message || "Erro interno ao atualizar pedido." },
      { status: 500 }
    );
  }
}
