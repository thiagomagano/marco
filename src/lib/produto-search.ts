export interface ProdutoSearchable {
  id: string;
  codigo: string;
  nome: string;
  embalagem?: string | null;
  unidade: string;
}

/**
 * Remove acentos, converte para minúsculas e normaliza espaços.
 */
export function normalizeProdutoText(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Formata o rótulo padrão de exibição do produto no seletor.
 */
export function formatProdutoOptionLabel(produto: ProdutoSearchable): string {
  const emb = produto.embalagem ? ` • Emb: ${produto.embalagem}` : "";
  return `[${produto.codigo}] ${produto.nome} (${produto.unidade})${emb}`;
}

/**
 * Filtra e ordena produtos em memória por código, nome, embalagem ou unidade.
 * Busca insensível a maiúsculas/minúsculas e acentos, exigindo todos os termos digitados.
 */
export function filterProdutos<T extends ProdutoSearchable>(
  produtos: T[],
  query: string
): T[] {
  const normQuery = normalizeProdutoText(query);
  if (!normQuery) return produtos;

  const terms = normQuery.split(" ").filter(Boolean);
  if (terms.length === 0) return produtos;

  const matched = produtos.filter((p) => {
    const haystack = normalizeProdutoText(
      `${p.codigo} ${p.nome} ${p.embalagem ?? ""} ${p.unidade}`
    );
    return terms.every((term) => haystack.includes(term));
  });

  const scoreProduto = (p: T): number => {
    const codigo = normalizeProdutoText(p.codigo);
    const nome = normalizeProdutoText(p.nome);
    if (codigo === normQuery) return 0;
    if (codigo.startsWith(normQuery)) return 1;
    if (nome.startsWith(normQuery)) return 2;
    if (nome.includes(normQuery)) return 3;
    return 4;
  };

  return [...matched].sort((a, b) => scoreProduto(a) - scoreProduto(b));
}
