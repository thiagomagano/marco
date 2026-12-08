"use client";

import { useState, useEffect, useCallback, useMemo, Fragment } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BadgeDollarSign,
  TrendingUp,
  FileCheck,
  Users,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Search,
  FileText,
  Download,
  RefreshCw,
  AlertCircle,
  ExternalLink,
  Settings,
  Calendar,
  Building2,
  X,
} from "lucide-react";
import { formatCurrency, formatQuantity } from "@/lib/money.ts";
import {
  formatDateSaoPauloBr,
  formatYmdBr,
  getCurrentYearMonthSaoPaulo,
  shiftYearMonth,
  isValidYearMonth,
} from "@/lib/date-utils.ts";
import {
  type RelatorioComissoesMensal,
  type ComissaoVendedorRelatorio,
  type FrigorificoComissaoFiltro,
  formatPercentualComissao,
  gerarNomeArquivoComissaoPdf,
} from "@/lib/comissoes.ts";
import {
  type ComissaoDocumentoData,
  renderizarPaginasA4ComissaoCanvas,
  gerarArquivoPdfComissao,
  imprimirComissaoEmPapel,
} from "@/lib/comissao-pdf.ts";
import { gerarPdfDeCanvases } from "@/lib/pedido-share.ts";
import { ComissaoPdfModal } from "@/components/comissoes/ComissaoPdfModal.tsx";

