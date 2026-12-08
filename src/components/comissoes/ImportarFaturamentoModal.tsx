"use client";

import { useState, useRef } from "react";
import {
  Upload,
  FileText,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  X,
  Building2,
  Calendar,
} from "lucide-react";
import { formatCurrency } from "@/lib/money.ts";
import { formatYmdBr, isValidYearMonth } from "@/lib/date-utils.ts";
import type { FrigorificoComissaoFiltro } from "@/lib/comissoes.ts";
import type { MapeamentoColunasFaturamento } from "@/lib/planilha-faturamento-parser.ts";
import type { LinhaFaturamentoExtraida } from "@/lib/pdf-valupi-parser.ts";

interface PreviewPdfResponse {
  formato: "PDF_VALUPI_ATAK";
  arquivoNome: string;
  frigorificoNomeArquivo: string | null;
  frigorificoCnpjArquivo: string | null;
  representanteArquivo: string | null;
  frigorificoSugeridoId: string | null;
  anoMesSugerido: string | null;
  periodoInicioStr: string | null;
  periodoFimStr: string | null;
  conferencia: {
    qtdExtraida: number;
    qtdDeclarada: number | null;
    totalExtraido: number;
    totalDeclarado: number | null;
    confereQtd: boolean;
    confereTotal: boolean;
    confereTudo: boolean;
  };
  paginasLidas: number;
  qtdCanceladas: number;
  qtdDevolucoes: number;
  amostraLinhas: LinhaFaturamentoExtraida[];
}

interface PreviewExcelResponse {
  formato: "EXCEL_CSV";
  arquivoNome: string;
  abaNome: string;
  cabecalhos: string[];
  amostraLinhas: string[][];
  totalLinhasBrutas: number;
  mapeamentoSugerido: MapeamentoColunasFaturamento;
  possuiMapeamentoSalvo: boolean;
}

type PreviewResponse = PreviewPdfResponse | PreviewExcelResponse;

interface ImportarFaturamentoModalProps {
  open: boolean;
  onClose: () => void;
  frigorificos: FrigorificoComissaoFiltro[];
  anoMesPadrao: string;
  frigorificoIdPadrao: string;
  onImportado: (resultado: {
    id: string;
    anoMes: string;
    qtdPendentes: number;
    qtdAutomaticos: number;
  }) => void;
}

