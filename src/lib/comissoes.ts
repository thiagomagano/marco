import Decimal from "decimal.js";
import { getMonthRangeSaoPaulo } from "./date-utils.ts";

Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

export const DEFAULT_COMISSAO_PERCENTUAL = 1.5;

export interface VendedorComissaoInput {
  id: string;
  nome: string;
  telefone: string | null;
  ativo: boolean;
  percentualComissao?: number | null;
}

export interface FrigorificoComissaoFiltro {
  id: string;
  nomeFantasia: string;
  ativo: boolean;
}

export interface PedidoComissaoInput {
  id: string;
  numero: string;
  status: string;
  totalEstimado: number;
  pesoInformadoKg: number | null;
  dataConfirmacao: Date | string | null;
  vendedorId: string;
  frigorificoId?: string;
  vendedor?: {
    id: string;
    nome: string;
    telefone: string | null;
    ativo: boolean;
    percentualComissao?: number | null;
  };
  cliente: {
    razaoSocialOuNome: string;
    nomeFantasia: string | null;
  };
  frigorifico: {
    id?: string;
    nomeFantasia: string;
  };
}

export interface PedidoComissaoItem {
  id: string;
  numero: string;
  dataConfirmacao: string;
  clienteNome: string;
  frigorificoNome: string;
  totalEstimado: number;
  pesoInformadoKg: number | null;
  valorComissao: number;
}

export interface ComissaoVendedorRelatorio {
  vendedorId: string;
  vendedorNome: string;
  vendedorTelefone: string | null;
  vendedorAtivo: boolean;
  percentualComissao: number;
  qtdPedidos: number;
  totalVendas: number;
  totalPesoKg: number;
  valorComissao: number;
  somaComissoesPedidos: number;
  diferencaArredondamento: number;
  pedidos: PedidoComissaoItem[];
}

export interface RelatorioComissoesMensal {
  anoMes: string;
  labelMesAno: string;
  labelCurto: string;
  inicioStr: string;
  fimStr: string;
  frigorificoSelecionado: {
    id: string;
    nomeFantasia: string;
  } | null;
  frigorificosDisponiveis: FrigorificoComissaoFiltro[];
  totais: {
    totalVendas: number;
    totalComissoes: number;
    totalPedidos: number;
    totalPesoKg: number;
    qtdVendedoresComVendas: number;
    qtdVendedoresAtivos: number;
  };
  vendedores: ComissaoVendedorRelatorio[];
}

/**
 * Normaliza e valida um percentual de comissão (0 a 100, até 2 casas decimais).
 * Aceita número ou string com ponto ou vírgula. Retorna null se inválido.
 */
export function normalizarPercentualComissao(
  valor: unknown
): number | null {
  if (valor === null || valor === undefined || valor === "") {
    return null;
  }

  const normalizado =
    typeof valor === "string"
      ? valor.trim().replace("%", "").replace(",", ".")
      : valor;

  if (typeof normalizado === "string" && normalizado === "") {
    return null;
  }

  const num = Number(normalizado);
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    return null;
  }

  return new Decimal(num).toDecimalPlaces(2).toNumber();
}

/**
 * Formata percentual de comissão em pt-BR (ex: 1.5 -> "1,5%", 2 -> "2%", 1.75 -> "1,75%").
 */
export function formatPercentualComissao(percentual: number): string {
  const safe = Number.isFinite(percentual) ? percentual : DEFAULT_COMISSAO_PERCENTUAL;
  return (
    new Intl.NumberFormat("pt-BR", {
      minimumFractionDigits: safe % 1 === 0 ? 0 : 1,
      maximumFractionDigits: 2,
    }).format(safe) + "%"
  );
}

/**
 * Calcula o valor monetário de comissão sobre um valor base usando precisão Decimal (ROUND_HALF_UP).
 */
export function calcularValorComissao(
  valorBase: number | string,
  percentual: number | string
): number {
  try {
    const base = new Decimal(valorBase || 0);
    const taxa = new Decimal(percentual || 0);
    if (base.lte(0) || taxa.lte(0)) return 0;
    return base.times(taxa).dividedBy(100).toDecimalPlaces(2).toNumber();
  } catch {
    return 0;
  }
}

function slugifySegmentoArquivo(texto: string, fallback: string, maxLen = 40): string {
  const slug = (texto || fallback)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLen);
  return slug || fallback;
}

/**
 * Gera um nome de arquivo PDF limpo para o relatório individual de comissão de um vendedor
 * (incluindo o frigorífico quando o relatório estiver filtrado por frigorífico).
 */
