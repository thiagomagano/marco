import { NextResponse } from "next/server";
import { prisma } from "@/lib/db.ts";
import { requireAuth } from "@/lib/session.ts";
import { normalizeCnpj } from "@/lib/cnpj.ts";
import { parsePdfValupiAtak } from "@/lib/pdf-valupi-parser.ts";
import {
  lerPreviewPlanilhaFaturamento,
  parseMapeamentoSalvo,
} from "@/lib/planilha-faturamento-parser.ts";

function isUploadedFile(
  value: unknown
): value is Blob & { name?: string; type?: string } {
  return (
    value !== null &&
    typeof value === "object" &&
    typeof (value as Blob).arrayBuffer === "function"
  );
}

export async function POST(request: Request) {
  try {
    await requireAuth();

    const formData = await request.formData();
    const arquivo = formData.get("arquivo");
    const frigorificoIdParam = String(formData.get("frigorificoId") || "").trim();

    if (!isUploadedFile(arquivo)) {
      return NextResponse.json(
        { error: "Envie um arquivo PDF, Excel (.xlsx/.xls) ou CSV." },
        { status: 400 }
      );
    }

    const nomeArquivo = arquivo.name || "relatorio";
    const ext = nomeArquivo.split(".").pop()?.toLowerCase() || "";
    const arrayBuffer = await arquivo.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    if (buffer.length === 0) {
      return NextResponse.json(
        { error: "O arquivo enviado está vazio." },
        { status: 400 }
      );
    }

    const isPdf =
      ext === "pdf" ||
      arquivo.type === "application/pdf" ||
      buffer.subarray(0, 4).toString("latin1") === "%PDF";

    if (isPdf) {
      const parsed = parsePdfValupiAtak(buffer);

      // Tenta sugerir automaticamente o frigorífico no banco por CNPJ ou nome
      const frigorificos = await prisma.frigorifico.findMany({
        where: { ativo: true },
        select: {
          id: true,
          nomeFantasia: true,
          razaoSocial: true,
          cnpjNormalized: true,
        },
        orderBy: { nomeFantasia: "asc" },
      });

      let frigorificoSugeridoId: string | null = frigorificoIdParam || null;
      if (!frigorificoSugeridoId) {
        const cnpjNorm = parsed.frigorificoCnpjArquivo
          ? normalizeCnpj(parsed.frigorificoCnpjArquivo)
          : null;
        const byCnpj = cnpjNorm
          ? frigorificos.find((f) => f.cnpjNormalized === cnpjNorm)
          : null;

        if (byCnpj) {
          frigorificoSugeridoId = byCnpj.id;
        } else if (parsed.frigorificoNomeArquivo) {
          const tokenPrincipal = parsed.frigorificoNomeArquivo
            .split(/[\s-]+/)[0]
            ?.toLowerCase();
          if (tokenPrincipal && tokenPrincipal.length >= 3) {
            const byNome = frigorificos.find(
              (f) =>
                f.nomeFantasia.toLowerCase().includes(tokenPrincipal) ||
                (f.razaoSocial || "").toLowerCase().includes(tokenPrincipal)
            );
            if (byNome) frigorificoSugeridoId = byNome.id;
          }
        }
      }

      const qtdCanceladas = parsed.linhas.filter(
        (l) => l.tipoSugerido === "IGNORADA"
      ).length;
      const qtdDevolucoes = parsed.linhas.filter(
        (l) => l.tipoSugerido === "DEVOLUCAO"
      ).length;

      return NextResponse.json({
        formato: "PDF_VALUPI_ATAK",
        arquivoNome: nomeArquivo,
        frigorificoNomeArquivo: parsed.frigorificoNomeArquivo,
        frigorificoCnpjArquivo: parsed.frigorificoCnpjArquivo,
        representanteArquivo: parsed.representanteArquivo,
        frigorificoSugeridoId,
        anoMesSugerido: parsed.anoMesSugerido,
        periodoInicioStr: parsed.periodoInicioStr,
        periodoFimStr: parsed.periodoFimStr,
        conferencia: parsed.conferencia,
        paginasLidas: parsed.paginasLidas,
        qtdCanceladas,
        qtdDevolucoes,
        amostraLinhas: parsed.linhas.slice(0, 8),
      });
    }

    if (ext === "xlsx" || ext === "xls" || ext === "csv") {
      let mapeamentoSalvo = null;
      if (frigorificoIdParam) {
        const frig = await prisma.frigorifico.findUnique({
          where: { id: frigorificoIdParam },
          select: { configImportacaoNotas: true },
        });
        mapeamentoSalvo = parseMapeamentoSalvo(frig?.configImportacaoNotas);
      }

      const preview = lerPreviewPlanilhaFaturamento(buffer, mapeamentoSalvo);
      return NextResponse.json({
        ...preview,
        arquivoNome: nomeArquivo,
        possuiMapeamentoSalvo: Boolean(mapeamentoSalvo),
      });
    }

    return NextResponse.json(
      {
        error:
          "Formato não suportado. Envie um PDF (Valupi/Atak) ou planilha Excel (.xlsx, .xls) / CSV.",
      },
      { status: 400 }
    );
  } catch (error) {
    const message =
      (error as Error).message || "Erro ao analisar o arquivo enviado.";
    const status = message === "Não autenticado" ? 401 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
