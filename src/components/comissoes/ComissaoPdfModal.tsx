"use client";

import { useState } from "react";
import {
  FileText,
  Download,
  Printer,
  Check,
  AlertTriangle,
  RefreshCw,
  X,
} from "lucide-react";

interface ComissaoPdfModalProps {
  open: boolean;
  onClose: () => void;
  vendedorNome: string;
  frigorificoNome?: string | null;
  labelMesAno: string;
  qtdPedidos: number;
  loading: boolean;
  erroGeracao: string | null;
  previewUrls: string[];
  pdfBlob: Blob | null;
  nomeArquivoPdf: string;
  onImprimirA4: () => void;
}

export function ComissaoPdfModal({
  open,
  onClose,
  vendedorNome,
  frigorificoNome,
  labelMesAno,
  qtdPedidos,
  loading,
  erroGeracao,
  previewUrls,
  pdfBlob,
  nomeArquivoPdf,
  onImprimirA4,
}: ComissaoPdfModalProps) {
  const [feedback, setFeedback] = useState<string | null>(null);
  const [erroAcao, setErroAcao] = useState<string | null>(null);

  if (!open) return null;

  const erroExibido = erroAcao || erroGeracao;

  const handleBaixarPdf = () => {
    if (!pdfBlob) return;
    setErroAcao(null);
    try {
      const url = URL.createObjectURL(pdfBlob);
      const link = document.createElement("a");
      link.href = url;
      link.download = nomeArquivoPdf;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      setFeedback("Download do PDF iniciado!");
    } catch {
      setErroAcao("Não foi possível baixar o arquivo PDF.");
    }
  };

  const handleImprimir = () => {
    setErroAcao(null);
    try {
      onImprimirA4();
    } catch (err) {
      setErroAcao((err as Error).message || "Falha ao abrir janela de impressão.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`Relatório de Comissões — ${vendedorNome}`}
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        {/* Cabeçalho */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 truncate">
                Relatório de Comissão &bull; {vendedorNome}
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {labelMesAno}
                {frigorificoNome ? ` • Frigorífico: ${frigorificoNome}` : ""} &bull;{" "}
                {qtdPedidos}{" "}
                {qtdPedidos === 1 ? "pedido confirmado" : "pedidos confirmados"}
                {previewUrls.length > 0
                  ? ` • ${previewUrls.length} ${
                      previewUrls.length === 1 ? "página A4" : "páginas A4"
                    }`
                  : ""}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
            title="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Barra de ações */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleBaixarPdf}
              disabled={loading || !pdfBlob}
              className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs px-4 py-2 rounded-xl shadow-xs transition disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Baixar PDF</span>
            </button>

            <button
              type="button"
              onClick={handleImprimir}
              disabled={loading}
              className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-semibold text-xs px-4 py-2 rounded-xl transition disabled:opacity-50 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir Folha A4</span>
            </button>
          </div>

          <span className="text-[11px] font-mono text-slate-400 truncate max-w-full">
            {nomeArquivoPdf}
          </span>
        </div>

        {/* Feedback / Erro */}
        {feedback && (
          <div className="mx-5 mt-3 bg-emerald-50 border border-emerald-200 text-emerald-800 px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{feedback}</span>
          </div>
        )}
        {erroExibido && (
          <div className="mx-5 mt-3 bg-red-50 border border-red-200 text-red-700 px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{erroExibido}</span>
          </div>
        )}

        {/* Área de pré-visualização A4 */}
        <div className="flex-1 overflow-y-auto bg-slate-100 p-4 sm:p-6">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500 text-sm">
              <RefreshCw className="w-6 h-6 animate-spin text-blue-600" />
              <span>Gerando documento A4 timbrado...</span>
            </div>
          ) : previewUrls.length === 0 ? (
            <div className="py-16 text-center text-slate-500 text-sm">
              Não foi possível gerar a pré-visualização. Tente usar &ldquo;Imprimir Folha A4&rdquo;.
            </div>
          ) : (
            <div className="space-y-5 max-w-2xl mx-auto">
              {previewUrls.map((url, idx) => (
                <div
                  key={idx}
                  className="bg-white rounded-lg shadow-md border border-slate-200 overflow-hidden"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={url}
                    alt={`Página ${idx + 1} do relatório de comissão de ${vendedorNome}`}
                    className="w-full h-auto block"
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Rodapé */}
        <div className="px-5 py-3 bg-white border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
          <span>
            Baixe o arquivo PDF para enviar ao vendedor ou ao frigorífico para conferência.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
