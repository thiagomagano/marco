import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import * as XLSX from "xlsx";
import {
  parsePdfValupiAtak,
  parseValorBrasileiro,
  extrairNotaEParcelaDoTitulo,
} from "../src/lib/pdf-valupi-parser.ts";
import {
  lerPreviewPlanilhaFaturamento,
  extrairLinhasPlanilhaFaturamento,
} from "../src/lib/planilha-faturamento-parser.ts";
import {
  normalizarNomeClienteParaMatch,
  compactarNomeCliente,
  conciliarLinhasFaturamento,
  compilarComissoesRealizadas,
} from "../src/lib/conciliacao-faturamento.ts";
import {
  gerarHtmlImpressaoA4ComissaoRealizada,
  gerarNomeArquivoComissaoRealizadaPdf,
} from "../src/lib/comissao-pdf.ts";

test("Parser PDF Valupi/Atak (WRPAG024) extrai títulos, cancelados, devoluções ADE e valida checksum", () => {
  const pdfPath = path.resolve("importacao/modelo_comissao_valupi.pdf");
  if (fs.existsSync(pdfPath)) {
    const buffer = fs.readFileSync(pdfPath);
    const result = parsePdfValupiAtak(buffer);

    assert.equal(result.formato, "PDF_VALUPI_ATAK");
    assert.equal(result.paginasLidas, 2);
    assert.equal(result.frigorificoCnpjArquivo, "08.949.975/0001-72");
    assert.equal(result.anoMesSugerido, "2026-11");
    assert.equal(result.periodoInicioStr, "2026-11-01");
    assert.equal(result.periodoFimStr, "2026-11-30");

    assert.equal(result.conferencia.qtdExtraida, 55);
    assert.equal(result.conferencia.qtdDeclarada, 55);
    assert.equal(result.conferencia.totalExtraido, 209258.17);
    assert.equal(result.conferencia.totalDeclarado, 209258.17);
    assert.equal(result.conferencia.confereTudo, true);

    const cancelado = result.linhas.find((l) => l.titulo === "200-NE-006-41802-1");
    assert.ok(cancelado);
    assert.equal(cancelado.tipoSugerido, "IGNORADA");

    const devolucao = result.linhas.find((l) => l.titulo === "200-ADE-006-42251-1");
    assert.ok(devolucao);
    assert.equal(devolucao.tipoSugerido, "DEVOLUCAO");
    assert.equal(devolucao.valorFaturado, -3386.5);
    return;
  }

  // Fallback sintético (quando o PDF real com dados confidenciais não está no repositório)
  const contentStream = [
    "BT",
    "1 0 0 1 21 -29.1 Tm (VALUPI - SANTO CRISTO) Tj 687.75 0 Td (08.949.975/0001-72) Tj",
    "1 0 0 1 18 -92 Tm (Título) Tj 104.5 0 Td (Nosso número) Tj 80 0 Td (Cli./For.) Tj 42.75 0 Td (Nome) Tj 239.25 0 Td (Vencimento) Tj -66 0 Td (Emissão) Tj",
    "1 0 0 1 18 -116 Tm (200-NE-006-41487-1) Tj 104.5 0 Td (34668203476824544) Tj 80 0 Td ( 40927) Tj 42.75 0 Td (SPADER DISTRIB DE ALIMENTOS LTDA) Tj 238.5 0 Td (01/12/26) Tj 133.5 0 Td (Aberto) Tj -199.5 0 Td (10/11/26) Tj 375.5 0 Td ( 380,59 ) Tj -61.65 0 Td ( 2,500 ) Tj -158.7 0 Td ( 15.223,61 ) Tj 97.35 0 Td (TRECINC) Tj",
    "1 0 0 1 18 -127 Tm (200-NE-006-41802-1) Tj 184.5 0 Td ( 40486) Tj 42.75 0 Td (GRANNERO PRESUNTO CRU LTDA) Tj 238.5 0 Td (08/12/26) Tj 133.5 0 Td (Cancelado) Tj -199.5 0 Td (17/11/26) Tj 375.5 0 Td ( 0,00 ) Tj -61.65 0 Td ( 0,000 ) Tj -158.7 0 Td ( 0,00 ) Tj 97.35 0 Td (TRECINC) Tj",
    "1 0 0 1 18 -138 Tm (200-ADE-006-42251-1) Tj 184.5 0 Td ( 40486) Tj 42.75 0 Td (GRANNERO PRESUNTO CRU LTDA) Tj 238.5 0 Td (27/12/26) Tj 133.5 0 Td (Liquidado) Tj -199.5 0 Td (27/11/26) Tj 375.5 0 Td (\\(81,24\\)) Tj -61.65 0 Td (\\(2,399\\)) Tj -158.7 0 Td (\\(3.386,50\\)) Tj 97.35 0 Td (TRECAD) Tj",
    "1 0 0 1 18 -160 Tm (Qtde.de títulos: 3) Tj 250 0 Td (Total do vendedor 15032:) Tj 200 0 Td ( 11.837,11 ) Tj 120 0 Td ( 299,35 ) Tj",
    "1 0 0 1 18 -190 Tm (Data emissao entre 01/11/2026 e 30/11/2026) Tj",
    "ET",
  ].join("\n");
  const compressed = zlib.deflateSync(Buffer.from(contentStream, "latin1"));
  const fakePdf = Buffer.concat([
    Buffer.from("%PDF-1.7\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n", "latin1"),
    compressed,
    Buffer.from("\nendstream\nendobj\n%%EOF", "latin1"),
  ]);

  const result = parsePdfValupiAtak(fakePdf);
  assert.equal(result.anoMesSugerido, "2026-11");
  assert.equal(result.frigorificoCnpjArquivo, "08.949.975/0001-72");
  assert.equal(result.conferencia.qtdExtraida, 3);
  assert.equal(result.conferencia.totalExtraido, 11837.11);
  assert.equal(result.conferencia.confereTudo, true);
  assert.equal(result.linhas[0].tipoSugerido, "NORMAL");
  assert.equal(result.linhas[1].tipoSugerido, "IGNORADA");
  assert.equal(result.linhas[2].tipoSugerido, "DEVOLUCAO");
  assert.equal(result.linhas[2].valorFaturado, -3386.5);
});

