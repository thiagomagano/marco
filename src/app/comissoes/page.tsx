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
  Upload,
  CheckCircle2,
  AlertTriangle,
  SlidersHorizontal,
  Trash2,
  ReceiptText,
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
import type {
  RelatorioComissoesRealizadoMensal,
  ComissaoRealizadaVendedor,
} from "@/lib/conciliacao-faturamento.ts";
import {
  type ComissaoDocumentoData,
  type ComissaoRealizadaDocumentoData,
  renderizarPaginasA4ComissaoCanvas,
  gerarArquivoPdfComissao,
  imprimirComissaoEmPapel,
  renderizarPaginasA4ComissaoRealizadaCanvas,
  gerarArquivoPdfComissaoRealizada,
  imprimirComissaoRealizadaEmPapel,
  gerarNomeArquivoComissaoRealizadaPdf,
} from "@/lib/comissao-pdf.ts";
import { gerarPdfDeCanvases } from "@/lib/pedido-share.ts";
import { ComissaoPdfModal } from "@/components/comissoes/ComissaoPdfModal.tsx";
import { ImportarFaturamentoModal } from "@/components/comissoes/ImportarFaturamentoModal.tsx";
import { ConciliacaoLoteModal } from "@/components/comissoes/ConciliacaoLoteModal.tsx";

type ModoComissaoTab = "REALIZADO" | "ESTIMADO";

type ModalPdfAlvo =
  | { modo: "ESTIMADO"; doc: ComissaoDocumentoData }
  | { modo: "REALIZADO"; doc: ComissaoRealizadaDocumentoData };

