import Decimal from "decimal.js";
import { getMonthRangeSaoPaulo, toYmdString } from "./date-utils.ts";
import { normalizeCnpj } from "./cnpj.ts";
import {
  DEFAULT_COMISSAO_PERCENTUAL,
  normalizarPercentualComissao,
  calcularValorComissao,
  type FrigorificoComissaoFiltro,
  type VendedorComissaoInput,
} from "./comissoes.ts";
import type {
  LinhaFaturamentoExtraida,
  TipoNotaFaturada,
} from "./pdf-valupi-parser.ts";

Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

export type StatusConciliacaoNota =
  | "AUTOMATICO_PEDIDO"
  | "AUTOMATICO_ALIAS"
  | "AUTOMATICO_CLIENTE"
  | "MANUAL"
  | "PENDENTE";

export interface ClienteCandidatoMatch {
  id: string;
  razaoSocialOuNome: string;
  nomeFantasia: string | null;
  cnpjNormalized: string | null;
  vendedorId: string | null;
  ativo: boolean;
}

export interface AliasClienteFrigorificoInput {
  codigoExterno: string;
  clienteId: string | null;
  vendedorId: string | null;
}

export interface PedidoCandidatoMatch {
  id: string;
  numero: string;
  clienteId: string;
  vendedorId: string;
  totalEstimado: number;
  dataConfirmacao: Date | string | null;
  dataEmbarque: Date | string | null;
}

export interface LinhaConciliadaResultado extends LinhaFaturamentoExtraida {
  tipo: TipoNotaFaturada;
  statusConciliacao: StatusConciliacaoNota;
  clienteId: string | null;
  pedidoId: string | null;
  vendedorId: string | null;
}

export interface NotaFaturadaParaComissao {
  id: string;
  importacaoId: string;
  ordemLinha: number;
  titulo: string;
  numeroNota: string;
  parcela: string | null;
  codigoClienteExterno: string | null;
  clienteNomeArquivo: string;
  dataEmissao: Date | string;
  dataVencimento: Date | string | null;
  valorFaturado: number;
  pesoFaturadoKg: number | null;
  situacaoArquivo: string | null;
  operacaoArquivo: string | null;
  tipo: string;
  statusConciliacao: string;
  clienteId: string | null;
  pedidoId: string | null;
  vendedorId: string | null;
  frigorificoId: string;
  frigorificoNome: string;
  clienteNomeCadastro?: string | null;
  pedidoNumero?: string | null;
  pedidoTotalEstimado?: number | null;
}

export interface NotaComissaoRealizadaItem {
  id: string;
  importacaoId: string;
  titulo: string;
  numeroNota: string;
  parcela: string | null;
  dataEmissao: string;
  dataVencimento: string | null;
  clienteNome: string;
  frigorificoNome: string;
  situacaoArquivo: string | null;
  tipo: TipoNotaFaturada;
  statusConciliacao: string;
  pedidoId: string | null;
  pedidoNumero: string | null;
  pedidoTotalEstimado: number | null;
  valorFaturado: number;
  valorComissao: number;
}

export interface ComissaoRealizadaVendedor {
  vendedorId: string;
  vendedorNome: string;
  vendedorTelefone: string | null;
  vendedorAtivo: boolean;
  percentualComissao: number;
  qtdTitulos: number;
  qtdDevolucoes: number;
  totalVendasBruto: number;
  totalDevolucoes: number;
  totalFaturadoLiquido: number;
  valorComissao: number;
  somaComissoesLinhas: number;
  diferencaArredondamento: number;
  notas: NotaComissaoRealizadaItem[];
}

export interface ResumoImportacaoMes {
  id: string;
  anoMes: string;
  frigorificoId: string;
  frigorificoNome: string;
  formatoOrigem: string;
  arquivoNome: string;
  status: string;
  periodoInicioStr: string | null;
  periodoFimStr: string | null;
  totalArquivoInformado: number | null;
  qtdTitulosArquivo: number | null;
  qtdTitulosTotal: number;
  qtdNormais: number;
  qtdDevolucoes: number;
  qtdIgnoradas: number;
  qtdPendentes: number;
  totalFaturadoLiquido: number;
  createdAt: string;
}

