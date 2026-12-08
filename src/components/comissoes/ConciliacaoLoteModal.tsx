"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  Search,
  RefreshCw,
  X,
  Link2,
  Sparkles,
  Check,
} from "lucide-react";
import { formatCurrency } from "@/lib/money.ts";
import { formatDateSaoPauloBr } from "@/lib/date-utils.ts";

interface NotaItemDetalhe {
  id: string;
  ordemLinha: number;
  titulo: string;
  numeroNota: string;
  parcela: string | null;
  codigoClienteExterno: string | null;
  clienteNomeArquivo: string;
  dataEmissao: string;
  dataVencimento: string | null;
  valorFaturado: number;
  situacaoArquivo: string | null;
  operacaoArquivo: string | null;
  tipo: "NORMAL" | "DEVOLUCAO" | "IGNORADA";
  statusConciliacao: string;
  clienteId: string | null;
  pedidoId: string | null;
  vendedorId: string | null;
  vendedor: {
    id: string;
    nome: string;
    ativo: boolean;
    percentualComissao: number;
  } | null;
  cliente: {
    id: string;
    razaoSocialOuNome: string;
    nomeFantasia: string | null;
  } | null;
  pedido: {
    id: string;
    numero: string;
    totalEstimado: number;
  } | null;
}

interface PedidoCandidato {
  id: string;
  numero: string;
  totalEstimado: number;
  dataConfirmacao: string | null;
  dataEmbarque: string | null;
  clienteId: string;
  vendedorId: string;
  cliente: {
    razaoSocialOuNome: string;
    nomeFantasia: string | null;
  };
  vendedor: {
    nome: string;
  };
}

interface VendedorOption {
  id: string;
  nome: string;
  ativo: boolean;
  percentualComissao: number;
}

interface LoteDetalheResponse {
  importacao: {
    id: string;
    anoMes: string;
    arquivoNome: string;
    status: string;
    frigorifico: { id: string; nomeFantasia: string };
    itens: NotaItemDetalhe[];
  };
  vendedores: VendedorOption[];
  pedidosCandidatos: PedidoCandidato[];
}

interface ConciliacaoLoteModalProps {
  importacaoId: string | null;
  onClose: () => void;
  onAtualizado: () => void;
}

type FiltroStatusTab = "TODOS" | "PENDENTES" | "CONCILIADOS" | "DEVOLUCOES" | "IGNORADAS";

