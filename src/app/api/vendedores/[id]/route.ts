import { NextResponse } from "next/server";
import { prisma } from "@/lib/db.ts";
import { requireAuth } from "@/lib/session.ts";
import { normalizarPercentualComissao } from "@/lib/comissoes.ts";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireAuth();
    const { id } = await params;
    const body = await request.json();

    const vendedor = await prisma.vendedor.findUnique({ where: { id } });
    if (!vendedor) {
      return NextResponse.json({ error: "Vendedor não encontrado." }, { status: 404 });
    }

    let taxaAtualizada = vendedor.percentualComissao;
    if (body.percentualComissao !== undefined) {
      const normalizada = normalizarPercentualComissao(body.percentualComissao);
      if (normalizada === null) {
        return NextResponse.json(
          { error: "Percentual de comissão inválido. Informe um valor entre 0% e 100%." },
          { status: 400 }
        );
      }
      taxaAtualizada = normalizada;
    }

    const atualizado = await prisma.vendedor.update({
      where: { id },
      data: {
        nome: body.nome?.trim() ?? vendedor.nome,
        telefone: body.telefone !== undefined ? body.telefone?.trim() || null : vendedor.telefone,
        observacoes: body.observacoes !== undefined ? body.observacoes?.trim() || null : vendedor.observacoes,
        percentualComissao: taxaAtualizada,
        ativo: body.ativo !== undefined ? Boolean(body.ativo) : vendedor.ativo,
      },
    });

    return NextResponse.json(atualizado);
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message || "Erro ao atualizar vendedor." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireAuth();
    const { id } = await params;

    const [countPedidos, countClientes] = await Promise.all([
      prisma.pedido.count({ where: { vendedorId: id } }),
      prisma.cliente.count({ where: { vendedorId: id } }),
    ]);

    if (countPedidos > 0) {
      return NextResponse.json(
        {
          error: `Este vendedor possui ${countPedidos} pedido(s) registrado(s) e não pode ser excluído fisicamente. Utilize a inativação.`,
        },
        { status: 400 }
      );
    }

    if (countClientes > 0) {
      return NextResponse.json(
        {
          error: `Este vendedor possui ${countClientes} cliente(s) vinculado(s) e não pode ser excluído fisicamente. Reatribua os clientes ou inative o vendedor.`,
        },
        { status: 400 }
      );
    }

    await prisma.vendedor.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message || "Erro ao excluir vendedor." },
      { status: 500 }
    );
  }
}