test("Helpers de parsing monetário com parênteses e extração de nota/parcela", () => {
  assert.equal(parseValorBrasileiro("2.099,20"), 2099.2);
  assert.equal(parseValorBrasileiro("(3.386,50)"), -3386.5);
  assert.equal(parseValorBrasileiro("-1.500,00"), -1500);
  assert.equal(parseValorBrasileiro("R$ 450,75"), 450.75);

  assert.deepEqual(extrairNotaEParcelaDoTitulo("200-NE-006-41229-1"), {
    numeroNota: "41229",
    parcela: "1",
  });
  assert.deepEqual(extrairNotaEParcelaDoTitulo("200-ADE-006-42251-1"), {
    numeroNota: "42251",
    parcela: "1",
  });
});

test("Parser Excel/CSV detecta cabeçalho, extrai devoluções/canceladas e ignora linha Total", () => {
  const aoa = [
    ["RELATÓRIO FATURAMENTO ESPERANÇA"],
    ["NF", "Emissão", "Código", "Cliente", "Valor", "Situação"],
    ["1001", "05/11/2026", "501", "MERCADO ALFA LTDA", "4.500,00", "Aberto"],
    ["1002", "06/11/2026", "502", "AÇOUGUE BETA ME", "(500,00)", "Devolução"],
    ["1003", "07/11/2026", "503", "SUPER GAMA", "0,00", "Cancelado"],
    ["TOTAL GERAL", "", "", "", "4.000,00", ""],
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  XLSX.utils.book_append_sheet(wb, ws, "Faturamento");
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;

  const preview = lerPreviewPlanilhaFaturamento(buf);
  assert.equal(preview.mapeamentoSugerido.linhaCabecalho, 1);
  assert.equal(preview.mapeamentoSugerido.colTitulo, 0);
  assert.equal(preview.mapeamentoSugerido.colDataEmissao, 1);
  assert.equal(preview.mapeamentoSugerido.colClienteNome, 3);
  assert.equal(preview.mapeamentoSugerido.colValor, 4);

  const extraido = extrairLinhasPlanilhaFaturamento(buf, preview.mapeamentoSugerido);
  assert.equal(extraido.linhas.length, 3);
  assert.equal(extraido.totalExtraido, 4000);
  assert.equal(extraido.anoMesSugerido, "2026-11");
  assert.equal(extraido.linhas[0].tipoSugerido, "NORMAL");
  assert.equal(extraido.linhas[1].tipoSugerido, "DEVOLUCAO");
  assert.equal(extraido.linhas[1].valorFaturado, -500);
  assert.equal(extraido.linhas[2].tipoSugerido, "IGNORADA");
});

test("Motor de conciliação: abreviações, compactação, rede multi-filial, alias e match de pedido com parcelas", () => {
  assert.equal(
    compactarNomeCliente("MINIMERCADO GURI LTDA - ME"),
    compactarNomeCliente("MINI MERCADO GURI LTDA")
  );
  assert.equal(
    normalizarNomeClienteParaMatch("SPADER DISTRIB DE ALIMENTOS LTDA"),
    normalizarNomeClienteParaMatch("SPADER DISTRIBUIDORA DE ALIMENTOS LTDA")
  );

  const clientes = [
    {
      id: "c-spader",
      razaoSocialOuNome: "SPADER DISTRIBUIDORA DE ALIMENTOS LTDA",
      nomeFantasia: "Spader",
      cnpjNormalized: null,
      vendedorId: "v-marco",
      ativo: true,
    },
    {
      id: "c-hosel-1",
      razaoSocialOuNome: "HOSEL E PRADO SUPERMERCADOS LTDA",
      nomeFantasia: "Super Curitibanos Loja 1",
      cnpjNormalized: null,
      vendedorId: "v-marco",
      ativo: true,
    },
    {
      id: "c-hosel-2",
      razaoSocialOuNome: "HOSEL E PRADO SUPERMERCADOS LTDA",
      nomeFantasia: "Super Curitibanos Loja 2",
      cnpjNormalized: null,
      vendedorId: "v-marco",
      ativo: true,
    },
    {
      id: "c-guri",
      razaoSocialOuNome: "MINI MERCADO GURI LTDA",
      nomeFantasia: null,
      cnpjNormalized: null,
      vendedorId: "v-sul",
      ativo: true,
    },
  ];

  const aliases = [
    {
      codigoExterno: "40887",
      clienteId: null,
      vendedorId: "v-rodrigo",
    },
  ];

  // Pedido de R$ 30.000 da Spader que virou 2 parcelas de R$ 15.223,61 (NF 41487 = R$ 30.447,22)
  const pedidos = [
    {
      id: "ped-spader",
      numero: "PED-2026-00050",
      clienteId: "c-spader",
      vendedorId: "v-marco",
      totalEstimado: 30000,
      dataConfirmacao: "2026-11-08T14:00:00.000Z",
      dataEmbarque: "2026-11-09T15:00:00.000Z",
    },
  ];

  const linhas = [
    {
      ordemLinha: 1,
      titulo: "200-NE-006-41487-1",
      numeroNota: "41487",
      parcela: "1",
      nossoNumero: null,
      codigoClienteExterno: "40927",
      clienteNomeArquivo: "SPADER DISTRIB DE ALIMENTOS LTDA",
      clienteCnpjArquivo: null,
      dataEmissaoYmd: "2026-11-10",
      dataVencimentoYmd: "2026-12-01",
      valorFaturado: 15223.61,
      pesoFaturadoKg: null,
      situacaoArquivo: "Aberto",
      operacaoArquivo: "TRECINC",
      percentualArquivo: 2.5,
      comissaoArquivo: 380.59,
      tipoSugerido: "NORMAL" as const,
    },
    {
      ordemLinha: 2,
      titulo: "200-NE-006-41487-2",
      numeroNota: "41487",
      parcela: "2",
      nossoNumero: null,
      codigoClienteExterno: "40927",
      clienteNomeArquivo: "SPADER DISTRIB DE ALIMENTOS LTDA",
      clienteCnpjArquivo: null,
      dataEmissaoYmd: "2026-11-10",
      dataVencimentoYmd: "2026-12-08",
      valorFaturado: 15223.61,
      pesoFaturadoKg: null,
      situacaoArquivo: "Aberto",
      operacaoArquivo: "TRECINC",
      percentualArquivo: 2.5,
      comissaoArquivo: 380.59,
      tipoSugerido: "NORMAL" as const,
    },
    {
      ordemLinha: 3,
      titulo: "200-NE-006-41814-1",
      numeroNota: "41814",
      parcela: "1",
      nossoNumero: null,
      codigoClienteExterno: "40965",
      clienteNomeArquivo: "HOSEL E PRADO SUPERMERCADOS LTDA",
      clienteCnpjArquivo: null,
      dataEmissaoYmd: "2026-11-17",
      dataVencimentoYmd: "2026-12-08",
      valorFaturado: 5196.24,
      pesoFaturadoKg: null,
      situacaoArquivo: "Aberto",
      operacaoArquivo: "TRECINC",
      percentualArquivo: 2.5,
      comissaoArquivo: 129.91,
      tipoSugerido: "NORMAL" as const,
    },
    {
      ordemLinha: 4,
      titulo: "200-NE-006-41826-1",
      numeroNota: "41826",
      parcela: "1",
      nossoNumero: null,
      codigoClienteExterno: "40956",
      clienteNomeArquivo: "MINIMERCADO GURI LTDA - ME",
      clienteCnpjArquivo: null,
      dataEmissaoYmd: "2026-11-17",
      dataVencimentoYmd: "2026-12-08",
      valorFaturado: 2853.36,
      pesoFaturadoKg: null,
      situacaoArquivo: "Aberto",
      operacaoArquivo: "TRECINC",
      percentualArquivo: 2.5,
      comissaoArquivo: 71.33,
      tipoSugerido: "NORMAL" as const,
    },
    {
      ordemLinha: 5,
      titulo: "200-NE-006-41233-1",
      numeroNota: "41233",
      parcela: "1",
      nossoNumero: null,
      codigoClienteExterno: "40887",
      clienteNomeArquivo: "IMPRA E DISTRIB DE ALIMENTOS REDE",
      clienteCnpjArquivo: null,
      dataEmissaoYmd: "2026-11-04",
      dataVencimentoYmd: "2026-12-02",
      valorFaturado: 2648.08,
      pesoFaturadoKg: null,
      situacaoArquivo: "Aberto",
      operacaoArquivo: "TRECINC",
      percentualArquivo: 2.5,
      comissaoArquivo: 66.2,
      tipoSugerido: "NORMAL" as const,
    },
    {
      ordemLinha: 6,
      titulo: "200-NE-006-99999-1",
      numeroNota: "99999",
      parcela: "1",
      nossoNumero: null,
      codigoClienteExterno: "99999",
      clienteNomeArquivo: "CLIENTE DESCONHECIDO NOVO LTDA",
      clienteCnpjArquivo: null,
      dataEmissaoYmd: "2026-11-20",
      dataVencimentoYmd: "2026-12-10",
      valorFaturado: 1000,
      pesoFaturadoKg: null,
      situacaoArquivo: "Aberto",
      operacaoArquivo: "TRECINC",
      percentualArquivo: 2.5,
      comissaoArquivo: 25,
      tipoSugerido: "NORMAL" as const,
    },
  ];

  const res = conciliarLinhasFaturamento({ linhas, clientes, aliases, pedidos });

  // Ambas parcelas da NF 41487 casaram com o pedido PED-2026-00050!
  assert.equal(res[0].statusConciliacao, "AUTOMATICO_PEDIDO");
  assert.equal(res[0].pedidoId, "ped-spader");
  assert.equal(res[0].vendedorId, "v-marco");
  assert.equal(res[1].statusConciliacao, "AUTOMATICO_PEDIDO");
  assert.equal(res[1].pedidoId, "ped-spader");

  // Hosel e Prado (2 filiais no cadastro, mesmo vendedor v-marco)
  assert.equal(res[2].statusConciliacao, "AUTOMATICO_CLIENTE");
  assert.equal(res[2].vendedorId, "v-marco");

  // Minimercado Guri <-> Mini Mercado Guri
  assert.equal(res[3].statusConciliacao, "AUTOMATICO_CLIENTE");
  assert.equal(res[3].vendedorId, "v-sul");

  // Impra resolvido pelo Alias memorizado 40887
  assert.equal(res[4].statusConciliacao, "AUTOMATICO_ALIAS");
  assert.equal(res[4].vendedorId, "v-rodrigo");

  // Desconhecido fica PENDENTE
  assert.equal(res[5].statusConciliacao, "PENDENTE");
  assert.equal(res[5].vendedorId, null);
});

test("Compilação de comissões realizadas abate devoluções, ignora canceladas e gera HTML A4", () => {
  const vendedores = [
    { id: "v1", nome: "Rodrigo", telefone: null, ativo: true, percentualComissao: 1.5 },
  ];

  const notas = [
    {
      id: "n1",
      importacaoId: "imp1",
      ordemLinha: 1,
      titulo: "200-NE-006-41813-1",
      numeroNota: "41813",
      parcela: "1",
      codigoClienteExterno: "40486",
      clienteNomeArquivo: "GRANNERO PRESUNTO CRU LTDA",
      dataEmissao: "2026-11-17T15:00:00.000Z",
      dataVencimento: "2026-12-08T15:00:00.000Z",
      valorFaturado: 10000,
      pesoFaturadoKg: null,
      situacaoArquivo: "Liquidado",
      operacaoArquivo: "TRECINC",
      tipo: "NORMAL",
      statusConciliacao: "AUTOMATICO_CLIENTE",
      clienteId: "c1",
      pedidoId: null,
      vendedorId: "v1",
      frigorificoId: "f-valupi",
      frigorificoNome: "FRIGORIFICO VALUPI",
    },
    {
      id: "n2",
      importacaoId: "imp1",
      ordemLinha: 2,
      titulo: "200-ADE-006-42251-1",
      numeroNota: "42251",
      parcela: "1",
      codigoClienteExterno: "40486",
      clienteNomeArquivo: "GRANNERO PRESUNTO CRU LTDA",
      dataEmissao: "2026-11-27T15:00:00.000Z",
      dataVencimento: "2026-12-27T15:00:00.000Z",
      valorFaturado: -2000,
      pesoFaturadoKg: null,
      situacaoArquivo: "Liquidado",
      operacaoArquivo: "TRECAD",
      tipo: "DEVOLUCAO",
      statusConciliacao: "AUTOMATICO_CLIENTE",
      clienteId: "c1",
      pedidoId: null,
      vendedorId: "v1",
      frigorificoId: "f-valupi",
      frigorificoNome: "FRIGORIFICO VALUPI",
    },
    {
      id: "n3",
      importacaoId: "imp1",
      ordemLinha: 3,
      titulo: "200-NE-006-41802-1",
      numeroNota: "41802",
      parcela: "1",
      codigoClienteExterno: "40486",
      clienteNomeArquivo: "GRANNERO PRESUNTO CRU LTDA",
      dataEmissao: "2026-11-17T15:00:00.000Z",
      dataVencimento: null,
      valorFaturado: 0,
      pesoFaturadoKg: null,
      situacaoArquivo: "Cancelado",
      operacaoArquivo: "TRECINC",
      tipo: "IGNORADA",
      statusConciliacao: "AUTOMATICO_CLIENTE",
      clienteId: "c1",
      pedidoId: null,
      vendedorId: "v1",
      frigorificoId: "f-valupi",
      frigorificoNome: "FRIGORIFICO VALUPI",
    },
    {
      id: "n4",
      importacaoId: "imp1",
      ordemLinha: 4,
      titulo: "200-NE-006-41233-1",
      numeroNota: "41233",
      parcela: "1",
      codigoClienteExterno: "40887",
      clienteNomeArquivo: "SEM VENDEDOR LTDA",
      dataEmissao: "2026-11-04T15:00:00.000Z",
      dataVencimento: null,
      valorFaturado: 2500,
      pesoFaturadoKg: null,
      situacaoArquivo: "Aberto",
      operacaoArquivo: "TRECINC",
      tipo: "NORMAL",
      statusConciliacao: "PENDENTE",
      clienteId: null,
      pedidoId: null,
      vendedorId: null,
      frigorificoId: "f-valupi",
      frigorificoNome: "FRIGORIFICO VALUPI",
    },
  ];

  const rel = compilarComissoesRealizadas({
    anoMes: "2026-11",
    vendedores,
    notas,
    importacoes: [],
    frigorificoSelecionado: { id: "f-valupi", nomeFantasia: "FRIGORIFICO VALUPI" },
  });

  // Base líquida de Rodrigo: 10000 - 2000 = 8000 -> comissão 1,5% = 120,00
  assert.equal(rel.totais.totalVendasBruto, 10000);
  assert.equal(rel.totais.totalDevolucoes, -2000);
  assert.equal(rel.totais.totalFaturadoLiquido, 8000);
  assert.equal(rel.totais.totalComissoes, 120);
  assert.equal(rel.totais.totalIgnoradasQtd, 1);
  assert.equal(rel.totais.qtdPendentes, 1);
  assert.equal(rel.totais.valorPendente, 2500);

  assert.equal(
    gerarNomeArquivoComissaoRealizadaPdf("Rodrigo", "2026-11", "FRIGORIFICO VALUPI"),
    "comissao-faturada-rodrigo-frigorifico-valupi-2026-11.pdf"
  );

  const html = gerarHtmlImpressaoA4ComissaoRealizada({
    anoMes: rel.anoMes,
    labelMesAno: rel.labelMesAno,
    labelCurto: rel.labelCurto,
    inicioStr: rel.inicioStr,
    fimStr: rel.fimStr,
    dataGeracao: "2026-12-08T14:00:00.000Z",
    frigorificoNome: "FRIGORIFICO VALUPI",
    vendedor: rel.vendedores[0],
  });
  assert.ok(html.includes("Relatório de Comissões (Faturado)"));
  assert.ok(html.includes("FRIGORIFICO VALUPI"));
  assert.ok(html.includes("200-ADE-006-42251-1"));
  assert.ok(html.includes("(Devolução)"));
});