export function ConciliacaoLoteModal({
  importacaoId,
  onClose,
  onAtualizado,
}: ConciliacaoLoteModalProps) {
  const [dados, setDados] = useState<LoteDetalheResponse | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [salvandoItemId, setSalvandoItemId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [filtroTab, setFiltroTab] = useState<FiltroStatusTab>("TODOS");
  const [busca, setBusca] = useState("");
  const [propagarMesmoCodigo, setPropagarMesmoCodigo] = useState(true);

  const loading = Boolean(importacaoId) && dados?.importacao.id !== importacaoId && !erro;

  const recarregarLote = useCallback(() => {
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!importacaoId) return;
    let cancelado = false;

    async function buscar() {
      try {
        const res = await fetch(`/api/faturamento/importacoes/${importacaoId}`, {
          cache: "no-store",
        });
        if (cancelado) return;
        const json = await res.json();
        if (cancelado) return;
        if (!res.ok) {
          throw new Error(json.error || "Erro ao carregar lote de conciliação.");
        }
        setDados(json);
        setErro(null);
      } catch (err) {
        if (cancelado) return;
        setErro((err as Error).message);
      }
    }

    buscar();
    return () => {
      cancelado = true;
    };
  }, [importacaoId, reloadTick]);

  const contagens = useMemo(() => {
    const itens = dados?.importacao.itens || [];
    let pendentes = 0;
    let conciliados = 0;
    let devolucoes = 0;
    let ignoradas = 0;

    for (const it of itens) {
      if (it.tipo === "IGNORADA") {
        ignoradas += 1;
        continue;
      }
      if (it.tipo === "DEVOLUCAO") devolucoes += 1;
      if (!it.vendedorId) pendentes += 1;
      else conciliados += 1;
    }

    return {
      total: itens.length,
      ativos: itens.length - ignoradas,
      pendentes,
      conciliados,
      devolucoes,
      ignoradas,
    };
  }, [dados]);

  const itensFiltrados = useMemo(() => {
    const itens = dados?.importacao.itens || [];
    const termo = busca.trim().toLowerCase();

    return itens.filter((it) => {
      if (filtroTab === "PENDENTES" && (it.tipo === "IGNORADA" || Boolean(it.vendedorId))) {
        return false;
      }
      if (filtroTab === "CONCILIADOS" && (it.tipo === "IGNORADA" || !it.vendedorId)) {
        return false;
      }
      if (filtroTab === "DEVOLUCOES" && it.tipo !== "DEVOLUCAO") {
        return false;
      }
      if (filtroTab === "IGNORADAS" && it.tipo !== "IGNORADA") {
        return false;
      }

      if (termo) {
        const alvo = [
          it.titulo,
          it.numeroNota,
          it.codigoClienteExterno || "",
          it.clienteNomeArquivo,
          it.vendedor?.nome || "",
          it.pedido?.numero || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!alvo.includes(termo)) return false;
      }
      return true;
    });
  }, [dados, filtroTab, busca]);

  if (!importacaoId) return null;

  const atualizarItem = async (
    itemId: string,
    payload: {
      vendedorId?: string | null;
      pedidoId?: string | null;
      tipo?: "NORMAL" | "DEVOLUCAO" | "IGNORADA";
    }
  ) => {
    setSalvandoItemId(itemId);
    setErro(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/faturamento/itens/${itemId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          propagarMesmaNota: true,
          propagarMesmoCodigo,
          memorizarAlias: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Erro ao salvar alteração.");
      }

      recarregarLote();
      onAtualizado();
      if (json.qtdPropagadas > 0) {
        setFeedback(
          `Salvo e aplicado também a mais ${json.qtdPropagadas} título(s) do mesmo cliente/NF (memorizado para próximos meses).`
        );
      } else if (payload.vendedorId) {
        setFeedback("Vendedor atualizado e memorizado para futuras importações.");
      }
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setSalvandoItemId(null);
    }
  };

  const renderBadgeOrigem = (item: NotaItemDetalhe) => {
    if (item.tipo === "IGNORADA") {
      return (
        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-600">
          Ignorada
        </span>
      );
    }
    if (!item.vendedorId) {
      return (
        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300">
          Pendente
        </span>
      );
    }
    switch (item.statusConciliacao) {
      case "AUTOMATICO_PEDIDO":
        return (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
            Auto • Pedido
          </span>
        );
      case "AUTOMATICO_ALIAS":
        return (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
            Auto • Memória
          </span>
        );
      case "AUTOMATICO_CLIENTE":
        return (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200">
            Auto • Cliente
          </span>
        );
      default:
        return (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
            Manual
          </span>
        );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Mesa de Conferência e De-Para"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-7xl w-full h-[92vh] flex flex-col overflow-hidden">
        {/* Cabeçalho */}
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-slate-900">
                Conferência e De-Para &bull;{" "}
                {dados?.importacao.frigorifico.nomeFantasia || "Carregando..."}
              </h2>
              {dados && (
                <span
                  className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                    contagens.pendentes === 0
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-amber-50 text-amber-800 border-amber-300"
                  }`}
                >
                  {contagens.pendentes === 0
                    ? `100% conciliado (${contagens.conciliados}/${contagens.ativos})`
                    : `${contagens.pendentes} pendente(s) de ${contagens.ativos}`}
                </span>
              )}
            </div>
            {dados && (
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                Arquivo: <span className="font-mono">{dados.importacao.arquivoNome}</span>{" "}
                &bull; Competência {dados.importacao.anoMes}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs px-4 py-2 rounded-xl shadow-xs transition cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Concluir e Ver Relatório</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              title="Fechar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Barra de filtros e propagação */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "TODOS", label: `Todos (${contagens.total})` },
                  { id: "PENDENTES", label: `Pendentes (${contagens.pendentes})` },
                  { id: "CONCILIADOS", label: `Conciliados (${contagens.conciliados})` },
                  { id: "DEVOLUCOES", label: `Devoluções (${contagens.devolucoes})` },
                  { id: "IGNORADAS", label: `Ignoradas (${contagens.ignoradas})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFiltroTab(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                    filtroTab === tab.id
                      ? "bg-blue-600 text-white border-blue-600"
                      : tab.id === "PENDENTES" && contagens.pendentes > 0
                      ? "bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100"
                      : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 min-w-[230px]">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                placeholder="Buscar cliente, NF, Cli./For..."
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                className="w-full text-xs bg-transparent focus:outline-hidden"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={propagarMesmoCodigo}
                onChange={(e) => setPropagarMesmoCodigo(e.target.checked)}
                className="rounded-sm"
              />
              <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
              <span>
                Ao definir o vendedor, aplicar também a todas as notas do mesmo{" "}
                <strong>Cli./For.</strong> e memorizar para próximos meses
              </span>
            </label>

            {feedback && (
              <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                <Check className="w-3.5 h-3.5" />
                {feedback}
              </span>
            )}
          </div>
        </div>

        {erro && (
          <div className="mx-5 mt-3 bg-red-50 border border-red-200 text-red-700 px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{erro}</span>
          </div>
        )}

        {/* Tabela principal de de-para */}
        <div className="flex-1 overflow-auto">
          {loading && !dados ? (
            <div className="p-16 flex flex-col items-center justify-center gap-2 text-slate-500 text-sm">
              <RefreshCw className="w-5 h-5 animate-spin text-blue-600" />
              <span>Carregando títulos do lote...</span>
            </div>
          ) : itensFiltrados.length === 0 ? (
            <div className="p-12 text-center text-slate-500 text-sm">
              Nenhum título encontrado neste filtro.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-[10px] font-bold text-slate-600 uppercase tracking-wider">
                <tr>
                  <th className="py-2.5 px-3">Emissão</th>
                  <th className="py-2.5 px-3">Título / NF</th>
                  <th className="py-2.5 px-3">Cliente (Arquivo)</th>
                  <th className="py-2.5 px-3 text-right">Valor NF</th>
                  <th className="py-2.5 px-3">Tipo</th>
                  <th className="py-2.5 px-3">Pedido Vinculado (Opcional)</th>
                  <th className="py-2.5 px-3">Vendedor Responsável</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {itensFiltrados.map((it) => {
                  const isDev = it.tipo === "DEVOLUCAO";
                  const isIgn = it.tipo === "IGNORADA";
                  const isPend = !isIgn && !it.vendedorId;
                  const salvando = salvandoItemId === it.id;

                  // Pedidos sugeridos: prioriza do mesmo clienteId no topo
                  const pedidosOrdenados = dados
                    ? [...dados.pedidosCandidatos].sort((a, b) => {
                        const sameA = it.clienteId && a.clienteId === it.clienteId ? 1 : 0;
                        const sameB = it.clienteId && b.clienteId === it.clienteId ? 1 : 0;
                        return sameB - sameA;
                      })
                    : [];

                  return (
                    <tr
                      key={it.id}
                      className={
                        isIgn
                          ? "bg-slate-50/70 text-slate-400"
                          : isDev
                          ? "bg-red-50/50"
                          : isPend
                          ? "bg-amber-50/60"
                          : "hover:bg-slate-50/70"
                      }
                    >
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div>{formatDateSaoPauloBr(it.dataEmissao)}</div>
                        {it.situacaoArquivo && (
                          <div className="text-[10px] text-slate-400">
                            {it.situacaoArquivo}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-800">
                          {it.titulo}
                        </div>
                        <div className="mt-0.5">{renderBadgeOrigem(it)}</div>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-800 leading-snug">
                          {it.clienteNomeArquivo}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-2">
                          {it.codigoClienteExterno && (
                            <span className="font-mono">
                              Cli./For.: {it.codigoClienteExterno}
                            </span>
                          )}
                          {it.cliente && (
                            <span className="text-emerald-700 font-medium">
                              &bull; Cadastro: {it.cliente.nomeFantasia || it.cliente.razaoSocialOuNome}
                            </span>
                          )}
                        </div>
                      </td>

                      <td
                        className={`py-2.5 px-3 text-right font-bold whitespace-nowrap ${
                          isDev
                            ? "text-red-700"
                            : isIgn
                            ? "text-slate-400 line-through"
                            : "text-slate-900"
                        }`}
                      >
                        {formatCurrency(it.valorFaturado)}
                      </td>

                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <select
                          value={it.tipo}
                          disabled={salvando}
                          onChange={(e) =>
                            atualizarItem(it.id, {
                              tipo: e.target.value as "NORMAL" | "DEVOLUCAO" | "IGNORADA",
                            })
                          }
                          className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-700 cursor-pointer"
                        >
                          <option value="NORMAL">Normal</option>
                          <option value="DEVOLUCAO">Devolução (-)</option>
                          <option value="IGNORADA">Ignorada</option>
                        </select>
                      </td>

                      <td className="py-2.5 px-3 min-w-[200px]">
                        <div className="flex items-center gap-1">
                          <Link2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <select
                            value={it.pedidoId || ""}
                            disabled={salvando || isIgn}
                            onChange={(e) =>
                              atualizarItem(it.id, {
                                pedidoId: e.target.value || null,
                              })
                            }
                            className="w-full max-w-[220px] bg-white border border-slate-300 rounded-lg px-2 py-1 text-[11px] text-slate-700 cursor-pointer disabled:opacity-50"
                          >
                            <option value="">— Sem vínculo —</option>
                            {pedidosOrdenados.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.numero} • {formatCurrency(p.totalEstimado)} •{" "}
                                {(p.cliente.nomeFantasia || p.cliente.razaoSocialOuNome).slice(0, 22)}
                              </option>
                            ))}
                          </select>
                        </div>
                        {it.pedido && (
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            Est.: {formatCurrency(it.pedido.totalEstimado)} (diff{" "}
                            {formatCurrency(it.valorFaturado - it.pedido.totalEstimado)})
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 min-w-[210px]">
                        <select
                          value={it.vendedorId || ""}
                          disabled={salvando || isIgn}
                          onChange={(e) =>
                            atualizarItem(it.id, {
                              vendedorId: e.target.value || null,
                            })
                          }
                          className={`w-full rounded-lg px-2.5 py-1.5 text-xs font-semibold border cursor-pointer disabled:opacity-50 ${
                            isPend
                              ? "bg-amber-50 border-amber-400 text-amber-900 ring-1 ring-amber-300"
                              : "bg-white border-slate-300 text-slate-800"
                          }`}
                        >
                          <option value="">— Selecionar vendedor —</option>
                          {(dados?.vendedores || []).map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.nome}
                              {!v.ativo ? " (Inativo)" : ""}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