export interface RelatorioComissoesRealizadoMensal {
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
  importacoes: ResumoImportacaoMes[];
  totais: {
    totalFaturadoLiquido: number;
    totalVendasBruto: number;
    totalDevolucoes: number;
    totalComissoes: number;
    totalTitulos: number;
    totalDevolucoesQtd: number;
    totalIgnoradasQtd: number;
    qtdPendentes: number;
    valorPendente: number;
    qtdVendedoresComVendas: number;
    qtdVendedoresAtivos: number;
  };
  vendedores: ComissaoRealizadaVendedor[];
}

const SUFIXOS_JURIDICOS_REGEX =
  /\b(ltda|me|epp|eireli|s\s*a|sa|cia|em\s+recup(?:eracao(?:\s+judicial)?)?)\b/g;

const ABREVIACOES_COMERCIAIS: Array<[RegExp, string]> = [
  [/\bind\b/g, "industria"],
  [/\bdistrib\b/g, "distribuidora"],
  [/\bdist\b/g, "distribuidora"],
  [/\bcoml\b/g, "comercial"],
  [/\bcom\b/g, "comercial"],
  [/\balim\b/g, "alimentos"],
  [/\bprod\b/g, "produtos"],
  [/\bsupermerc\b/g, "supermercado"],
  [/\bmerc\b/g, "mercado"],
];

/**
 * Normaliza nome/razão social para comparação resiliente entre o relatório do frigorífico e o cadastro.
 */
export function normalizarNomeClienteParaMatch(nome: string | null | undefined): string {
  if (!nome) return "";
  let s = nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[&/.,\-_()]/g, " ")
    .replace(SUFIXOS_JURIDICOS_REGEX, " ")
    .replace(/\s+/g, " ")
    .trim();

  for (const [pat, rep] of ABREVIACOES_COMERCIAIS) {
    s = s.replace(pat, rep);
  }

  return s.replace(/\s+/g, " ").trim();
}

/**
 * Forma compactada sem espaços para casar diferenças como "MINIMERCADO GURI" vs "MINI MERCADO GURI".
 */
export function compactarNomeCliente(nome: string | null | undefined): string {
  return normalizarNomeClienteParaMatch(nome).replace(/\s+/g, "");
}

/**
 * Calcula comissão preservando sinal (negativo para devoluções/ADE).
 */
export function calcularValorComissaoAssinado(
  valor: number,
  percentual: number
): number {
  const dec = new Decimal(valor || 0);
  if (dec.isZero()) return 0;
  const absCom = calcularValorComissao(dec.abs().toNumber(), percentual);
  return dec.isNegative() ? -absCom : absCom;
}

function diffDaysYmd(ymdA: string, ymdB: string): number {
  const [ya, ma, da] = ymdA.split("-").map(Number);
  const [yb, mb, db] = ymdB.split("-").map(Number);
  const msA = Date.UTC(ya, ma - 1, da, 12, 0, 0);
  const msB = Date.UTC(yb, mb - 1, db, 12, 0, 0);
  return Math.round((msA - msB) / 86400000);
}

/**
 * Executa o motor de de-para automático em um conjunto de linhas extraídas de PDF/Excel.
 */
