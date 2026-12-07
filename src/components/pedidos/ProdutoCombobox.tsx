"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { Search, ChevronDown, X, Check } from "lucide-react";
import {
  filterProdutos,
  formatProdutoOptionLabel,
  type ProdutoSearchable,
} from "@/lib/produto-search.ts";

interface ProdutoComboboxProps {
  produtos: ProdutoSearchable[];
  value: string;
  onChange: (produtoId: string) => void;
  placeholder?: string;
  disabled?: boolean;
}

export function ProdutoCombobox({
  produtos,
  value,
  onChange,
  placeholder = "Buscar por código, nome ou selecionar...",
  disabled = false,
}: ProdutoComboboxProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [aberto, setAberto] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const produtoSelecionado = useMemo(
    () => produtos.find((p) => p.id === value) ?? null,
    [produtos, value]
  );

  const filtrados = useMemo(
    () => filterProdutos(produtos, query),
    [produtos, query]
  );

  const activeHighlight =
    filtrados.length === 0
      ? 0
      : Math.min(highlightedIndex, filtrados.length - 1);

  // Fecha o dropdown ao clicar fora
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setAberto(false);
        setQuery("");
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const abrirEBucar = () => {
    if (disabled) return;
    setAberto(true);
    setHighlightedIndex(0);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const selecionarProduto = (produtoId: string) => {
    onChange(produtoId);
    setAberto(false);
    setQuery("");
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!aberto) {
      if (e.key === "ArrowDown" || e.key === "Enter") {
        e.preventDefault();
        setAberto(true);
        setHighlightedIndex(0);
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filtrados.length === 0 ? 0 : Math.min(prev + 1, filtrados.length - 1)
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const escolhido = filtrados[activeHighlight];
      if (escolhido) {
        selecionarProduto(escolhido.id);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setAberto(false);
      setQuery("");
    }
  };

  return (
    <div ref={containerRef} className="relative">
      {!aberto && produtoSelecionado ? (
        <button
          type="button"
          disabled={disabled}
          onClick={abrirEBucar}
          title={formatProdutoOptionLabel(produtoSelecionado)}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg hover:border-slate-400 focus:outline-hidden focus:ring-2 focus:ring-blue-500 font-medium text-slate-900 text-left transition cursor-pointer disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
        >
          <span className="truncate">
            {formatProdutoOptionLabel(produtoSelecionado)}
          </span>
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </button>
      ) : (
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
          <input
            ref={inputRef}
            type="text"
            disabled={disabled}
            value={query}
            onFocus={() => {
              if (!disabled) {
                setAberto(true);
                setHighlightedIndex(0);
              }
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setHighlightedIndex(0);
              if (!aberto) setAberto(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              produtoSelecionado
                ? formatProdutoOptionLabel(produtoSelecionado)
                : placeholder
            }
            className="w-full pl-8 pr-8 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500 font-medium text-slate-900 placeholder:text-slate-400 disabled:bg-slate-100 disabled:text-slate-400"
          />
          <div className="absolute right-2 flex items-center">
            {query ? (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setHighlightedIndex(0);
                  inputRef.current?.focus();
                }}
                className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                title="Limpar busca"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                tabIndex={-1}
                disabled={disabled}
                onClick={() => {
                  if (aberto) {
                    setAberto(false);
                    setQuery("");
                  } else {
                    abrirEBucar();
                  }
                }}
                className="p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer disabled:cursor-not-allowed"
                title={aberto ? "Fechar lista" : "Abrir lista de produtos"}
              >
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    aberto ? "rotate-180" : ""
                  }`}
                />
              </button>
            )}
          </div>
        </div>
      )}

      {aberto && !disabled && (
        <div className="absolute z-30 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
            {filtrados.length === 0 ? (
              <div className="px-3 py-3 text-xs text-slate-500">
                {query.trim()
                  ? `Nenhum produto encontrado para "${query.trim()}".`
                  : "Nenhum produto disponível para este frigorífico."}
              </div>
            ) : (
              filtrados.map((p, idx) => {
                const isSelected = p.id === value;
                const isHighlighted = idx === activeHighlight;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => selecionarProduto(p.id)}
                    className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 transition cursor-pointer ${
                      isHighlighted
                        ? "bg-blue-50 text-blue-950"
                        : isSelected
                        ? "bg-slate-50 text-slate-900"
                        : "text-slate-800 hover:bg-slate-50"
                    }`}
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-mono font-semibold text-slate-500 mr-1.5">
                        [{p.codigo}]
                      </span>
                      <span className="font-medium">{p.nome}</span>
                      <span className="text-slate-500 ml-1">({p.unidade})</span>
                      {p.embalagem && (
                        <span className="text-slate-400 ml-1">
                          • Emb: {p.embalagem}
                        </span>
                      )}
                    </div>
                    {isSelected && (
                      <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    )}
                  </button>
                );
              })
            )}
          </div>
          <div className="px-3 py-1 bg-slate-50 border-t border-slate-100 text-[10px] text-slate-400 flex items-center justify-between">
            <span>{filtrados.length} produto(s)</span>
            <span>↑↓ navegar • Enter selecionar</span>
          </div>
        </div>
      )}
    </div>
  );
}
