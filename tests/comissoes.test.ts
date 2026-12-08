import test from "node:test";
import assert from "node:assert/strict";
import {
  isValidYearMonth,
  getCurrentYearMonthSaoPaulo,
  shiftYearMonth,
  getMonthRangeSaoPaulo,
} from "../src/lib/date-utils.ts";
import {
  DEFAULT_COMISSAO_PERCENTUAL,
  normalizarPercentualComissao,
  formatPercentualComissao,
  calcularValorComissao,
  gerarNomeArquivoComissaoPdf,
  compilarRelatorioComissoes,
} from "../src/lib/comissoes.ts";
import { gerarHtmlImpressaoA4Comissao } from "../src/lib/comissao-pdf.ts";

test("Helpers de competência mensal (YYYY-MM) em America/Sao_Paulo", () => {
  assert.equal(isValidYearMonth("2026-12"), true);
  assert.equal(isValidYearMonth("2026-01"), true);
  assert.equal(isValidYearMonth("2026-13"), false);
  assert.equal(isValidYearMonth("2026-00"), false);
  assert.equal(isValidYearMonth("26-12"), false);
  assert.equal(isValidYearMonth(""), false);

  // 2026-12-01T01:30:00Z = 2026-11-30 22:30 BRT -> ainda é novembro!
  assert.equal(
    getCurrentYearMonthSaoPaulo(new Date("2026-12-01T01:30:00.000Z")),
    "2026-11"
  );
  // 2026-12-01T03:00:00Z = 2026-12-01 00:00 BRT -> já é dezembro!
  assert.equal(
    getCurrentYearMonthSaoPaulo(new Date("2026-12-01T03:00:00.000Z")),
    "2026-12"
  );

  // Virada de ano
  assert.equal(shiftYearMonth("2026-01", -1), "2025-12");
  assert.equal(shiftYearMonth("2026-12", 1), "2027-01");
  assert.equal(shiftYearMonth("2026-06", -6), "2025-12");

  // Fevereiro normal (28 dias) e bissexto (29 dias)
  const fev2026 = getMonthRangeSaoPaulo("2026-02");
  assert.equal(fev2026.inicioStr, "2026-02-01");
  assert.equal(fev2026.fimStr, "2026-02-28");
  assert.equal(fev2026.inicio.toISOString(), "2026-02-01T03:00:00.000Z");
  assert.equal(fev2026.fim.toISOString(), "2026-03-01T02:59:59.999Z");
  assert.equal(fev2026.labelCurto, "02/2026");

  const fev2028 = getMonthRangeSaoPaulo("2028-02");
  assert.equal(fev2028.fimStr, "2028-02-29");

  const abr2026 = getMonthRangeSaoPaulo("2026-04");
  assert.equal(abr2026.fimStr, "2026-04-30");

  const dez2026 = getMonthRangeSaoPaulo("2026-12");
  assert.equal(dez2026.fimStr, "2026-12-31");
});

test("Normalização, formatação e cálculo preciso de comissão com Decimal", () => {
  assert.equal(DEFAULT_COMISSAO_PERCENTUAL, 1.5);
  assert.equal(normalizarPercentualComissao(1.5), 1.5);
  assert.equal(normalizarPercentualComissao("1,5%"), 1.5);
  assert.equal(normalizarPercentualComissao("2.256"), 2.26);
  assert.equal(normalizarPercentualComissao(0), 0);
  assert.equal(normalizarPercentualComissao(100), 100);
  assert.equal(normalizarPercentualComissao(-0.5), null);
  assert.equal(normalizarPercentualComissao(100.1), null);
  assert.equal(normalizarPercentualComissao("abc"), null);
  assert.equal(normalizarPercentualComissao(""), null);

  assert.equal(formatPercentualComissao(1.5), "1,5%");
  assert.equal(formatPercentualComissao(2), "2%");
  assert.equal(formatPercentualComissao(1.75), "1,75%");

  // 10.000 * 1,5% = 150,00
  assert.equal(calcularValorComissao(10000, 1.5), 150);
  // Caso de precisão decimal (evita erro de ponto flutuante binário)
  assert.equal(calcularValorComissao(333.33, 1.5), 5);
  // 1000.33 * 1.5% = 15.00495 -> 15.00
  assert.equal(calcularValorComissao(1000.33, 1.5), 15);
  // 1000.34 * 1.5% = 15.0051 -> 15.01 (ROUND_HALF_UP)
  assert.equal(calcularValorComissao(1000.34, 1.5), 15.01);
  // Valores zerados ou negativos
  assert.equal(calcularValorComissao(0, 1.5), 0);
  assert.equal(calcularValorComissao(500, 0), 0);
});