export default function ComissoesPage() {
  const router = useRouter();
  const mesAtual = useMemo(() => getCurrentYearMonthSaoPaulo(), []);
  const mesPassado = useMemo(() => shiftYearMonth(mesAtual, -1), [mesAtual]);

  const [anoMes, setAnoMes] = useState<string>(mesAtual);
  const [frigorificoId, setFrigorificoId] = useState<string>("TODOS");
  const [frigorificosLista, setFrigorificosLista] = useState<
    FrigorificoComissaoFiltro[]
  >([]);
  const [reloadTick, setReloadTick] = useState<number>(0);
  const [relatorio, setRelatorio] = useState<RelatorioComissoesMensal | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [erro, setErro] = useState<string | null>(null);

  const [busca, setBusca] = useState<string>("");
  const [ocultarSemVendas, setOcultarSemVendas] = useState<boolean>(false);
  const [expandidos, setExpandidos] = useState<Record<string, boolean>>({});
  const [baixandoDiretoId, setBaixandoDiretoId] = useState<string | null>(null);

  // Estado do modal de PDF
  const [modalAberto, setModalAberto] = useState<boolean>(false);
  const [modalDoc, setModalDoc] = useState<ComissaoDocumentoData | null>(null);
  const [modalLoading, setModalLoading] = useState<boolean>(false);
  const [modalErro, setModalErro] = useState<string | null>(null);
  const [modalPreviewUrls, setModalPreviewUrls] = useState<string[]>([]);
  const [modalPdfBlob, setModalPdfBlob] = useState<Blob | null>(null);

  const selecionarMes = useCallback((novoMes: string) => {
    if (!isValidYearMonth(novoMes)) return;
    setLoading(true);
    setErro(null);
    setAnoMes(novoMes);
  }, []);

  const selecionarFrigorifico = useCallback((novoFrigId: string) => {
    setLoading(true);
    setErro(null);
    setFrigorificoId(novoFrigId || "TODOS");
  }, []);

  const recarregarRelatorio = useCallback(() => {
    setLoading(true);
    setErro(null);
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let cancelado = false;

    async function buscar() {
      try {
        const params = new URLSearchParams({ mes: anoMes });
        if (frigorificoId && frigorificoId !== "TODOS") {
          params.set("frigorificoId", frigorificoId);
        }

        const res = await fetch(`/api/comissoes?${params.toString()}`, {
          cache: "no-store",
        });
        if (cancelado) return;
        if (res.status === 401) {
          router.push("/login");
          return;
        }
        const data = await res.json();
        if (cancelado) return;
        if (!res.ok) {
          throw new Error(data.error || "Não foi possível carregar o relatório de comissões.");
        }
        setRelatorio(data);
        if (Array.isArray(data.frigorificosDisponiveis)) {
          setFrigorificosLista(data.frigorificosDisponiveis);
        }
        setExpandidos({});
        setErro(null);
      } catch (err) {
        if (cancelado) return;
        setErro((err as Error).message);
        setRelatorio(null);
      } finally {
        if (!cancelado) {
          setLoading(false);
        }
      }
    }

    buscar();
    return () => {
      cancelado = true;
    };
  }, [anoMes, frigorificoId, reloadTick, router]);

  const vendedoresFiltrados = useMemo(() => {
    if (!relatorio) return [];
    const termo = busca.trim().toLowerCase();
    return relatorio.vendedores.filter((v) => {
      if (ocultarSemVendas && v.qtdPedidos === 0) return false;
      if (termo && !v.vendedorNome.toLowerCase().includes(termo)) return false;
      return true;
    });
  }, [relatorio, busca, ocultarSemVendas]);

  const toggleExpandido = (vendedorId: string) => {
    setExpandidos((prev) => ({
      ...prev,
      [vendedorId]: !prev[vendedorId],
    }));
  };

  const montarDocumento = (
    vendedor: ComissaoVendedorRelatorio
  ): ComissaoDocumentoData | null => {
    if (!relatorio) return null;
    return {
      anoMes: relatorio.anoMes,
      labelMesAno: relatorio.labelMesAno,
      labelCurto: relatorio.labelCurto,
      inicioStr: relatorio.inicioStr,
      fimStr: relatorio.fimStr,
      dataGeracao: new Date().toISOString(),
      frigorificoNome: relatorio.frigorificoSelecionado?.nomeFantasia ?? null,
      vendedor,
    };
  };

  const abrirModalPdf = async (vendedor: ComissaoVendedorRelatorio) => {
    const doc = montarDocumento(vendedor);
    if (!doc) return;

    setModalDoc(doc);
    setModalAberto(true);
    setModalLoading(true);
    setModalErro(null);
    setModalPreviewUrls([]);
    setModalPdfBlob(null);

    try {
      const pageCanvases = await renderizarPaginasA4ComissaoCanvas(doc);
      const urls = pageCanvases.map((c) => c.toDataURL("image/png"));
      const pdf = gerarPdfDeCanvases(pageCanvases);
      setModalPreviewUrls(urls);
      setModalPdfBlob(pdf);
    } catch (err) {
      setModalErro(
        (err as Error).message || "Erro ao gerar o PDF do relatório de comissão."
      );
    } finally {
      setModalLoading(false);
    }
  };

  const baixarPdfDireto = async (vendedor: ComissaoVendedorRelatorio) => {
    const doc = montarDocumento(vendedor);
    if (!doc) return;

    setBaixandoDiretoId(vendedor.vendedorId);
    try {
      const pdfBlob = await gerarArquivoPdfComissao(doc);
      const nomeArquivo = gerarNomeArquivoComissaoPdf(
        vendedor.vendedorNome,
        doc.anoMes,
        doc.frigorificoNome
      );
      const url = URL.createObjectURL(pdfBlob);
      const link = document.createElement("a");
      link.href = url;
      link.download = nomeArquivo;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 3000);
    } catch (err) {
      setErro(
        (err as Error).message || "Não foi possível gerar o PDF para download."
      );
    } finally {
      setBaixandoDiretoId(null);
    }
  };

  const handleAlterarMes = (novoMes: string) => {
    selecionarMes(novoMes);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Cabeçalho e Seletor de Competência */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <BadgeDollarSign className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                Relatório de Comissões
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Apuração mensal sobre pedidos confirmados &bull; Confira os valores e gere o PDF individual por vendedor
              </p>
            </div>
          </div>
        </div>

        {/* Navegação de Mês */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-xl p-1">
            <button
              type="button"
              onClick={() => selecionarMes(shiftYearMonth(anoMes, -1))}
              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-white rounded-lg transition cursor-pointer"
              title="Mês anterior"
              aria-label="Mês anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="relative flex items-center px-2">
              <Calendar className="w-3.5 h-3.5 text-slate-400 mr-1.5 pointer-events-none" />
              <input
                type="month"
                value={anoMes}
                onChange={(e) => handleAlterarMes(e.target.value)}
                aria-label="Selecionar mês de competência"
                className="bg-transparent text-xs sm:text-sm font-bold text-slate-800 focus:outline-hidden cursor-pointer"
              />
            </div>

            <button
              type="button"
              onClick={() => selecionarMes(shiftYearMonth(anoMes, 1))}
              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-white rounded-lg transition cursor-pointer"
              title="Próximo mês"
              aria-label="Próximo mês"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => selecionarMes(mesPassado)}
            className={`px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
              anoMes === mesPassado
                ? "bg-blue-50 text-blue-700 border-blue-200"
                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
            }`}
          >
            Mês passado
          </button>

          <button
            type="button"
            onClick={() => selecionarMes(mesAtual)}
            className={`px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
              anoMes === mesAtual
                ? "bg-blue-50 text-blue-700 border-blue-200"
                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
            }`}
          >
            Mês atual
          </button>
        </div>
      </div>

      {/* Faixa de competência ativa */}
      {relatorio && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 px-1">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              Competência:{" "}
              <strong className="text-slate-800">{relatorio.labelMesAno}</strong>{" "}
              ({formatYmdBr(relatorio.inicioStr)} a {formatYmdBr(relatorio.fimStr)})
              &bull; Critério: data de confirmação do pedido
            </span>
            {relatorio.frigorificoSelecionado && (
              <span className="inline-flex items-center gap-1.5 bg-blue-50 text-blue-700 border border-blue-200 font-semibold px-2.5 py-0.5 rounded-full">
                <Building2 className="w-3 h-3" />
                <span>Frigorífico: {relatorio.frigorificoSelecionado.nomeFantasia}</span>
                <button
                  type="button"
                  onClick={() => selecionarFrigorifico("TODOS")}
                  className="hover:text-blue-900 cursor-pointer"
                  title="Mostrar todos os frigoríficos"
                  aria-label="Limpar filtro de frigorífico"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
          </div>
          <Link
            href="/cadastros/vendedores"
            className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:text-blue-700 hover:underline"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Configurar taxas de comissão</span>
          </Link>
        </div>
      )}

      {/* Erro */}
      {erro && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-2xl text-xs font-medium flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{erro}</span>
          </div>
          <button
            type="button"
            onClick={recarregarRelatorio}
            className="px-3 py-1.5 bg-white border border-red-200 rounded-lg text-red-700 hover:bg-red-100 font-semibold cursor-pointer"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {/* Cards de Resumo do Mês */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase tracking-wider">
            <span>Total Vendido</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-900">
              {loading ? "..." : formatCurrency(relatorio?.totais.totalVendas ?? 0)}
            </div>
            <div className="text-xs text-slate-400 mt-1">
              Vendas confirmadas no mês
            </div>
          </div>
        </div>

        <div className="bg-blue-50/60 p-5 rounded-2xl border border-blue-200 shadow-xs">
          <div className="flex items-center justify-between text-blue-700 text-xs font-bold uppercase tracking-wider">
            <span>Total de Comissões</span>
            <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
              <BadgeDollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-extrabold text-blue-900">
              {loading ? "..." : formatCurrency(relatorio?.totais.totalComissoes ?? 0)}
            </div>
            <div className="text-xs text-blue-700/80 mt-1">
              Soma a pagar à equipe no mês
            </div>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase tracking-wider">
            <span>Pedidos Confirmados</span>
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <FileCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-900">
              {loading ? "..." : relatorio?.totais.totalPedidos ?? 0}
            </div>
            <div className="text-xs text-slate-400 mt-1">
              {relatorio && relatorio.totais.totalPesoKg > 0
                ? `${formatQuantity(relatorio.totais.totalPesoKg, "kg")} informados`
                : "Peso total no mês"}
            </div>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase tracking-wider">
            <span>Vendedores com Vendas</span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-900">
              {loading ? "..." : relatorio?.totais.qtdVendedoresComVendas ?? 0}
            </div>
            <div className="text-xs text-slate-400 mt-1">
              de {relatorio?.totais.qtdVendedoresAtivos ?? 0} vendedor(es) ativo(s)
            </div>
          </div>
        </div>
      </div>

      {/* Filtros da Tabela */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 sm:min-w-[240px]">
            <Building2 className="w-4 h-4 text-slate-500 shrink-0" />
            <select
              value={frigorificoId}
              onChange={(e) => selecionarFrigorifico(e.target.value)}
              aria-label="Filtrar por frigorífico"
              className="w-full bg-transparent text-xs sm:text-sm font-semibold text-slate-800 focus:outline-hidden cursor-pointer"
            >
              <option value="TODOS">Todos os frigoríficos</option>
              {frigorificosLista.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nomeFantasia}
                  {!f.ativo ? " (Inativo)" : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2.5 flex-1 px-1">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              placeholder="Buscar vendedor por nome..."
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              className="w-full text-xs sm:text-sm bg-transparent focus:outline-hidden"
            />
          </div>
        </div>

        <div className="flex items-center gap-4 border-t lg:border-t-0 pt-2.5 lg:pt-0 border-slate-100">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={ocultarSemVendas}
              onChange={(e) => setOcultarSemVendas(e.target.checked)}
              className="rounded-sm"
            />
            <span>Ocultar vendedores sem vendas</span>
          </label>

          <button
            type="button"
            onClick={recarregarRelatorio}
            disabled={loading}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
            title="Atualizar dados"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Atualizar</span>
          </button>
        </div>
      </div>

      {/* Tabela Consolidada por Vendedor */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-500 text-sm flex flex-col items-center gap-2">
            <RefreshCw className="w-5 h-5 animate-spin text-blue-600" />
            <span>Calculando comissões de {anoMes}...</span>
          </div>
        ) : vendedoresFiltrados.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-sm">
            Nenhum vendedor encontrado para os filtros aplicados neste mês.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  <th className="py-3.5 pl-4 pr-2 w-8" aria-label="Expandir" />
                  <th className="py-3.5 px-3">Vendedor</th>
                  <th className="py-3.5 px-3 text-center">Pedidos</th>
                  <th className="py-3.5 px-3 text-right hidden md:table-cell">Peso (kg)</th>
                  <th className="py-3.5 px-3 text-right">Total Vendido</th>
                  <th className="py-3.5 px-3 text-center">Taxa</th>
                  <th className="py-3.5 px-3 text-right">Comissão</th>
                  <th className="py-3.5 pl-3 pr-4 text-right">Relatório</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {vendedoresFiltrados.map((v) => {
                  const isExpanded = Boolean(expandidos[v.vendedorId]);
                  const semVendas = v.qtdPedidos === 0;
                  const baixandoEste = baixandoDiretoId === v.vendedorId;

                  return (
                    <Fragment key={v.vendedorId}>
                      <tr
                        className={`transition ${
                          isExpanded
                            ? "bg-blue-50/40"
                            : semVendas
                            ? "bg-slate-50/40 text-slate-500 hover:bg-slate-50"
                            : "hover:bg-slate-50"
                        }`}
                      >
                        <td className="py-3.5 pl-4 pr-2">
                          <button
                            type="button"
                            onClick={() => toggleExpandido(v.vendedorId)}
                            className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition cursor-pointer"
                            title={isExpanded ? "Recolher pedidos" : "Ver pedidos do mês"}
                            aria-expanded={isExpanded}
                          >
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </button>
                        </td>

                        <td
                          className="py-3.5 px-3 cursor-pointer"
                          onClick={() => toggleExpandido(v.vendedorId)}
                        >
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-slate-900">
                              {v.vendedorNome}
                            </span>
                            {!v.vendedorAtivo && (
                              <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-200 text-slate-600">
                                Inativo
                              </span>
                            )}
                          </div>
                          {v.vendedorTelefone && (
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {v.vendedorTelefone}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-3 text-center font-semibold text-slate-700">
                          {v.qtdPedidos}
                        </td>

                        <td className="py-3.5 px-3 text-right text-xs text-slate-500 hidden md:table-cell whitespace-nowrap">
                          {v.totalPesoKg > 0
                            ? formatQuantity(v.totalPesoKg, "kg")
                            : "—"}
                        </td>

                        <td className="py-3.5 px-3 text-right font-semibold text-slate-800 whitespace-nowrap">
                          {formatCurrency(v.totalVendas)}
                        </td>

                        <td className="py-3.5 px-3 text-center">
                          <span className="inline-block text-xs font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                            {formatPercentualComissao(v.percentualComissao)}
                          </span>
                        </td>

                        <td className="py-3.5 px-3 text-right whitespace-nowrap">
                          <span
                            className={`font-extrabold ${
                              v.valorComissao > 0
                                ? "text-blue-700"
                                : "text-slate-400"
                            }`}
                          >
                            {formatCurrency(v.valorComissao)}
                          </span>
                        </td>

                        <td className="py-3.5 pl-3 pr-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => abrirModalPdf(v)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                              title="Visualizar e imprimir relatório A4"
                            >
                              <FileText className="w-3.5 h-3.5 text-blue-600" />
                              <span>Ver PDF</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => baixarPdfDireto(v)}
                              disabled={baixandoEste}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition disabled:opacity-50 cursor-pointer"
                              title="Baixar arquivo PDF deste vendedor"
                            >
                              {baixandoEste ? (
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                              <span className="hidden sm:inline">Baixar</span>
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Extrato expandido com os pedidos do vendedor no mês */}
                      {isExpanded && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={8} className="p-0">
                            <div className="px-4 sm:px-8 py-4 border-t border-slate-200 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                                  Pedidos Confirmados de {v.vendedorNome} ({v.qtdPedidos})
                                </h3>
                                <span className="text-[11px] text-slate-500">
                                  Clique no número do pedido para abrir os detalhes
                                </span>
                              </div>

                              {v.pedidos.length === 0 ? (
                                <div className="bg-white border border-slate-200 rounded-xl p-5 text-center text-xs text-slate-500">
                                  Nenhum pedido confirmado para este vendedor em{" "}
                                  {relatorio?.labelMesAno}.
                                </div>
                              ) : (
                                <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                                  <table className="w-full text-left border-collapse text-xs">
                                    <thead>
                                      <tr className="bg-slate-100/80 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                                        <th className="py-2.5 px-3">Data Conf.</th>
                                        <th className="py-2.5 px-3">Pedido</th>
                                        <th className="py-2.5 px-3">Cliente</th>
                                        <th className="py-2.5 px-3">Frigorífico</th>
                                        <th className="py-2.5 px-3 text-right">Valor Pedido</th>
                                        <th className="py-2.5 px-3 text-right">
                                          Comissão ({formatPercentualComissao(v.percentualComissao)})
                                        </th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {v.pedidos.map((p) => (
                                        <tr
                                          key={p.id}
                                          className="hover:bg-slate-50/80"
                                        >
                                          <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                                            {formatDateSaoPauloBr(p.dataConfirmacao)}
                                          </td>
                                          <td className="py-2.5 px-3 whitespace-nowrap">
                                            <Link
                                              href={`/pedidos/${p.id}`}
                                              target="_blank"
                                              className="inline-flex items-center gap-1 font-mono font-bold text-blue-700 hover:underline"
                                            >
                                              <span>{p.numero}</span>
                                              <ExternalLink className="w-3 h-3" />
                                            </Link>
                                          </td>
                                          <td className="py-2.5 px-3 font-semibold text-slate-800">
                                            {p.clienteNome}
                                          </td>
                                          <td className="py-2.5 px-3 text-slate-600">
                                            {p.frigorificoNome}
                                          </td>
                                          <td className="py-2.5 px-3 text-right font-medium text-slate-800 whitespace-nowrap">
                                            {formatCurrency(p.totalEstimado)}
                                          </td>
                                          <td className="py-2.5 px-3 text-right font-bold text-slate-900 whitespace-nowrap">
                                            {formatCurrency(p.valorComissao)}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                    <tfoot>
                                      <tr className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900">
                                        <td colSpan={4} className="py-2.5 px-3">
                                          TOTAL DE {v.vendedorNome.toUpperCase()}
                                        </td>
                                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                          {formatCurrency(v.totalVendas)}
                                        </td>
                                        <td className="py-2.5 px-3 text-right text-blue-700 whitespace-nowrap">
                                          {formatCurrency(v.valorComissao)}
                                        </td>
                                      </tr>
                                    </tfoot>
                                  </table>
                                </div>
                              )}

                              {v.diferencaArredondamento !== 0 && (
                                <p className="text-[11px] text-slate-500">
                                  * Nota de arredondamento: o total da comissão (
                                  <strong>{formatCurrency(v.valorComissao)}</strong>) é calculado
                                  aplicando {formatPercentualComissao(v.percentualComissao)}{" "}
                                  sobre o montante mensal vendido ({formatCurrency(v.totalVendas)}).
                                </p>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
              {relatorio && vendedoresFiltrados.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-100/80 border-t-2 border-slate-200 text-xs sm:text-sm font-extrabold text-slate-900">
                    <td colSpan={2} className="py-3.5 pl-4 pr-3">
                      TOTAL GERAL ({relatorio.labelCurto})
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      {relatorio.totais.totalPedidos}
                    </td>
                    <td className="py-3.5 px-3 text-right hidden md:table-cell whitespace-nowrap text-slate-700">
                      {relatorio.totais.totalPesoKg > 0
                        ? formatQuantity(relatorio.totais.totalPesoKg, "kg")
                        : "—"}
                    </td>
                    <td className="py-3.5 px-3 text-right whitespace-nowrap">
                      {formatCurrency(relatorio.totais.totalVendas)}
                    </td>
                    <td className="py-3.5 px-3 text-center text-slate-400">—</td>
                    <td className="py-3.5 px-3 text-right text-blue-700 whitespace-nowrap">
                      {formatCurrency(relatorio.totais.totalComissoes)}
                    </td>
                    <td className="py-3.5 pl-3 pr-4" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </div>

      {/* Modal de Pré-visualização / Download / Impressão do PDF A4 */}
      <ComissaoPdfModal
        open={modalAberto}
        onClose={() => setModalAberto(false)}
        vendedorNome={modalDoc?.vendedor.vendedorNome || ""}
        frigorificoNome={modalDoc?.frigorificoNome ?? null}
        labelMesAno={modalDoc?.labelMesAno || ""}
        qtdPedidos={modalDoc?.vendedor.qtdPedidos || 0}
        loading={modalLoading}
        erroGeracao={modalErro}
        previewUrls={modalPreviewUrls}
        pdfBlob={modalPdfBlob}
        nomeArquivoPdf={
          modalDoc
            ? gerarNomeArquivoComissaoPdf(
                modalDoc.vendedor.vendedorNome,
                modalDoc.anoMes,
                modalDoc.frigorificoNome
              )
            : "comissao.pdf"
        }
        onImprimirA4={() => {
          if (modalDoc) imprimirComissaoEmPapel(modalDoc);
        }}
      />
    </div>
  );
}
