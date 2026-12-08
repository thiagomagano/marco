import { NextResponse } from "next/server";
import { prisma } from "@/lib/db.ts";
import { requireAuth } from "@/lib/session.ts";

const TIPOS_VALIDOS = new Set(["NORMAL", "DEVOLUCAO", "IGNORADA"]);

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireAuth();
    const { id } = await params;
    const body = await request.json();

    const item = await prisma.notaFaturada.findUnique({
      where: { id },
      include: {
        importacao: {
          select: { id: true, frigorificoId: true },
        },
      },
    });

    if (!item) {
      return NextResponse.json(
        { error: "Nota faturada não encontrada." },
        { status: 404 }
      );
    }

    const novoTipo =
      body.tipo && TIPOS_VALIDOS.has(body.tipo) ? String(body.tipo) : item.tipo;

    let novoValor = item.valorFaturado;
    if (novoTipo === "DEVOLUCAO" && novoValor > 0) {
      novoValor = -Math.abs(novoValor);
    } else if (novoTipo === "NORMAL" && novoValor < 0) {
      novoValor = Math.abs(novoValor);
    }

    const novoPedidoId =
      body.pedidoId !== undefined
        ? body.pedidoId
          ? String(body.pedidoId)
          : null
        : item.pedidoId;

    let novoVendedorId =
      body.vendedorId !== undefined
        ? body.vendedorId
          ? String(body.vendedorId)
          : null
        : item.vendedorId;

    let novoClienteId =
      body.clienteId !== undefined
        ? body.clienteId
          ? String(body.clienteId)
          : null
        : item.clienteId;

    // Se vinculou um pedido novo, herda o cliente e vendedor do pedido (se não sobrescrito explicitamente)
    if (body.pedidoId !== undefined && novoPedidoId && novoPedidoId !== item.pedidoId) {
      const pedido = await prisma.pedido.findUnique({
        where: { id: novoPedidoId },
        select: { id: true, clienteId: true, vendedorId: true },
      });
      if (!pedido) {
        return NextResponse.json(
          { error: "Pedido selecionado não encontrado." },
          { status: 404 }
        );
      }
      if (body.vendedorId === undefined) {
        novoVendedorId = pedido.vendedorId;
      }
      if (body.clienteId === undefined) {
        novoClienteId = pedido.clienteId;
      }
    }

    const novoStatusConciliacao =
      novoTipo === "IGNORADA"
        ? item.statusConciliacao
        : novoVendedorId
        ? "MANUAL"
        : "PENDENTE";

    const propagarMesmaNota = body.propagarMesmaNota !== false;
    const propagarMesmoCodigo = Boolean(body.propagarMesmoCodigo);
    const memorizarAlias = body.memorizarAlias !== false;

    const resultado = await prisma.$transaction(async (tx) => {
      const atualizado = await tx.notaFaturada.update({
        where: { id },
        data: {
          tipo: novoTipo,
          valorFaturado: novoValor,
          vendedorId: novoVendedorId,
          clienteId: novoClienteId,
          pedidoId: novoPedidoId,
          statusConciliacao: novoStatusConciliacao,
          observacoes:
            body.observacoes !== undefined
              ? String(body.observacoes || "").trim() || null
              : item.observacoes,
        },
      });

      let qtdPropagadas = 0;

      // Propaga vendedor/pedido para outras parcelas da mesma NF neste lote
      if (
        propagarMesmaNota &&
        (body.vendedorId !== undefined || body.pedidoId !== undefined) &&
        item.numeroNota
      ) {
        const resParcelas = await tx.notaFaturada.updateMany({
          where: {
            importacaoId: item.importacaoId,
            id: { not: item.id },
            numeroNota: item.numeroNota,
            dataEmissao: item.dataEmissao,
            tipo: { not: "IGNORADA" },
          },
          data: {
            vendedorId: novoVendedorId,
            ...(body.pedidoId !== undefined ? { pedidoId: novoPedidoId } : {}),
            ...(novoClienteId ? { clienteId: novoClienteId } : {}),
            statusConciliacao: novoVendedorId ? "MANUAL" : "PENDENTE",
          },
        });
        qtdPropagadas += resParcelas.count;
      }

      // Propaga vendedor para todas as linhas do mesmo Cli./For. neste lote
      if (
        propagarMesmoCodigo &&
        body.vendedorId !== undefined &&
        item.codigoClienteExterno
      ) {
        const resMesmoCli = await tx.notaFaturada.updateMany({
          where: {
            importacaoId: item.importacaoId,
            id: { not: item.id },
            codigoClienteExterno: item.codigoClienteExterno,
            tipo: { not: "IGNORADA" },
          },
          data: {
            vendedorId: novoVendedorId,
            statusConciliacao: novoVendedorId ? "MANUAL" : "PENDENTE",
          },
        });
        qtdPropagadas += resMesmoCli.count;
      }

      // Memoriza o de-para por (frigorificoId, codigoExterno) para importações futuras
      if (
        memorizarAlias &&
        item.codigoClienteExterno &&
        novoVendedorId &&
        novoTipo !== "IGNORADA"
      ) {
        await tx.clienteFrigorificoAlias.upsert({
          where: {
            frigorificoId_codigoExterno: {
              frigorificoId: item.importacao.frigorificoId,
              codigoExterno: item.codigoClienteExterno,
            },
          },
          create: {
            frigorificoId: item.importacao.frigorificoId,
            codigoExterno: item.codigoClienteExterno,
            nomeArquivo: item.clienteNomeArquivo,
            clienteId: novoClienteId,
            vendedorId: novoVendedorId,
          },
          update: {
            nomeArquivo: item.clienteNomeArquivo,
            ...(novoClienteId ? { clienteId: novoClienteId } : {}),
            vendedorId: novoVendedorId,
          },
        });
      }

      // Atualiza status do lote conforme existência de pendências
      const pendentesRestantes = await tx.notaFaturada.count({
        where: {
          importacaoId: item.importacaoId,
          tipo: { not: "IGNORADA" },
          vendedorId: null,
        },
      });

      await tx.importacaoFaturamento.update({
        where: { id: item.importacaoId },
        data: {
          status: pendentesRestantes === 0 ? "CONCLUIDO" : "EM_CONFERENCIA",
        },
      });

      return { atualizado, qtdPropagadas, pendentesRestantes };
    });

    return NextResponse.json(resultado);
  } catch (error) {
    const message =
      (error as Error).message || "Erro ao atualizar conciliação da nota.";
    const status = message === "Não autenticado" ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