test("Geração de nome de arquivo PDF sanitizado por vendedor, frigorífico e mês", () => {
  assert.equal(
    gerarNomeArquivoComissaoPdf("Carlos Eduardo Silva", "2026-12"),
    "comissao-carlos-eduardo-silva-2026-12.pdf"
  );
  assert.equal(
    gerarNomeArquivoComissaoPdf("João Ângelo / Sul", "2026-02"),
    "comissao-joao-angelo-sul-2026-02.pdf"
  );
  assert.equal(
    gerarNomeArquivoComissaoPdf("Carlos Eduardo Silva", "2026-12", "Frigorífico São José"),
    "comissao-carlos-eduardo-silva-frigorifico-sao-jose-2026-12.pdf"
  );
});

test("Compilação mensal de comissões: filtra confirmados do mês, inclui inativo com venda e ordena corretamente", () => {
  const vendedores = [
    { id: "v1", nome: "Carlos Silva", telefone: "(11) 99999-1111", ativo: true, percentualComissao: 1.5 },
    { id: "v2", nome: "Ana Paula", telefone: null, ativo: true, percentualComissao: 2.0 },
    { id: "v3", nome: "Bruno Sem Venda", telefone: null, ativo: true, percentualComissao: 1.5 },
    { id: "v4", nome: "Antigo Inativo Com Venda", telefone: null, ativo: false, percentualComissao: 1.5 },
    { id: "v5", nome: "Antigo Inativo Sem Venda", telefone: null, ativo: false, percentualComissao: 1.5 },
  ];

  const pedidos = [
    // v1: 2 pedidos confirmados em 12/2026
    {
      id: "p1",
      numero: "PED-0002",
      status: "CONFIRMADO",
      totalEstimado: 10000,
      pesoInformadoKg: 400,
      dataConfirmacao: "2026-12-15T14:00:00.000Z",
      vendedorId: "v1",
      cliente: { razaoSocialOuNome: "Açougue Central LTDA", nomeFantasia: "Açougue Central" },
      frigorifico: { nomeFantasia: "Frig Sul" },
    },
    {
      id: "p2",
      numero: "PED-0001",
      status: "CONFIRMADO",
      totalEstimado: 5000,
      pesoInformadoKg: 200.5,
      dataConfirmacao: "2026-12-01T03:05:00.000Z", // 01/12 00:05 BRT -> entra em 12/2026
      vendedorId: "v1",
      cliente: { razaoSocialOuNome: "Mercado Bom Preço", nomeFantasia: null },
      frigorifico: { nomeFantasia: "Frig Norte" },
    },
    // v1: rascunho e cancelado devem ser ignorados
    {
      id: "p3",
      numero: "PED-0003",
      status: "RASCUNHO",
      totalEstimado: 99999,
      pesoInformadoKg: 500,
      dataConfirmacao: "2026-12-10T14:00:00.000Z",
      vendedorId: "v1",
      cliente: { razaoSocialOuNome: "X", nomeFantasia: "X" },
      frigorifico: { nomeFantasia: "Y" },
    },
    {
      id: "p4",
      numero: "PED-0004",
      status: "CANCELADO",
      totalEstimado: 50000,
      pesoInformadoKg: 300,
      dataConfirmacao: "2026-12-12T14:00:00.000Z",
      vendedorId: "v1",
      cliente: { razaoSocialOuNome: "X", nomeFantasia: "X" },
      frigorifico: { nomeFantasia: "Y" },
    },
    // v1: pedido confirmado em 30/11 às 23:30 BRT (01/12 02:30 UTC) -> NÃO entra em 12/2026!
    {
      id: "p5",
      numero: "PED-0000",
      status: "CONFIRMADO",
      totalEstimado: 8000,
      pesoInformadoKg: 100,
      dataConfirmacao: "2026-12-01T02:30:00.000Z",
      vendedorId: "v1",
      cliente: { razaoSocialOuNome: "Fora do Mês", nomeFantasia: "Fora do Mês" },
      frigorifico: { nomeFantasia: "Frig Sul" },
    },
    // v2: 1 pedido maior (20.000 * 2% = 400) -> deve aparecer primeiro
    {
      id: "p6",
      numero: "PED-0010",
      status: "CONFIRMADO",
      totalEstimado: 20000,
      pesoInformadoKg: 750,
      dataConfirmacao: "2026-12-20T18:00:00.000Z",
      vendedorId: "v2",
      cliente: { razaoSocialOuNome: "Supermercado Alfa", nomeFantasia: "Super Alfa" },
      frigorifico: { nomeFantasia: "Frig Sul" },
    },
    // v4 (inativo): tem venda no mês -> deve aparecer no relatório
    {
      id: "p7",
      numero: "PED-0011",
      status: "CONFIRMADO",
      totalEstimado: 2000,
      pesoInformadoKg: null,
      dataConfirmacao: "2026-12-05T15:00:00.000Z",
      vendedorId: "v4",
      cliente: { razaoSocialOuNome: "Casa de Carnes Beta", nomeFantasia: null },
      frigorifico: { nomeFantasia: "Frig Norte" },
    },
  ];

  const relatorio = compilarRelatorioComissoes({
    anoMes: "2026-12",
    vendedores,
    pedidos,
  });

  // v5 (inativo sem vendas) é omitido; restam v2, v1, v4, v3
  assert.equal(relatorio.vendedores.length, 4);
  assert.deepEqual(
    relatorio.vendedores.map((v) => v.vendedorId),
    ["v2", "v1", "v4", "v3"]
  );

  // Totais consolidados: 20000 + 15000 + 2000 = 37000
  assert.equal(relatorio.totais.totalVendas, 37000);
  // Comissões: 400 (v2 2%) + 225 (v1 1.5%) + 30 (v4 1.5%) = 655
  assert.equal(relatorio.totais.totalComissoes, 655);
  assert.equal(relatorio.totais.totalPedidos, 4);
  assert.equal(relatorio.totais.totalPesoKg, 1350.5);
  assert.equal(relatorio.totais.qtdVendedoresComVendas, 3);
  assert.equal(relatorio.totais.qtdVendedoresAtivos, 3);

  // Pedidos de v1 ordenados cronologicamente por dataConfirmacao
  const v1 = relatorio.vendedores.find((v) => v.vendedorId === "v1")!;
  assert.equal(v1.qtdPedidos, 2);
  assert.equal(v1.totalVendas, 15000);
  assert.equal(v1.valorComissao, 225);
  assert.deepEqual(
    v1.pedidos.map((p) => p.numero),
    ["PED-0001", "PED-0002"]
  );

  // HTML de impressão A4 contém dados essenciais do vendedor e dos pedidos
  const html = gerarHtmlImpressaoA4Comissao({
    anoMes: relatorio.anoMes,
    labelMesAno: relatorio.labelMesAno,
    labelCurto: relatorio.labelCurto,
    inicioStr: relatorio.inicioStr,
    fimStr: relatorio.fimStr,
    dataGeracao: "2026-12-31T15:00:00.000Z",
    vendedor: v1,
  });
  assert.ok(html.includes("Relatório de Comissões"));
  assert.ok(html.includes("Carlos Silva"));
  assert.ok(html.includes("PED-0001"));
  assert.ok(html.includes("Açougue Central"));
  assert.ok(html.includes("1,5%"));
});