export function conciliarLinhasFaturamento(params: {
  linhas: LinhaFaturamentoExtraida[];
  clientes: ClienteCandidatoMatch[];
  aliases: AliasClienteFrigorificoInput[];
  pedidos: PedidoCandidatoMatch[];
}): LinhaConciliadaResultado[] {
  const { linhas, clientes, aliases, pedidos } = params;

  // 1. Indexar aliases por código externo
  const aliasMap = new Map<string, AliasClienteFrigorificoInput>();
  for (const a of aliases) {
    const k = a.codigoExterno.trim();
    if (k) aliasMap.set(k, a);
  }

  // 2. Indexar clientes por CNPJ, nome normalizado e nome compactado
  const clientePorId = new Map<string, ClienteCandidatoMatch>();
  const clientePorCnpj = new Map<string, ClienteCandidatoMatch>();
  const clientesPorNome = new Map<string, ClienteCandidatoMatch[]>();
  const clientesPorCompacto = new Map<string, ClienteCandidatoMatch[]>();
  const clientesPreComp = clientes.map((c) => {
    const razaoNorm = normalizarNomeClienteParaMatch(c.razaoSocialOuNome);
    const razaoComp = razaoNorm.replace(/\s+/g, "");
    const fantNorm = normalizarNomeClienteParaMatch(c.nomeFantasia);
    const fantComp = fantNorm.replace(/\s+/g, "");
    return { cliente: c, razaoNorm, razaoComp, fantNorm, fantComp };
  });

  const pushMap = (
    map: Map<string, ClienteCandidatoMatch[]>,
    key: string,
    c: ClienteCandidatoMatch
  ) => {
    if (!key) return;
    const arr = map.get(key);
    if (arr) {
      if (!arr.some((x) => x.id === c.id)) arr.push(c);
    } else {
      map.set(key, [c]);
    }
  };

  for (const item of clientesPreComp) {
    clientePorId.set(item.cliente.id, item.cliente);
    if (item.cliente.cnpjNormalized) {
      clientePorCnpj.set(item.cliente.cnpjNormalized, item.cliente);
    }
    pushMap(clientesPorNome, item.razaoNorm, item.cliente);
    pushMap(clientesPorCompacto, item.razaoComp, item.cliente);
    if (item.fantNorm) pushMap(clientesPorNome, item.fantNorm, item.cliente);
    if (item.fantComp) pushMap(clientesPorCompacto, item.fantComp, item.cliente);
  }

  // 3. Indexar pedidos por clienteId
  const pedidosPorCliente = new Map<
    string,
    Array<PedidoCandidatoMatch & { refYmd: string }>
  >();
  for (const p of pedidos) {
    const refYmd = toYmdString(p.dataEmbarque ?? p.dataConfirmacao);
    if (!refYmd) continue;
    const arr = pedidosPorCliente.get(p.clienteId) || [];
    arr.push({ ...p, refYmd });
    pedidosPorCliente.set(p.clienteId, arr);
  }

  // 4. Somar valores das parcelas por numeroNota para comparar com totalEstimado do pedido
  const totalPorNota = new Map<string, Decimal>();
  for (const l of linhas) {
    if (l.tipoSugerido === "IGNORADA") continue;
    const chaveNota = `${l.codigoClienteExterno || ""}|${l.numeroNota}|${l.dataEmissaoYmd}`;
    totalPorNota.set(
      chaveNota,
      (totalPorNota.get(chaveNota) || new Decimal(0)).plus(l.valorFaturado)
    );
  }

  // Mantém o vínculo escolhido para uma NF parcelada (para aplicar o mesmo pedido nas parcelas -1 e -2)
  const pedidoPorNotaChave = new Map<string, PedidoCandidatoMatch>();
  const pedidosJaUsados = new Set<string>();

  const buscarClientesPorLinha = (
    linha: LinhaFaturamentoExtraida
  ): ClienteCandidatoMatch[] => {
    // a) CNPJ exato
    if (linha.clienteCnpjArquivo) {
      const cnpjNorm = normalizeCnpj(linha.clienteCnpjArquivo);
      if (cnpjNorm && clientePorCnpj.has(cnpjNorm)) {
        return [clientePorCnpj.get(cnpjNorm)!];
      }
    }

    // b) Nome normalizado exato
    const nomeNorm = normalizarNomeClienteParaMatch(linha.clienteNomeArquivo);
    if (nomeNorm && clientesPorNome.has(nomeNorm)) {
      return clientesPorNome.get(nomeNorm)!;
    }

    // c) Nome compactado sem espaços exato (ex: MINIMERCADO GURI <-> MINI MERCADO GURI)
    const nomeComp = compactarNomeCliente(linha.clienteNomeArquivo);
    if (nomeComp && clientesPorCompacto.has(nomeComp)) {
      return clientesPorCompacto.get(nomeComp)!;
    }

    // d) Prefixo seguro para nomes truncados pelo ERP (ex: >= 14 caracteres compactos)
    if (nomeComp.length >= 14) {
      const matchesPrefixo: ClienteCandidatoMatch[] = [];
      for (const item of clientesPreComp) {
        if (
          (item.razaoComp.length >= 14 &&
            (item.razaoComp.startsWith(nomeComp) ||
              nomeComp.startsWith(item.razaoComp))) ||
          (item.fantComp.length >= 14 &&
            (item.fantComp.startsWith(nomeComp) ||
              nomeComp.startsWith(item.fantComp)))
        ) {
          matchesPrefixo.push(item.cliente);
        }
      }
      if (matchesPrefixo.length > 0) {
        return matchesPrefixo;
      }
    }

    return [];
  };

  const buscarMelhorPedido = (
    candidatosCliente: ClienteCandidatoMatch[],
    linha: LinhaFaturamentoExtraida,
    chaveNota: string
  ): PedidoCandidatoMatch | null => {
    if (linha.tipoSugerido !== "NORMAL") return null;

    // Se outra parcela da mesma NF já casou com um pedido, reutiliza o mesmo pedido!
    if (pedidoPorNotaChave.has(chaveNota)) {
      return pedidoPorNotaChave.get(chaveNota)!;
    }

    const valorNotaTotal = (
      totalPorNota.get(chaveNota) || new Decimal(linha.valorFaturado)
    )
      .abs()
      .toNumber();

    let melhor: { pedido: PedidoCandidatoMatch; score: number } | null = null;

    for (const cli of candidatosCliente) {
      const peds = pedidosPorCliente.get(cli.id);
      if (!peds) continue;

      for (const ped of peds) {
        if (pedidosJaUsados.has(ped.id)) continue;

        // Data de emissão da NF geralmente ocorre entre -2 e +12 dias após o embarque/confirmação
        const deltaDias = diffDaysYmd(linha.dataEmissaoYmd, ped.refYmd);
        if (deltaDias < -5 || deltaDias > 14) continue;

        const diffValorRel =
          ped.totalEstimado > 0
            ? Math.abs(valorNotaTotal - ped.totalEstimado) / ped.totalEstimado
            : 1;

        // Se a diferença de valor passar de 60%, evita falso casamento entre pedidos totalmente distintos
        if (diffValorRel > 0.6) continue;

        // Score menor é melhor (prioriza proximidade de data + valor)
        const score = Math.abs(deltaDias) * 2 + diffValorRel * 25;
        if (!melhor || score < melhor.score) {
          melhor = { pedido: ped, score };
        }
      }
    }

    if (melhor) {
      pedidoPorNotaChave.set(chaveNota, melhor.pedido);
      pedidosJaUsados.add(melhor.pedido.id);
      return melhor.pedido;
    }
    return null;
  };

  return linhas.map((linha) => {
    const chaveNota = `${linha.codigoClienteExterno || ""}|${linha.numeroNota}|${linha.dataEmissaoYmd}`;
    const tipo = linha.tipoSugerido;

    // 1. Tenta alias aprendido por código externo do cliente no frigorífico
    const codExt = linha.codigoClienteExterno?.trim() || "";
    const alias = codExt ? aliasMap.get(codExt) : undefined;
    if (alias && (alias.vendedorId || alias.clienteId)) {
      const cliAlias = alias.clienteId ? clientePorId.get(alias.clienteId) : undefined;
      const pedidoMatch = cliAlias
        ? buscarMelhorPedido([cliAlias], linha, chaveNota)
        : null;

      if (pedidoMatch) {
        return {
          ...linha,
          tipo,
          statusConciliacao: "AUTOMATICO_PEDIDO",
          clienteId: pedidoMatch.clienteId,
          pedidoId: pedidoMatch.id,
          vendedorId: pedidoMatch.vendedorId || alias.vendedorId,
        };
      }

      const vendResolvido = alias.vendedorId || cliAlias?.vendedorId || null;
      return {
        ...linha,
        tipo,
        statusConciliacao: vendResolvido ? "AUTOMATICO_ALIAS" : "PENDENTE",
        clienteId: alias.clienteId,
        pedidoId: null,
        vendedorId: vendResolvido,
      };
    }

    // 2. Tenta match no cadastro de clientes (CNPJ -> Nome exato -> Compactado -> Prefixo)
    const candidatos = buscarClientesPorLinha(linha);
    if (candidatos.length > 0) {
      const pedidoMatch = buscarMelhorPedido(candidatos, linha, chaveNota);
      if (pedidoMatch) {
        return {
          ...linha,
          tipo,
          statusConciliacao: "AUTOMATICO_PEDIDO",
          clienteId: pedidoMatch.clienteId,
          pedidoId: pedidoMatch.id,
          vendedorId: pedidoMatch.vendedorId,
        };
      }

      // Verifica se todos os candidatos com vendedor pertencem ao mesmo vendedor único
      const vendedoresDistintos = new Set(
        candidatos.map((c) => c.vendedorId).filter((v): v is string => Boolean(v))
      );
      if (vendedoresDistintos.size === 1) {
        const vendedorUnico = Array.from(vendedoresDistintos)[0];
        const clienteUnico = candidatos.length === 1 ? candidatos[0].id : null;
        return {
          ...linha,
          tipo,
          statusConciliacao: "AUTOMATICO_CLIENTE",
          clienteId: clienteUnico,
          pedidoId: null,
          vendedorId: vendedorUnico,
        };
      }

      // Encontrou cliente(s), mas há vendedores divergentes ou nenhum vendedor associado
      return {
        ...linha,
        tipo,
        statusConciliacao: "PENDENTE",
        clienteId: candidatos.length === 1 ? candidatos[0].id : null,
        pedidoId: null,
        vendedorId: null,
      };
    }

    // 3. Não encontrado -> Pendente para revisão manual
    return {
      ...linha,
      tipo,
      statusConciliacao: "PENDENTE",
      clienteId: null,
      pedidoId: null,
      vendedorId: null,
    };
  });
}