export default function ComissoesPage() {
  const router = useRouter();
  const mesAtual = useMemo(() => getCurrentYearMonthSaoPaulo(), []);
  const mesPassado = useMemo(() => shiftYearMonth(mesAtual, -1), [mesAtual]);

  const [abaAtiva, setAbaAtiva] = useState<ModoComissaoTab>("REALIZADO");
  const [anoMes, setAnoMes] = useState<string>(mesAtual);
  const [frigorificoId, setFrigorificoId] = useState<string>("TODOS");
  const [frigorificosLista, setFrigorificosLista] = useState<
    FrigorificoComissaoFiltro[]
  >([]);
  const [reloadTick, setReloadTick] = useState<number>(0);

  const [relatorioEstimado, setRelatorioEstimado] =
    useState<RelatorioComissoesMensal | null>(null);
  const [relatorioRealizado, setRelatorioRealizado] =
    useState<RelatorioComissoesRealizadoMensal | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [erro, setErro] = useState<string | null>(null);

  const [busca, setBusca] = useState<string>("");
  const [ocultarSemVendas, setOcultarSemVendas] = useState<boolean>(false);
  const [expandidos, setExpandidos] = useState<Record<string, boolean>>({});
  const [baixandoDiretoId, setBaixandoDiretoId] = useState<string | null>(null);
  const [excluindoLoteId, setExcluindoLoteId] = useState<string | null>(null);

  // Modais de Importação e Conciliação
  const [modalImportarAberto, setModalImportarAberto] = useState<boolean>(false);
  const [loteConciliacaoId, setLoteConciliacaoId] = useState<string | null>(null);

  // Estado do modal de PDF (unificado para Realizado e Estimado)
  const [modalAberto, setModalAberto] = useState<boolean>(false);
  const [modalAlvo, setModalAlvo] = useState<ModalPdfAlvo | null>(null);
  const [modalLoading, setModalLoading] = useState<boolean>(false);
  const [modalErro, setModalErro] = useState<string | null>(null);
  const [modalPreviewUrls, setModalPreviewUrls] = useState<string[]>([]);
  const [modalPdfBlob, setModalPdfBlob] = useState<Blob | null>(null);

  const selecionarAba = useCallback((novaAba: ModoComissaoTab) => {
    setAbaAtiva(novaAba);
    setLoading(true);
    setErro(null);
    setExpandidos({});
  }, []);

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

        const endpoint =
          abaAtiva === "REALIZADO"
            ? `/api/comissoes/realizado?${params.toString()}`
            : `/api/comissoes?${params.toString()}`;

        const res = await fetch(endpoint, { cache: "no-store" });
        if (cancelado) return;
        if (res.status === 401) {
          router.push("/login");
          return;
        }
        const data = await res.json();
        if (cancelado) return;
        if (!res.ok) {
          throw new Error(
            data.error || "Não foi possível carregar o relatório de comissões."
          );
        }

        if (abaAtiva === "REALIZADO") {
          setRelatorioRealizado(data);
        } else {
          setRelatorioEstimado(data);
        }

        if (Array.isArray(data.frigorificosDisponiveis)) {
          setFrigorificosLista(data.frigorificosDisponiveis);
        }
        setExpandidos({});
        setErro(null);
      } catch (err) {
        if (cancelado) return;
        setErro((err as Error).message);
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
  }, [abaAtiva, anoMes, frigorificoId, reloadTick, router]);

  const vendedoresEstimadosFiltrados = useMemo(() => {
    if (!relatorioEstimado) return [];
    const termo = busca.trim().toLowerCase();
    return relatorioEstimado.vendedores.filter((v) => {
      if (ocultarSemVendas && v.qtdPedidos === 0) return false;
      if (termo && !v.vendedorNome.toLowerCase().includes(termo)) return false;
      return true;
    });
  }, [relatorioEstimado, busca, ocultarSemVendas]);

  const vendedoresRealizadosFiltrados = useMemo(() => {
    if (!relatorioRealizado) return [];
    const termo = busca.trim().toLowerCase();
    return relatorioRealizado.vendedores.filter((v) => {
      if (ocultarSemVendas && v.qtdTitulos === 0) return false;
      if (termo && !v.vendedorNome.toLowerCase().includes(termo)) return false;
      return true;
    });
  }, [relatorioRealizado, busca, ocultarSemVendas]);

  const toggleExpandido = (vendedorId: string) => {
    setExpandidos((prev) => ({
      ...prev,
      [vendedorId]: !prev[vendedorId],
    }));
  };

  // --- PDFs Estimado ---
  const montarDocumentoEstimado = (
    vendedor: ComissaoVendedorRelatorio
  ): ComissaoDocumentoData | null => {
    if (!relatorioEstimado) return null;
    return {
      anoMes: relatorioEstimado.anoMes,
      labelMesAno: relatorioEstimado.labelMesAno,
      labelCurto: relatorioEstimado.labelCurto,
      inicioStr: relatorioEstimado.inicioStr,
      fimStr: relatorioEstimado.fimStr,
      dataGeracao: new Date().toISOString(),
      frigorificoNome:
        relatorioEstimado.frigorificoSelecionado?.nomeFantasia ?? null,
      vendedor,
    };
  };

  const abrirModalPdfEstimado = async (vendedor: ComissaoVendedorRelatorio) => {
    const doc = montarDocumentoEstimado(vendedor);
    if (!doc) return;

    setModalAlvo({ modo: "ESTIMADO", doc });
    setModalAberto(true);
    setModalLoading(true);
    setModalErro(null);
    setModalPreviewUrls([]);
    setModalPdfBlob(null);

    try {
      const pageCanvases = await renderizarPaginasA4ComissaoCanvas(doc);
      setModalPreviewUrls(pageCanvases.map((c) => c.toDataURL("image/png")));
      setModalPdfBlob(gerarPdfDeCanvases(pageCanvases));
    } catch (err) {
      setModalErro(
        (err as Error).message || "Erro ao gerar o PDF do relatório de comissão."
      );
    } finally {
      setModalLoading(false);
    }
  };

  const baixarPdfEstimadoDireto = async (
    vendedor: ComissaoVendedorRelatorio
  ) => {
    const doc = montarDocumentoEstimado(vendedor);
    if (!doc) return;

    setBaixandoDiretoId(vendedor.vendedorId);
    try {
      const pdfBlob = await gerarArquivoPdfComissao(doc);
      const nomeArquivo = gerarNomeArquivoComissaoPdf(
        vendedor.vendedorNome,
        doc.anoMes,
        doc.frigorificoNome
      );
      dispararDownloadBlob(pdfBlob, nomeArquivo);
    } catch (err) {
      setErro(
        (err as Error).message || "Não foi possível gerar o PDF para download."
      );
    } finally {
      setBaixandoDiretoId(null);
    }
  };

  // --- PDFs Realizado ---
  const montarDocumentoRealizado = (
    vendedor: ComissaoRealizadaVendedor
  ): ComissaoRealizadaDocumentoData | null => {
    if (!relatorioRealizado) return null;
    return {
      anoMes: relatorioRealizado.anoMes,
      labelMesAno: relatorioRealizado.labelMesAno,
      labelCurto: relatorioRealizado.labelCurto,
      inicioStr: relatorioRealizado.inicioStr,
      fimStr: relatorioRealizado.fimStr,
      dataGeracao: new Date().toISOString(),
      frigorificoNome:
        relatorioRealizado.frigorificoSelecionado?.nomeFantasia ?? null,
      vendedor,
    };
  };

  const abrirModalPdfRealizado = async (
    vendedor: ComissaoRealizadaVendedor
  ) => {
    const doc = montarDocumentoRealizado(vendedor);
    if (!doc) return;

    setModalAlvo({ modo: "REALIZADO", doc });
    setModalAberto(true);
    setModalLoading(true);
    setModalErro(null);
    setModalPreviewUrls([]);
    setModalPdfBlob(null);

    try {
      const pageCanvases = await renderizarPaginasA4ComissaoRealizadaCanvas(doc);
      setModalPreviewUrls(pageCanvases.map((c) => c.toDataURL("image/png")));
      setModalPdfBlob(gerarPdfDeCanvases(pageCanvases));
    } catch (err) {
      setModalErro(
        (err as Error).message || "Erro ao gerar o PDF de comissão faturada."
      );
    } finally {
      setModalLoading(false);
    }
  };

  const baixarPdfRealizadoDireto = async (
    vendedor: ComissaoRealizadaVendedor
  ) => {
    const doc = montarDocumentoRealizado(vendedor);
    if (!doc) return;

    setBaixandoDiretoId(vendedor.vendedorId);
    try {
      const pdfBlob = await gerarArquivoPdfComissaoRealizada(doc);
      const nomeArquivo = gerarNomeArquivoComissaoRealizadaPdf(
        vendedor.vendedorNome,
        doc.anoMes,
        doc.frigorificoNome
      );
      dispararDownloadBlob(pdfBlob, nomeArquivo);
    } catch (err) {
      setErro(
        (err as Error).message || "Não foi possível gerar o PDF para download."
      );
    } finally {
      setBaixandoDiretoId(null);
    }
  };

  const dispararDownloadBlob = (blob: Blob, nomeArquivo: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = nomeArquivo;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  };

  const handleExcluirLote = async (loteId: string, nomeArquivo: string) => {
    const confirmou = window.confirm(
      `Deseja realmente excluir o lote importado "${nomeArquivo}" e todas as suas notas faturadas? Você poderá reimportar o arquivo depois.`
    );
    if (!confirmou) return;

    setExcluindoLoteId(loteId);
    setErro(null);
    try {
      const res = await fetch(`/api/faturamento/importacoes/${loteId}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Erro ao excluir lote importado.");
      }
      recarregarRelatorio();
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setExcluindoLoteId(null);
    }
  };

  const relatorioAtivoMeta =
    abaAtiva === "REALIZADO" ? relatorioRealizado : relatorioEstimado;

  const modalNomeArquivo = useMemo(() => {
    if (!modalAlvo) return "comissao.pdf";
    if (modalAlvo.modo === "REALIZADO") {
      return gerarNomeArquivoComissaoRealizadaPdf(
        modalAlvo.doc.vendedor.vendedorNome,
        modalAlvo.doc.anoMes,
        modalAlvo.doc.frigorificoNome
      );
    }
    return gerarNomeArquivoComissaoPdf(
      modalAlvo.doc.vendedor.vendedorNome,
      modalAlvo.doc.anoMes,
      modalAlvo.doc.frigorificoNome
    );
  }, [modalAlvo]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Cabeçalho e Seletor de Competência */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <BadgeDollarSign className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Relatório de Comissões
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              {abaAtiva === "REALIZADO"
                ? "Importe o relatório faturado do frigorífico, confira o de-para e gere o PDF real por vendedor"
                : "Previsão mensal baseada nos pedidos confirmados (valores estimados)"}
            </p>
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
                onChange={(e) => selecionarMes(e.target.value)}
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

      {/* Sub-abas: Realizado (Faturado) x Estimado (Pedidos) + Botão de Importar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="inline-flex bg-white p-1 rounded-2xl border border-slate-200 shadow-xs w-fit">
          <button
            type="button"
            onClick={() => selecionarAba("REALIZADO")}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
              abaAtiva === "REALIZADO"
                ? "bg-blue-600 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
            }`}
          >
            <ReceiptText className="w-4 h-4" />
            <span>Realizado (Notas Faturadas)</span>
          </button>
          <button
            type="button"
            onClick={() => selecionarAba("ESTIMADO")}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
              abaAtiva === "ESTIMADO"
                ? "bg-blue-600 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
            }`}
          >
            <FileCheck className="w-4 h-4" />
            <span>Estimado (Pedidos)</span>
          </button>
        </div>

        {abaAtiva === "REALIZADO" && (
          <button
            type="button"
            onClick={() => setModalImportarAberto(true)}
            className="inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm px-4 py-2.5 rounded-xl shadow-xs transition cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>Importar Relatório (PDF / Excel)</span>
          </button>
        )}
      </div>

      {/* Faixa de competência ativa */}
      {relatorioAtivoMeta && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 px-1">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              Competência:{" "}
              <strong className="text-slate-800">
                {relatorioAtivoMeta.labelMesAno}
              </strong>{" "}
              ({formatYmdBr(relatorioAtivoMeta.inicioStr)} a{" "}
              {formatYmdBr(relatorioAtivoMeta.fimStr)}) &bull;{" "}
              {abaAtiva === "REALIZADO"
                ? "Base: notas/títulos importados do frigorífico"
                : "Critério: data de confirmação do pedido"}
            </span>
            {relatorioAtivoMeta.frigorificoSelecionado && (
              <span className="inline-flex items-center gap-1.5 bg-blue-50 text-blue-700 border border-blue-200 font-semibold px-2.5 py-0.5 rounded-full">
                <Building2 className="w-3 h-3" />
                <span>
                  Frigorífico:{" "}
                  {relatorioAtivoMeta.frigorificoSelecionado.nomeFantasia}
                </span>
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

      {/* ================================================================= */}
      {/* CONTEÚDO DA ABA REALIZADO (NOTAS FATURADAS)                       */}
      {/* ================================================================= */}
      {abaAtiva === "REALIZADO" && (
        <>
          {/* Painel de Lotes Importados no Mês */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Relatórios Importados em{" "}
                  {relatorioRealizado?.labelMesAno || anoMes}
                </h2>
                <p className="text-xs text-slate-500">
                  Cada arquivo importado fica salvo para conferência do de-para e reemissão de PDFs
                </p>
              </div>
              {relatorioRealizado && relatorioRealizado.importacoes.length > 0 && (
                <span className="text-xs font-semibold text-slate-500">
                  {relatorioRealizado.importacoes.length}{" "}
                  {relatorioRealizado.importacoes.length === 1
                    ? "lote importado"
                    : "lotes importados"}
                </span>
              )}
            </div>

            {loading && !relatorioRealizado ? (
              <div className="py-6 text-center text-xs text-slate-500">
                Carregando lotes importados...
              </div>
            ) : !relatorioRealizado ||
              relatorioRealizado.importacoes.length === 0 ? (
              <div className="border-2 border-dashed border-slate-200 rounded-xl p-6 text-center space-y-3 bg-slate-50/50">
                <p className="text-sm font-semibold text-slate-700">
                  Nenhum relatório faturado importado para{" "}
                  {relatorioRealizado?.labelMesAno || anoMes}
                  {relatorioRealizado?.frigorificoSelecionado
                    ? ` (${relatorioRealizado.frigorificoSelecionado.nomeFantasia})`
                    : ""}
                  .
                </p>
                <p className="text-xs text-slate-500 max-w-lg mx-auto">
                  Envie o PDF de provisão de comissão da Valupi (Atak WRPAG024) ou a planilha Excel/CSV do frigorífico para conciliar os valores reais faturados e calcular a comissão exata de cada vendedor.
                </p>
                <button
                  type="button"
                  onClick={() => setModalImportarAberto(true)}
                  className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-xs transition cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>Importar primeiro relatório deste mês</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {relatorioRealizado.importacoes.map((lote) => {
                  const temPendencias = lote.qtdPendentes > 0;
                  return (
                    <div
                      key={lote.id}
                      className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                        temPendencias
                          ? "bg-amber-50/40 border-amber-200"
                          : "bg-slate-50/60 border-slate-200"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-sm text-slate-900">
                              {lote.frigorificoNome}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                temPendencias
                                  ? "bg-amber-100 text-amber-800 border-amber-300"
                                  : "bg-emerald-50 text-emerald-700 border-emerald-200"
                              }`}
                            >
                              {temPendencias
                                ? `${lote.qtdPendentes} pendente(s)`
                                : "100% conciliado"}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                            {lote.arquivoNome}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-extrabold text-sm text-slate-900">
                            {formatCurrency(lote.totalFaturadoLiquido)}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {lote.qtdNormais} título(s)
                            {lote.qtdDevolucoes > 0
                              ? ` • ${lote.qtdDevolucoes} devol.`
                              : ""}
                            {lote.qtdIgnoradas > 0
                              ? ` • ${lote.qtdIgnoradas} ign.`
                              : ""}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                        <span className="text-[10px] text-slate-400">
                          Importado em {formatDateSaoPauloBr(lote.createdAt)}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setLoteConciliacaoId(lote.id)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                              temPendencias
                                ? "bg-amber-600 hover:bg-amber-700 text-white"
                                : "bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                            }`}
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            <span>
                              {temPendencias
                                ? "Resolver De-Para"
                                : "Conferir De-Para"}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={excluindoLoteId === lote.id}
                            onClick={() =>
                              handleExcluirLote(lote.id, lote.arquivoNome)
                            }
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer disabled:opacity-50"
                            title="Excluir lote importado"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Alerta de Pendências de De-Para */}
          {relatorioRealizado && relatorioRealizado.totais.qtdPendentes > 0 && (
            <div className="bg-amber-50 border border-amber-300 text-amber-900 px-4 py-3.5 rounded-2xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">
                    Existem {relatorioRealizado.totais.qtdPendentes} título(s) sem
                    vendedor vinculado ({formatCurrency(relatorioRealizado.totais.valorPendente)})
                  </div>
                  <p className="text-amber-800 mt-0.5">
                    Esses valores ainda não entram na comissão de nenhum vendedor. Clique ao lado para atribuir o vendedor e memorizar para os próximos meses.
                  </p>
                </div>
              </div>
              {(() => {
                const lotePend = relatorioRealizado.importacoes.find(
                  (l) => l.qtdPendentes > 0
                );
                if (!lotePend) return null;
                return (
                  <button
                    type="button"
                    onClick={() => setLoteConciliacaoId(lotePend.id)}
                    className="inline-flex items-center justify-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs px-4 py-2 rounded-xl shrink-0 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Resolver pendências agora</span>
                  </button>
                );
              })()}
            </div>
          )}

          {/* Cards de Resumo Realizado */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase tracking-wider">
                <span>Faturado Líquido</span>
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <TrendingUp className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3">
                <div className="text-2xl font-bold text-slate-900">
                  {loading
                    ? "..."
                    : formatCurrency(
                        relatorioRealizado?.totais.totalFaturadoLiquido ?? 0
                      )}
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  {relatorioRealizado &&
                  relatorioRealizado.totais.totalDevolucoesQtd > 0
                    ? `Devoluções: ${formatCurrency(
                        relatorioRealizado.totais.totalDevolucoes
                      )}`
                    : "Base real conciliada no mês"}
                </div>
              </div>
            </div>

            <div className="bg-blue-50/60 p-5 rounded-2xl border border-blue-200 shadow-xs">
              <div className="flex items-center justify-between text-blue-700 text-xs font-bold uppercase tracking-wider">
                <span>Comissões Reais</span>
                <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
                  <BadgeDollarSign className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3">
                <div className="text-2xl font-extrabold text-blue-900">
                  {loading
                    ? "..."
                    : formatCurrency(
                        relatorioRealizado?.totais.totalComissoes ?? 0
                      )}
                </div>
                <div className="text-xs text-blue-700/80 mt-1">
                  Total a pagar à equipe sobre NFs
                </div>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase tracking-wider">
                <span>Títulos Conciliados</span>
                <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3">
                <div className="text-2xl font-bold text-slate-900">
                  {loading ? "..." : relatorioRealizado?.totais.totalTitulos ?? 0}
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  {relatorioRealizado &&
                  relatorioRealizado.totais.totalIgnoradasQtd > 0
                    ? `${relatorioRealizado.totais.totalIgnoradasQtd} cancelado(s)/ignorado(s)`
                    : "Notas válidas no período"}
                </div>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase tracking-wider">
                <span>Vendedores / Pendências</span>
                <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3">
                <div className="text-2xl font-bold text-slate-900">
                  {loading
                    ? "..."
                    : relatorioRealizado?.totais.qtdVendedoresComVendas ?? 0}
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  {relatorioRealizado &&
                  relatorioRealizado.totais.qtdPendentes > 0
                    ? `${relatorioRealizado.totais.qtdPendentes} título(s) pendente(s)`
                    : `de ${
                        relatorioRealizado?.totais.qtdVendedoresAtivos ?? 0
                      } vendedor(es) ativo(s)`}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ================================================================= */}
      {/* CARDS DE RESUMO DA ABA ESTIMADO (PEDIDOS)                         */}
      {/* ================================================================= */}
      {abaAtiva === "ESTIMADO" && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase tracking-wider">
              <span>Total Vendido (Est.)</span>
              <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <TrendingUp className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3">
              <div className="text-2xl font-bold text-slate-900">
                {loading
                  ? "..."
                  : formatCurrency(relatorioEstimado?.totais.totalVendas ?? 0)}
              </div>
              <div className="text-xs text-slate-400 mt-1">
                Pedidos confirmados no mês
              </div>
            </div>
          </div>

          <div className="bg-blue-50/60 p-5 rounded-2xl border border-blue-200 shadow-xs">
            <div className="flex items-center justify-between text-blue-700 text-xs font-bold uppercase tracking-wider">
              <span>Comissões Estimadas</span>
              <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
                <BadgeDollarSign className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3">
              <div className="text-2xl font-extrabold text-blue-900">
                {loading
                  ? "..."
                  : formatCurrency(
                      relatorioEstimado?.totais.totalComissoes ?? 0
                    )}
              </div>
              <div className="text-xs text-blue-700/80 mt-1">
                Previsão sobre pedidos confirmados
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
                {loading ? "..." : relatorioEstimado?.totais.totalPedidos ?? 0}
              </div>
              <div className="text-xs text-slate-400 mt-1">
                {relatorioEstimado &&
                relatorioEstimado.totais.totalPesoKg > 0
                  ? `${formatQuantity(
                      relatorioEstimado.totais.totalPesoKg,
                      "kg"
                    )} informados`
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
                {loading
                  ? "..."
                  : relatorioEstimado?.totais.qtdVendedoresComVendas ?? 0}
              </div>
              <div className="text-xs text-slate-400 mt-1">
                de {relatorioEstimado?.totais.qtdVendedoresAtivos ?? 0}{" "}
                vendedor(es) ativo(s)
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Filtros da Tabela (Compartilhado entre Realizado e Estimado) */}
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

      {/* ================================================================= */}
      {/* TABELA CONSOLIDADA — ABA REALIZADO (NOTAS FATURADAS)              */}
      {/* ================================================================= */}
      {abaAtiva === "REALIZADO" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          {loading ? (
            <div className="p-12 text-center text-slate-500 text-sm flex flex-col items-center gap-2">
              <RefreshCw className="w-5 h-5 animate-spin text-blue-600" />
              <span>Calculando comissões faturadas de {anoMes}...</span>
            </div>
          ) : vendedoresRealizadosFiltrados.length === 0 ? (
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
                    <th className="py-3.5 px-3 text-center">Títulos</th>
                    <th className="py-3.5 px-3 text-right hidden md:table-cell">
                      Devoluções
                    </th>
                    <th className="py-3.5 px-3 text-right">Faturado Líquido</th>
                    <th className="py-3.5 px-3 text-center">Taxa</th>
                    <th className="py-3.5 px-3 text-right">Comissão Real</th>
                    <th className="py-3.5 pl-3 pr-4 text-right">Relatório</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {vendedoresRealizadosFiltrados.map((v) => {
                    const isExpanded = Boolean(expandidos[v.vendedorId]);
                    const semVendas = v.qtdTitulos === 0;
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
                            {v.qtdTitulos}
                          </td>

                          <td className="py-3.5 px-3 text-right text-xs hidden md:table-cell whitespace-nowrap">
                            {v.qtdDevolucoes > 0 ? (
                              <span className="font-semibold text-red-600">
                                {formatCurrency(v.totalDevolucoes)}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>

                          <td className="py-3.5 px-3 text-right font-semibold text-slate-800 whitespace-nowrap">
                            {formatCurrency(v.totalFaturadoLiquido)}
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
                                onClick={() => abrirModalPdfRealizado(v)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                                title="Visualizar e imprimir relatório A4 faturado"
                              >
                                <FileText className="w-3.5 h-3.5 text-blue-600" />
                                <span>Ver PDF</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => baixarPdfRealizadoDireto(v)}
                                disabled={baixandoEste}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition disabled:opacity-50 cursor-pointer"
                                title="Baixar PDF de comissão faturada"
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

                        {isExpanded && (
                          <tr className="bg-slate-50/80">
                            <td colSpan={8} className="p-0">
                              <div className="px-4 sm:px-8 py-4 border-t border-slate-200 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                                    Títulos Faturados de {v.vendedorNome} (
                                    {v.qtdTitulos})
                                  </h3>
                                  <span className="text-[11px] text-slate-500">
                                    Valores reais conciliados a partir dos relatórios dos frigoríficos
                                  </span>
                                </div>

                                {v.notas.length === 0 ? (
                                  <div className="bg-white border border-slate-200 rounded-xl p-5 text-center text-xs text-slate-500">
                                    Nenhum título faturado conciliado para este
                                    vendedor em {relatorioRealizado?.labelMesAno}.
                                  </div>
                                ) : (
                                  <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                                    <table className="w-full text-left border-collapse text-xs">
                                      <thead>
                                        <tr className="bg-slate-100/80 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                                          <th className="py-2.5 px-3">Emissão</th>
                                          <th className="py-2.5 px-3">Título / NF</th>
                                          <th className="py-2.5 px-3">Cliente</th>
                                          <th className="py-2.5 px-3">Frigorífico</th>
                                          <th className="py-2.5 px-3">Pedido</th>
                                          <th className="py-2.5 px-3 text-right">
                                            Valor NF
                                          </th>
                                          <th className="py-2.5 px-3 text-right">
                                            Comissão (
                                            {formatPercentualComissao(
                                              v.percentualComissao
                                            )}
                                            )
                                          </th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100">
                                        {v.notas.map((n) => {
                                          const isDev = n.tipo === "DEVOLUCAO";
                                          return (
                                            <tr
                                              key={n.id}
                                              className={
                                                isDev
                                                  ? "bg-red-50/70 text-red-700"
                                                  : "hover:bg-slate-50/80"
                                              }
                                            >
                                              <td className="py-2.5 px-3 whitespace-nowrap">
                                                {formatDateSaoPauloBr(
                                                  n.dataEmissao
                                                )}
                                              </td>
                                              <td className="py-2.5 px-3 font-mono font-bold whitespace-nowrap">
                                                {n.titulo}
                                              </td>
                                              <td className="py-2.5 px-3 font-semibold">
                                                {n.clienteNome}
                                                {isDev && (
                                                  <span className="ml-1.5 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-red-100 text-red-700">
                                                    Devolução
                                                  </span>
                                                )}
                                              </td>
                                              <td className="py-2.5 px-3 text-slate-600">
                                                {n.frigorificoNome}
                                              </td>
                                              <td className="py-2.5 px-3 whitespace-nowrap">
                                                {n.pedidoId && n.pedidoNumero ? (
                                                  <Link
                                                    href={`/pedidos/${n.pedidoId}`}
                                                    target="_blank"
                                                    className="inline-flex items-center gap-1 font-mono font-bold text-blue-700 hover:underline"
                                                  >
                                                    <span>{n.pedidoNumero}</span>
                                                    <ExternalLink className="w-3 h-3" />
                                                  </Link>
                                                ) : (
                                                  <span className="text-slate-400">
                                                    —
                                                  </span>
                                                )}
                                              </td>
                                              <td className="py-2.5 px-3 text-right font-semibold whitespace-nowrap">
                                                {formatCurrency(n.valorFaturado)}
                                              </td>
                                              <td className="py-2.5 px-3 text-right font-bold whitespace-nowrap">
                                                {formatCurrency(n.valorComissao)}
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                      <tfoot>
                                        <tr className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900">
                                          <td colSpan={5} className="py-2.5 px-3">
                                            TOTAL FATURADO DE{" "}
                                            {v.vendedorNome.toUpperCase()}
                                          </td>
                                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                            {formatCurrency(
                                              v.totalFaturadoLiquido
                                            )}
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
                                    <strong>
                                      {formatCurrency(v.valorComissao)}
                                    </strong>
                                    ) é calculado aplicando{" "}
                                    {formatPercentualComissao(
                                      v.percentualComissao
                                    )}{" "}
                                    sobre o montante mensal faturado líquido (
                                    {formatCurrency(v.totalFaturadoLiquido)}).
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
                {relatorioRealizado &&
                  vendedoresRealizadosFiltrados.length > 0 && (
                    <tfoot>
                      <tr className="bg-slate-100/80 border-t-2 border-slate-200 text-xs sm:text-sm font-extrabold text-slate-900">
                        <td colSpan={2} className="py-3.5 pl-4 pr-3">
                          TOTAL GERAL FATURADO ({relatorioRealizado.labelCurto})
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          {relatorioRealizado.totais.totalTitulos}
                        </td>
                        <td className="py-3.5 px-3 text-right hidden md:table-cell whitespace-nowrap text-red-600">
                          {relatorioRealizado.totais.totalDevolucoesQtd > 0
                            ? formatCurrency(
                                relatorioRealizado.totais.totalDevolucoes
                              )
                            : "—"}
                        </td>
                        <td className="py-3.5 px-3 text-right whitespace-nowrap">
                          {formatCurrency(
                            relatorioRealizado.totais.totalFaturadoLiquido
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-center text-slate-400">
                          —
                        </td>
                        <td className="py-3.5 px-3 text-right text-blue-700 whitespace-nowrap">
                          {formatCurrency(
                            relatorioRealizado.totais.totalComissoes
                          )}
                        </td>
                        <td className="py-3.5 pl-3 pr-4" />
                      </tr>
                    </tfoot>
                  )}
              </table>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TABELA CONSOLIDADA — ABA ESTIMADO (PEDIDOS CONFIRMADOS)           */}
      {/* ================================================================= */}
      {abaAtiva === "ESTIMADO" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          {loading ? (
            <div className="p-12 text-center text-slate-500 text-sm flex flex-col items-center gap-2">
              <RefreshCw className="w-5 h-5 animate-spin text-blue-600" />
              <span>Calculando previsão de comissões de {anoMes}...</span>
            </div>
          ) : vendedoresEstimadosFiltrados.length === 0 ? (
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
                    <th className="py-3.5 px-3 text-right hidden md:table-cell">
                      Peso (kg)
                    </th>
                    <th className="py-3.5 px-3 text-right">Total Vendido</th>
                    <th className="py-3.5 px-3 text-center">Taxa</th>
                    <th className="py-3.5 px-3 text-right">Comissão Est.</th>
                    <th className="py-3.5 pl-3 pr-4 text-right">Relatório</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {vendedoresEstimadosFiltrados.map((v) => {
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
                                onClick={() => abrirModalPdfEstimado(v)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                              >
                                <FileText className="w-3.5 h-3.5 text-blue-600" />
                                <span>Ver PDF</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => baixarPdfEstimadoDireto(v)}
                                disabled={baixandoEste}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition disabled:opacity-50 cursor-pointer"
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

                        {isExpanded && (
                          <tr className="bg-slate-50/80">
                            <td colSpan={8} className="p-0">
                              <div className="px-4 sm:px-8 py-4 border-t border-slate-200 space-y-3">
                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                                  Pedidos Confirmados de {v.vendedorNome} (
                                  {v.qtdPedidos})
                                </h3>

                                {v.pedidos.length === 0 ? (
                                  <div className="bg-white border border-slate-200 rounded-xl p-5 text-center text-xs text-slate-500">
                                    Nenhum pedido confirmado para este vendedor em{" "}
                                    {relatorioEstimado?.labelMesAno}.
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
                                          <th className="py-2.5 px-3 text-right">
                                            Valor Pedido
                                          </th>
                                          <th className="py-2.5 px-3 text-right">
                                            Comissão (
                                            {formatPercentualComissao(
                                              v.percentualComissao
                                            )}
                                            )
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
                                              {formatDateSaoPauloBr(
                                                p.dataConfirmacao
                                              )}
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
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
                {relatorioEstimado &&
                  vendedoresEstimadosFiltrados.length > 0 && (
                    <tfoot>
                      <tr className="bg-slate-100/80 border-t-2 border-slate-200 text-xs sm:text-sm font-extrabold text-slate-900">
                        <td colSpan={2} className="py-3.5 pl-4 pr-3">
                          TOTAL GERAL ({relatorioEstimado.labelCurto})
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          {relatorioEstimado.totais.totalPedidos}
                        </td>
                        <td className="py-3.5 px-3 text-right hidden md:table-cell whitespace-nowrap text-slate-700">
                          {relatorioEstimado.totais.totalPesoKg > 0
                            ? formatQuantity(
                                relatorioEstimado.totais.totalPesoKg,
                                "kg"
                              )
                            : "—"}
                        </td>
                        <td className="py-3.5 px-3 text-right whitespace-nowrap">
                          {formatCurrency(relatorioEstimado.totais.totalVendas)}
                        </td>
                        <td className="py-3.5 px-3 text-center text-slate-400">
                          —
                        </td>
                        <td className="py-3.5 px-3 text-right text-blue-700 whitespace-nowrap">
                          {formatCurrency(
                            relatorioEstimado.totais.totalComissoes
                          )}
                        </td>
                        <td className="py-3.5 pl-3 pr-4" />
                      </tr>
                    </tfoot>
                  )}
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal de Importação de Relatório do Frigorífico */}
      <ImportarFaturamentoModal
        open={modalImportarAberto}
        onClose={() => setModalImportarAberto(false)}
        frigorificos={frigorificosLista}
        anoMesPadrao={anoMes}
        frigorificoIdPadrao={frigorificoId}
        onImportado={(res) => {
          setModalImportarAberto(false);
          setAbaAtiva("REALIZADO");
          if (res.anoMes !== anoMes) {
            selecionarMes(res.anoMes);
          } else {
            recarregarRelatorio();
          }
          setLoteConciliacaoId(res.id);
        }}
      />

      {/* Modal de Conferência e De-Para */}
      <ConciliacaoLoteModal
        importacaoId={loteConciliacaoId}
        onClose={() => setLoteConciliacaoId(null)}
        onAtualizado={recarregarRelatorio}
      />

      {/* Modal de Pré-visualização / Download / Impressão do PDF A4 */}
      <ComissaoPdfModal
        open={modalAberto}
        onClose={() => setModalAberto(false)}
        vendedorNome={modalAlvo?.doc.vendedor.vendedorNome || ""}
        frigorificoNome={modalAlvo?.doc.frigorificoNome ?? null}
        labelMesAno={modalAlvo?.doc.labelMesAno || ""}
        qtdPedidos={
          modalAlvo
            ? modalAlvo.modo === "REALIZADO"
              ? modalAlvo.doc.vendedor.qtdTitulos
              : modalAlvo.doc.vendedor.qtdPedidos
            : 0
        }
        loading={modalLoading}
        erroGeracao={modalErro}
        previewUrls={modalPreviewUrls}
        pdfBlob={modalPdfBlob}
        nomeArquivoPdf={modalNomeArquivo}
        onImprimirA4={() => {
          if (!modalAlvo) return;
          if (modalAlvo.modo === "REALIZADO") {
            imprimirComissaoRealizadaEmPapel(modalAlvo.doc);
          } else {
            imprimirComissaoEmPapel(modalAlvo.doc);
          }
        }}
      />
    </div>
  );
}