test("Filtro por frigorífico específico isola pedidos, totais e exibe frigorífico no documento A4", () => {
  const vendedores = [
    { id: "v1", nome: "Carlos Silva", telefone: null, ativo: true, percentualComissao: 1.5 },
  ];

  const pedidos = [
    {
      id: "p1",
      numero: "PED-0101",
      status: "CONFIRMADO",
      totalEstimado: 10000,
      pesoInformadoKg: 400,
      dataConfirmacao: "2026-12-10T14:00:00.000Z",
      vendedorId: "v1",
      frigorificoId: "f-sul",
      cliente: { razaoSocialOuNome: "Açougue A", nomeFantasia: "Açougue A" },
      frigorifico: { id: "f-sul", nomeFantasia: "Frig Sul" },
    },
    {
      id: "p2",
      numero: "PED-0102",
      status: "CONFIRMADO",
      totalEstimado: 6000,
      pesoInformadoKg: 250,
      dataConfirmacao: "2026-12-12T14:00:00.000Z",
      vendedorId: "v1",
      frigorificoId: "f-norte",
      cliente: { razaoSocialOuNome: "Açougue B", nomeFantasia: "Açougue B" },
      frigorifico: { id: "f-norte", nomeFantasia: "Frig Norte" },
    },
  ];

  const relatorioFrigSul = compilarRelatorioComissoes({
    anoMes: "2026-12",
    vendedores,
    pedidos,
    frigorificoSelecionado: { id: "f-sul", nomeFantasia: "Frig Sul" },
  });

  assert.equal(relatorioFrigSul.frigorificoSelecionado?.nomeFantasia, "Frig Sul");
  assert.equal(relatorioFrigSul.totais.totalPedidos, 1);
  assert.equal(relatorioFrigSul.totais.totalVendas, 10000);
  assert.equal(relatorioFrigSul.totais.totalComissoes, 150);

  const v1 = relatorioFrigSul.vendedores[0];
  assert.deepEqual(
    v1.pedidos.map((p) => p.numero),
    ["PED-0101"]
  );

  const html = gerarHtmlImpressaoA4Comissao({
    anoMes: relatorioFrigSul.anoMes,
    labelMesAno: relatorioFrigSul.labelMesAno,
    labelCurto: relatorioFrigSul.labelCurto,
    inicioStr: relatorioFrigSul.inicioStr,
    fimStr: relatorioFrigSul.fimStr,
    dataGeracao: "2026-12-31T15:00:00.000Z",
    frigorificoNome: relatorioFrigSul.frigorificoSelecionado?.nomeFantasia,
    vendedor: v1,
  });
  assert.ok(html.includes("Frigorífico: Frig Sul"));
  assert.ok(html.includes("PED-0101"));
  assert.ok(!html.includes("PED-0102"));
});