export function ImportarFaturamentoModal({
  open,
  onClose,
  frigorificos,
  anoMesPadrao,
  frigorificoIdPadrao,
  onImportado,
}: ImportarFaturamentoModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [analisando, setAnalisando] = useState(false);
  const [importando, setImportando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [frigorificoId, setFrigorificoId] = useState<string>(
    frigorificoIdPadrao !== "TODOS" ? frigorificoIdPadrao : ""
  );
  const [anoMes, setAnoMes] = useState<string>(anoMesPadrao);
  const [mapeamento, setMapeamento] = useState<MapeamentoColunasFaturamento | null>(
    null
  );

  if (!open) return null;

  const resetar = () => {
    setArquivo(null);
    setPreview(null);
    setMapeamento(null);
    setErro(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const analisarArquivo = async (file: File, frigOverride?: string) => {
    setArquivo(file);
    setAnalisando(true);
    setErro(null);
    setPreview(null);

    try {
      const fd = new FormData();
      fd.append("arquivo", file);
      const frigAtual = frigOverride ?? frigorificoId;
      if (frigAtual) {
        fd.append("frigorificoId", frigAtual);
      }

      const res = await fetch("/api/faturamento/preview", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Não foi possível ler o arquivo enviado.");
      }

      setPreview(data as PreviewResponse);

      if (data.formato === "PDF_VALUPI_ATAK") {
        if (data.frigorificoSugeridoId) {
          setFrigorificoId(data.frigorificoSugeridoId);
        }
        if (data.anoMesSugerido && isValidYearMonth(data.anoMesSugerido)) {
          setAnoMes(data.anoMesSugerido);
        }
      } else if (data.formato === "EXCEL_CSV") {
        setMapeamento(data.mapeamentoSugerido);
      }
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setAnalisando(false);
    }
  };

  const handleTrocarFrigorifico = async (novoId: string) => {
    setFrigorificoId(novoId);
    // Se já carregou Excel/CSV, recarrega preview para aplicar mapeamento salvo do frigorífico
    if (arquivo && preview?.formato === "EXCEL_CSV" && novoId) {
      await analisarArquivo(arquivo, novoId);
    }
  };

  const handleConfirmarImportacao = async () => {
    if (!arquivo || !preview) return;
    if (!frigorificoId) {
      setErro("Selecione o frigorífico correspondente ao relatório.");
      return;
    }
    if (!isValidYearMonth(anoMes)) {
      setErro("Informe um mês de competência válido.");
      return;
    }
    if (
      preview.formato === "EXCEL_CSV" &&
      (!mapeamento ||
        mapeamento.colClienteNome === null ||
        mapeamento.colValor === null ||
        mapeamento.colDataEmissao === null)
    ) {
      setErro(
        "Mapeie pelo menos as colunas obrigatórias: Cliente (Nome), Data de Emissão e Valor."
      );
      return;
    }

    setImportando(true);
    setErro(null);

    try {
      const fd = new FormData();
      fd.append("arquivo", arquivo);
      fd.append("frigorificoId", frigorificoId);
      fd.append("anoMes", anoMes);
      if (preview.formato === "EXCEL_CSV" && mapeamento) {
        fd.append("mapeamentoJson", JSON.stringify(mapeamento));
      }

      const res = await fetch("/api/faturamento/importacoes", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao importar relatório.");
      }

      resetar();
      onImportado({
        id: data.id,
        anoMes: data.anoMes,
        qtdPendentes: data.qtdPendentes,
        qtdAutomaticos: data.qtdAutomaticos,
      });
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setImportando(false);
    }
  };

  const setColMap = (
    field: keyof Omit<MapeamentoColunasFaturamento, "linhaCabecalho">,
    val: string
  ) => {
    if (!mapeamento) return;
    setMapeamento({
      ...mapeamento,
      [field]: val === "" ? null : Number(val),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Importar Relatório de Faturamento do Frigorífico"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        {/* Cabeçalho */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Importar Relatório do Frigorífico
              </h2>
              <p className="text-xs text-slate-500">
                Suporta PDF da Valupi (Atak WRPAG024) ou planilhas Excel (.xlsx/.xls) e CSV de qualquer frigorífico
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              resetar();
              onClose();
            }}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Corpo */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Área de upload */}
          <div className="border-2 border-dashed border-slate-300 hover:border-blue-400 rounded-2xl p-6 text-center bg-slate-50/70 transition">
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,.xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) analisarArquivo(file);
              }}
            />

            {!arquivo ? (
              <div className="space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-blue-100/70 text-blue-600 flex items-center justify-center mx-auto">
                  <FileText className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-800">
                    Selecione o relatório enviado pelo frigorífico
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    PDF tabulado da Valupi (Provisão de Comissão) ou planilha Excel/CSV
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs px-4 py-2.5 rounded-xl shadow-xs transition cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>Escolher arquivo</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 text-left">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center shrink-0 text-blue-600">
                    {arquivo.name.toLowerCase().endsWith(".pdf") ? (
                      <FileText className="w-5 h-5" />
                    ) : (
                      <FileSpreadsheet className="w-5 h-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 truncate">
                      {arquivo.name}
                    </div>
                    <div className="text-xs text-slate-500">
                      {(arquivo.size / 1024).toFixed(1)} KB
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  disabled={analisando || importando}
                  className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                >
                  Trocar arquivo
                </button>
              </div>
            )}
          </div>

          {analisando && (
            <div className="py-8 flex flex-col items-center justify-center gap-2 text-slate-500 text-xs">
              <RefreshCw className="w-5 h-5 animate-spin text-blue-600" />
              <span>Lendo e validando o documento...</span>
            </div>
          )}

          {erro && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-xs font-medium flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{erro}</span>
            </div>
          )}

          {/* Configuração de Frigorífico e Competência */}
          {preview && !analisando && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mb-1.5">
                    <Building2 className="w-3.5 h-3.5 text-slate-500" />
                    <span>Frigorífico *</span>
                  </label>
                  <select
                    value={frigorificoId}
                    onChange={(e) => handleTrocarFrigorifico(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Selecione o frigorífico...</option>
                    {frigorificos.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.nomeFantasia}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mb-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-500" />
                    <span>Mês de Competência *</span>
                  </label>
                  <input
                    type="month"
                    value={anoMes}
                    onChange={(e) => setAnoMes(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Preview PDF Valupi / Atak */}
              {preview.formato === "PDF_VALUPI_ATAK" && (
                <div className="space-y-4">
                  <div
                    className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
                      preview.conferencia.confereTudo
                        ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                        : "bg-amber-50 border-amber-200 text-amber-900"
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {preview.conferencia.confereTudo ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                      )}
                      <div className="text-xs space-y-0.5">
                        <div className="font-bold">
                          {preview.conferencia.confereTudo
                            ? "Leitura 100% conferida com os totais do PDF"
                            : "PDF lido com divergência nos totais — verifique as linhas"}
                        </div>
                        <div className="opacity-85">
                          <strong>{preview.conferencia.qtdExtraida}</strong> títulos lidos em{" "}
                          {preview.paginasLidas} página(s) &bull; Total:{" "}
                          <strong>{formatCurrency(preview.conferencia.totalExtraido)}</strong>
                          {preview.periodoInicioStr && preview.periodoFimStr
                            ? ` • Período: ${formatYmdBr(preview.periodoInicioStr)} a ${formatYmdBr(preview.periodoFimStr)}`
                            : ""}
                        </div>
                        {(preview.qtdDevolucoes > 0 || preview.qtdCanceladas > 0) && (
                          <div className="text-[11px] pt-0.5">
                            {preview.qtdDevolucoes > 0 && (
                              <span className="mr-2 font-semibold">
                                • {preview.qtdDevolucoes} devolução(ões)/ADE abatida(s)
                              </span>
                            )}
                            {preview.qtdCanceladas > 0 && (
                              <span className="font-semibold">
                                • {preview.qtdCanceladas} título(s) cancelado(s) marcado(s) como ignorado(s)
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Amostra das primeiras linhas */}
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                      Amostra dos títulos extraídos (primeiros {preview.amostraLinhas.length})
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50/70 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
                            <th className="py-2 px-3">Emissão</th>
                            <th className="py-2 px-3">Título</th>
                            <th className="py-2 px-3">Cli./For.</th>
                            <th className="py-2 px-3">Cliente</th>
                            <th className="py-2 px-3 text-right">Valor</th>
                            <th className="py-2 px-3">Situação</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {preview.amostraLinhas.map((l) => (
                            <tr key={l.ordemLinha}>
                              <td className="py-1.5 px-3 whitespace-nowrap">
                                {formatYmdBr(l.dataEmissaoYmd)}
                              </td>
                              <td className="py-1.5 px-3 font-mono font-semibold whitespace-nowrap">
                                {l.titulo}
                              </td>
                              <td className="py-1.5 px-3 font-mono text-slate-500">
                                {l.codigoClienteExterno || "—"}
                              </td>
                              <td className="py-1.5 px-3 font-medium text-slate-800">
                                {l.clienteNomeArquivo}
                              </td>
                              <td className="py-1.5 px-3 text-right font-semibold whitespace-nowrap">
                                {formatCurrency(l.valorFaturado)}
                              </td>
                              <td className="py-1.5 px-3 text-slate-500">
                                {l.situacaoArquivo || "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* Preview e Mapeador de Colunas Excel/CSV */}
              {preview.formato === "EXCEL_CSV" && mapeamento && (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 text-xs text-blue-900">
                    <strong>Mapeamento de Colunas ({preview.abaNome} • {preview.totalLinhasBrutas} linhas)</strong>
                    <p className="text-[11px] text-blue-700 mt-0.5">
                      {preview.possuiMapeamentoSalvo
                        ? "Carregamos automaticamente o último mapeamento salvo para este frigorífico. Confira se está correto."
                        : "Indique qual coluna da planilha corresponde a cada campo. Este layout será salvo automaticamente para este frigorífico."}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    {[
                      { key: "colClienteNome" as const, label: "Cliente (Nome) *" },
                      { key: "colDataEmissao" as const, label: "Data de Emissão *" },
                      { key: "colValor" as const, label: "Valor Faturado *" },
                      { key: "colTitulo" as const, label: "Nº NF / Título" },
                      { key: "colCodigoCliente" as const, label: "Código Cliente" },
                      { key: "colClienteCnpj" as const, label: "CNPJ Cliente" },
                      { key: "colDataVencimento" as const, label: "Vencimento" },
                      { key: "colPesoKg" as const, label: "Peso (kg)" },
                      { key: "colSituacao" as const, label: "Situação / Status" },
                    ].map((campo) => (
                      <div key={campo.key}>
                        <label className="block font-semibold text-slate-700 mb-1">
                          {campo.label}
                        </label>
                        <select
                          value={mapeamento[campo.key] ?? ""}
                          onChange={(e) => setColMap(campo.key, e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800"
                        >
                          <option value="">— Não usar —</option>
                          {preview.cabecalhos.map((h, idx) => (
                            <option key={idx} value={idx}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>

                  <div className="border border-slate-200 rounded-xl overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200">
                          {preview.cabecalhos.map((h, idx) => (
                            <th key={idx} className="py-2 px-2.5 font-bold text-slate-600 whitespace-nowrap">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {preview.amostraLinhas.slice(0, 5).map((row, rIdx) => (
                          <tr key={rIdx}>
                            {row.map((cell, cIdx) => (
                              <td key={cIdx} className="py-1.5 px-2.5 text-slate-600 whitespace-nowrap max-w-[180px] truncate">
                                {cell || "—"}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Rodapé */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500">
            Após importar, o sistema executa o de-para automático e abre a tela de conferência.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                resetar();
                onClose();
              }}
              disabled={importando}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200/70 rounded-xl transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmarImportacao}
              disabled={!preview || analisando || importando || !frigorificoId}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-xl shadow-xs transition disabled:opacity-50 cursor-pointer"
            >
              {importando ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Importando e conciliando...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Importar e Fazer De-Para</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