export function gerarNomeArquivoComissaoPdf(
  nomeVendedor: string,
  anoMes: string,
  nomeFrigorifico?: string | null
): string {
  const vendedorSlug = slugifySegmentoArquivo(nomeVendedor, "vendedor", 48);
  const mesLimpo = (anoMes || "mes").replace(/[^0-9-]/g, "");

  if (nomeFrigorifico && nomeFrigorifico.trim()) {
    const frigSlug = slugifySegmentoArquivo(nomeFrigorifico, "frigorifico", 32);
    return `comissao-${vendedorSlug}-${frigSlug}-${mesLimpo}.pdf`;
  }

  return `comissao-${vendedorSlug}-${mesLimpo}.pdf`;
}

/**
 * Compila o relatório mensal de comissões agrupando pedidos CONFIRMADOS por vendedor,
 * com suporte opcional a filtro por frigorífico específico.
 * O total de comissão do vendedor é calculado sobre o total de vendas no mês (Total Vendido × Taxa%),
 * garantindo transparência na conferência direta do montante mensal.
 */
export function compilarRelatorioComissoes(params: {
  anoMes: string;
  vendedores: VendedorComissaoInput[];
  pedidos: PedidoComissaoInput[];
  frigorificoSelecionado?: { id: string; nomeFantasia: string } | null;
  frigorificosDisponiveis?: FrigorificoComissaoFiltro[];
}): RelatorioComissoesMensal {
  const range = getMonthRangeSaoPaulo(params.anoMes);

  const mapaVendedores = new Map<
    string,
    {
      info: VendedorComissaoInput;
      pedidos: PedidoComissaoInput[];
    }
  >();

  for (const v of params.vendedores) {
    mapaVendedores.set(v.id, {
      info: {
        ...v,
        percentualComissao:
          normalizarPercentualComissao(v.percentualComissao) ??
          DEFAULT_COMISSAO_PERCENTUAL,
      },
      pedidos: [],
    });
  }

  // Garante somente pedidos CONFIRMADOS com dataConfirmacao dentro do mês (e do frigorífico filtrado, se houver)
  const inicioMs = range.inicio.getTime();
  const fimMs = range.fim.getTime();
  const filtroFrigorificoId = params.frigorificoSelecionado?.id || null;

  for (const pedido of params.pedidos) {
    if (pedido.status !== "CONFIRMADO") continue;
    if (!pedido.dataConfirmacao) continue;

    if (filtroFrigorificoId) {
      const pedidoFrigId = pedido.frigorificoId ?? pedido.frigorifico.id ?? null;
      if (pedidoFrigId && pedidoFrigId !== filtroFrigorificoId) {
        continue;
      }
    }

    const confDate =
      typeof pedido.dataConfirmacao === "string"
        ? new Date(pedido.dataConfirmacao)
        : pedido.dataConfirmacao;
    const confMs = confDate.getTime();
    if (Number.isNaN(confMs) || confMs < inicioMs || confMs > fimMs) continue;

    let entry = mapaVendedores.get(pedido.vendedorId);
    if (!entry && pedido.vendedor) {
      entry = {
        info: {
          id: pedido.vendedor.id,
          nome: pedido.vendedor.nome,
          telefone: pedido.vendedor.telefone,
          ativo: pedido.vendedor.ativo,
          percentualComissao:
            normalizarPercentualComissao(pedido.vendedor.percentualComissao) ??
            DEFAULT_COMISSAO_PERCENTUAL,
        },
        pedidos: [],
      };
      mapaVendedores.set(pedido.vendedorId, entry);
    }

    if (entry) {
      entry.pedidos.push(pedido);
    }
  }

  const relatorioVendedores: ComissaoVendedorRelatorio[] = [];
  let totalVendasMes = new Decimal(0);
  let totalComissoesMes = new Decimal(0);
  let totalPesoKgMes = new Decimal(0);
  let totalPedidosMes = 0;
  let qtdVendedoresComVendas = 0;
  let qtdVendedoresAtivos = 0;

  for (const { info, pedidos } of mapaVendedores.values()) {
    if (info.ativo) {
      qtdVendedoresAtivos += 1;
    }

    // Vendedor inativo sem vendas no mês não precisa poluir o relatório
    if (!info.ativo && pedidos.length === 0) {
      continue;
    }

    const taxa =
      normalizarPercentualComissao(info.percentualComissao) ??
      DEFAULT_COMISSAO_PERCENTUAL;

    const pedidosOrdenados = [...pedidos].sort((a, b) => {
      const msA = new Date(a.dataConfirmacao!).getTime();
      const msB = new Date(b.dataConfirmacao!).getTime();
      if (msA !== msB) return msA - msB;
      return (a.numero || "").localeCompare(b.numero || "", "pt-BR");
    });

    let totalVendasVend = new Decimal(0);
    let totalPesoVend = new Decimal(0);
    let somaComissoesLinhas = new Decimal(0);

    const itensCompilados: PedidoComissaoItem[] = pedidosOrdenados.map((p) => {
      const valorPedido = new Decimal(p.totalEstimado || 0).toDecimalPlaces(2);
      const comissaoPedido = calcularValorComissao(valorPedido.toNumber(), taxa);
      totalVendasVend = totalVendasVend.plus(valorPedido);
      somaComissoesLinhas = somaComissoesLinhas.plus(comissaoPedido);
      if (p.pesoInformadoKg) {
        totalPesoVend = totalPesoVend.plus(p.pesoInformadoKg);
      }

      const dataIso =
        typeof p.dataConfirmacao === "string"
          ? p.dataConfirmacao
          : p.dataConfirmacao!.toISOString();

      return {
        id: p.id,
        numero: p.numero,
        dataConfirmacao: dataIso,
        clienteNome: p.cliente.nomeFantasia || p.cliente.razaoSocialOuNome,
        frigorificoNome: p.frigorifico.nomeFantasia,
        totalEstimado: valorPedido.toNumber(),
        pesoInformadoKg: p.pesoInformadoKg,
        valorComissao: comissaoPedido,
      };
    });

    const totalVendasNum = totalVendasVend.toDecimalPlaces(2).toNumber();
    const totalPesoNum = totalPesoVend.toDecimalPlaces(3).toNumber();
    const valorComissaoNum = calcularValorComissao(totalVendasNum, taxa);
    const somaLinhasNum = somaComissoesLinhas.toDecimalPlaces(2).toNumber();
    const diferencaArredondamento = new Decimal(valorComissaoNum)
      .minus(somaLinhasNum)
      .toDecimalPlaces(2)
      .toNumber();

    if (itensCompilados.length > 0) {
      qtdVendedoresComVendas += 1;
      totalPedidosMes += itensCompilados.length;
      totalVendasMes = totalVendasMes.plus(totalVendasNum);
      totalComissoesMes = totalComissoesMes.plus(valorComissaoNum);
      totalPesoKgMes = totalPesoKgMes.plus(totalPesoNum);
    }

    relatorioVendedores.push({
      vendedorId: info.id,
      vendedorNome: info.nome,
      vendedorTelefone: info.telefone,
      vendedorAtivo: info.ativo,
      percentualComissao: taxa,
      qtdPedidos: itensCompilados.length,
      totalVendas: totalVendasNum,
      totalPesoKg: totalPesoNum,
      valorComissao: valorComissaoNum,
      somaComissoesPedidos: somaLinhasNum,
      diferencaArredondamento,
      pedidos: itensCompilados,
    });
  }

  // Ordenação: quem tem vendas primeiro (maior total vendido desc), depois por nome asc
  relatorioVendedores.sort((a, b) => {
    const temA = a.qtdPedidos > 0 ? 1 : 0;
    const temB = b.qtdPedidos > 0 ? 1 : 0;
    if (temA !== temB) return temB - temA;
    if (b.totalVendas !== a.totalVendas) return b.totalVendas - a.totalVendas;
    return a.vendedorNome.localeCompare(b.vendedorNome, "pt-BR");
  });

  return {
    anoMes: range.anoMes,
    labelMesAno: range.labelMesAno,
    labelCurto: range.labelCurto,
    inicioStr: range.inicioStr,
    fimStr: range.fimStr,
    frigorificoSelecionado: params.frigorificoSelecionado ?? null,
    frigorificosDisponiveis: params.frigorificosDisponiveis ?? [],
    totais: {
      totalVendas: totalVendasMes.toDecimalPlaces(2).toNumber(),
      totalComissoes: totalComissoesMes.toDecimalPlaces(2).toNumber(),
      totalPedidos: totalPedidosMes,
      totalPesoKg: totalPesoKgMes.toDecimalPlaces(3).toNumber(),
      qtdVendedoresComVendas,
      qtdVendedoresAtivos,
    },
    vendedores: relatorioVendedores,
  };
}
