import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  filterProdutos,
  formatProdutoOptionLabel,
  normalizeProdutoText,
  type ProdutoSearchable,
} from "../src/lib/produto-search.ts";

const sampleProdutos: ProdutoSearchable[] = [
  {
    id: "1",
    codigo: "101",
    nome: "Picanha Bovina Resfriada",
    embalagem: "Vácuo 1,2kg",
    unidade: "kg",
  },
  {
    id: "2",
    codigo: "205",
    nome: "Coração de Alcatra",
    embalagem: "Caixa 20kg",
    unidade: "cx",
  },
  {
    id: "3",
    codigo: "1010",
    nome: "Contra Filé Maturado",
    embalagem: null,
    unidade: "kg",
  },
  {
    id: "4",
    codigo: "310",
    nome: "Fraldinha Especial",
    embalagem: "Peça",
    unidade: "pc",
  },
];

describe("produto-search", () => {
  it("normaliza texto removendo acentos, maiúsculas e espaços extras", () => {
    assert.equal(normalizeProdutoText("  Coração   Bovino "), "coracao bovino");
    assert.equal(normalizeProdutoText(null), "");
    assert.equal(normalizeProdutoText(undefined), "");
  });

  it("formata o rótulo do produto com e sem embalagem", () => {
    assert.equal(
      formatProdutoOptionLabel(sampleProdutos[0]),
      "[101] Picanha Bovina Resfriada (kg) • Emb: Vácuo 1,2kg"
    );
    assert.equal(
      formatProdutoOptionLabel(sampleProdutos[2]),
      "[1010] Contra Filé Maturado (kg)"
    );
  });

  it("retorna toda a lista quando a busca está vazia", () => {
    assert.deepEqual(filterProdutos(sampleProdutos, ""), sampleProdutos);
    assert.deepEqual(filterProdutos(sampleProdutos, "   "), sampleProdutos);
  });

  it("filtra por nome ignorando acentos e maiúsculas", () => {
    const res = filterProdutos(sampleProdutos, "coracao");
    assert.equal(res.length, 1);
    assert.equal(res[0].id, "2");
  });

  it("filtra por múltiplos termos combinando nome e embalagem", () => {
    const res = filterProdutos(sampleProdutos, "picanha vacuo");
    assert.equal(res.length, 1);
    assert.equal(res[0].id, "1");
  });

  it("prioriza código exato antes de prefixo de código", () => {
    const res = filterProdutos(sampleProdutos, "101");
    assert.deepEqual(
      res.map((p) => p.codigo),
      ["101", "1010"]
    );
  });

  it("retorna lista vazia quando nenhum produto corresponde", () => {
    const res = filterProdutos(sampleProdutos, "linguica toscana");
    assert.equal(res.length, 0);
  });
});