/**
 * Compila o relatório mensal de comissões realizadas a partir das notas faturadas importadas.
 */
export function compilarComissoesRealizadas(params: {
  anoMes: string;
  vendedores: VendedorComissaoInput[];
  notas: NotaFaturadaParaComissao[];
  importacoes: ResumoImportacaoMes[];
  frigorificoSelecionado?: { id: string; nomeFantasia: string } | null;
  frigorificosDisponiveis?: FrigorificoComissaoFiltro[];
}): RelatorioComissoesRealizadoMensal {
  const range = getMonthRangeSaoPaulo(params.anoMes);
  const filtroFrigId = params.frigorificoSelecionado?.id || null;

  const mapaVendedores = new Map<
    string,
    {
      info: VendedorComissaoInput;
      notas: NotaFaturadaParaComissao[];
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
      notas: [],
    });
  }

  let qtdPendentes = 0;
  let valorPendenteDec = new Decimal(0);
  let totalIgnoradasQtd = 0;

  for (const nota of params.notas) {
    if (filtroFrigId && nota.frigorificoId !== filtroFrigId) continue;

    if (nota.tipo === "IGNORADA") {
      totalIgnoradasQtd += 1;
      continue;
    }

    if (!nota.vendedorId || !mapaVendedores.has(nota.vendedorId)) {
      qtdPendentes += 1;
      valorPendenteDec = valorPendenteDec.plus(nota.valorFaturado || 0);
      continue;
    }

    mapaVendedores.get(nota.vendedorId)!.notas.push(nota);
  }

  const vendedoresCompilados: ComissaoRealizadaVendedor[] = [];
  let totalFaturadoLiquidoMes = new Decimal(0);
  let totalVendasBrutoMes = new Decimal(0);
  let totalDevolucoesMes = new Decimal(0);
  let totalComissoesMes = new Decimal(0);
  let totalTitulosMes = 0;
  let totalDevolucoesQtdMes = 0;
  let qtdVendedoresComVendas = 0;
  let qtdVendedoresAtivos = 0;

  for (const { info, notas } of mapaVendedores.values()) {
    if (info.ativo) {
      qtdVendedoresAtivos += 1;
    }
    if (!info.ativo && notas.length === 0) {
      continue;
    }

    const taxa =
      normalizarPercentualComissao(info.percentualComissao) ??
      DEFAULT_COMISSAO_PERCENTUAL;

    const notasOrdenadas = [...notas].sort((a, b) => {
      const msA = new Date(a.dataEmissao).getTime();
      const msB = new Date(b.dataEmissao).getTime();
      if (msA !== msB) return msA - msB;
      return a.ordemLinha - b.ordemLinha;
    });

    let brutoDec = new Decimal(0);
    let devDec = new Decimal(0);
    let somaLinhasComDec = new Decimal(0);
    let qtdDevolucoes = 0;

    const itens: NotaComissaoRealizadaItem[] = notasOrdenadas.map((n) => {
      const tipo: TipoNotaFaturada =
        n.tipo === "DEVOLUCAO" ? "DEVOLUCAO" : "NORMAL";
      let valorDec = new Decimal(n.valorFaturado || 0).toDecimalPlaces(2);
      if (tipo === "DEVOLUCAO" && valorDec.gt(0)) {
        valorDec = valorDec.negated();
      }

      if (tipo === "DEVOLUCAO") {
        qtdDevolucoes += 1;
        devDec = devDec.plus(valorDec);
      } else {
        brutoDec = brutoDec.plus(valorDec);
      }

      const comissaoLinha = calcularValorComissaoAssinado(
        valorDec.toNumber(),
        taxa
      );
      somaLinhasComDec = somaLinhasComDec.plus(comissaoLinha);

      return {
        id: n.id,
        importacaoId: n.importacaoId,
        titulo: n.titulo,
        numeroNota: n.numeroNota,
        parcela: n.parcela,
        dataEmissao:
          typeof n.dataEmissao === "string"
            ? n.dataEmissao
            : n.dataEmissao.toISOString(),
        dataVencimento: n.dataVencimento
          ? typeof n.dataVencimento === "string"
            ? n.dataVencimento
            : n.dataVencimento.toISOString()
          : null,
        clienteNome: n.clienteNomeCadastro || n.clienteNomeArquivo,
        frigorificoNome: n.frigorificoNome,
        situacaoArquivo: n.situacaoArquivo,
        tipo,
        statusConciliacao: n.statusConciliacao,
        pedidoId: n.pedidoId,
        pedidoNumero: n.pedidoNumero ?? null,
        pedidoTotalEstimado: n.pedidoTotalEstimado ?? null,
        valorFaturado: valorDec.toNumber(),
        valorComissao: comissaoLinha,
      };
    });

    const liquidoDec = brutoDec.plus(devDec).toDecimalPlaces(2);
    const totalBrutoNum = brutoDec.toDecimalPlaces(2).toNumber();
    const totalDevNum = devDec.toDecimalPlaces(2).toNumber();
    const totalLiqNum = liquidoDec.toNumber();
    const valorComissaoNum = calcularValorComissao(totalLiqNum, taxa);
    const somaLinhasNum = somaLinhasComDec.toDecimalPlaces(2).toNumber();
    const diferencaArredondamento = new Decimal(valorComissaoNum)
      .minus(somaLinhasNum)
      .toDecimalPlaces(2)
      .toNumber();

    if (itens.length > 0) {
      qtdVendedoresComVendas += 1;
      totalTitulosMes += itens.length;
      totalDevolucoesQtdMes += qtdDevolucoes;
      totalVendasBrutoMes = totalVendasBrutoMes.plus(totalBrutoNum);
      totalDevolucoesMes = totalDevolucoesMes.plus(totalDevNum);
      totalFaturadoLiquidoMes = totalFaturadoLiquidoMes.plus(totalLiqNum);
      totalComissoesMes = totalComissoesMes.plus(valorComissaoNum);
    }

    vendedoresCompilados.push({
      vendedorId: info.id,
      vendedorNome: info.nome,
      vendedorTelefone: info.telefone,
      vendedorAtivo: info.ativo,
      percentualComissao: taxa,
      qtdTitulos: itens.length,
      qtdDevolucoes,
      totalVendasBruto: totalBrutoNum,
      totalDevolucoes: totalDevNum,
      totalFaturadoLiquido: totalLiqNum,
      valorComissao: valorComissaoNum,
      somaComissoesLinhas: somaLinhasNum,
      diferencaArredondamento,
      notas: itens,
    });
  }

  vendedoresCompilados.sort((a, b) => {
    const temA = a.qtdTitulos > 0 ? 1 : 0;
    const temB = b.qtdTitulos > 0 ? 1 : 0;
    if (temA !== temB) return temB - temA;
    if (b.totalFaturadoLiquido !== a.totalFaturadoLiquido) {
      return b.totalFaturadoLiquido - a.totalFaturadoLiquido;
    }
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
    importacoes: params.importacoes,
    totais: {
      totalFaturadoLiquido: totalFaturadoLiquidoMes.toDecimalPlaces(2).toNumber(),
      totalVendasBruto: totalVendasBrutoMes.toDecimalPlaces(2).toNumber(),
      totalDevolucoes: totalDevolucoesMes.toDecimalPlaces(2).toNumber(),
      totalComissoes: totalComissoesMes.toDecimalPlaces(2).toNumber(),
      totalTitulos: totalTitulosMes,
      totalDevolucoesQtd: totalDevolucoesQtdMes,
      totalIgnoradasQtd: totalIgnoradasQtd,
      qtdPendentes,
      valorPendente: valorPendenteDec.toDecimalPlaces(2).toNumber(),
      qtdVendedoresComVendas,
      qtdVendedoresAtivos,
    },
    vendedores: vendedoresCompilados,
  };
}
