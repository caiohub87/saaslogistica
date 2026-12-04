/**
 * Margem por entrada — lê o relatório 227 do WinThor ("Ficha Técnica por
 * Fornecedor") e compara cada produto com a entrada anterior dele.
 *
 * O PDF não tem tabela de verdade: cada produto é um bloco de 3 ou 4 linhas
 * soltas, e o que diz qual número é qual é a POSIÇÃO X na página (a mesma
 * coluna do cabeçalho). Por isso a leitura ancora na linha "código + descrição"
 * (x ≈ 18–30) e recolhe tudo o que está entre ela e o próximo produto.
 *
 * Neste arquivo não há import com "@/": o núcleo roda também no Node, para
 * testar a leitura contra um PDF real sem abrir o navegador.
 */

export interface Pedaco { x: number; y: number; s: string }

/** Um produto como veio numa leitura do relatório. */
export interface LinhaMargem {
  codigo: string;
  descricao: string;
  fornecedor_cod: string | null;
  fornecedor: string | null;
  embalagem: string | null;
  /** data da última entrada (YYYY-MM-DD) — é ela que diz se a entrada é nova */
  data_entrada: string | null;
  /** valor na linha da data, coluna "Última Entrada > Valor" */
  valor_entrada: number | null;
  /** valor na linha de cima, mesma coluna */
  valor_entrada_bruto: number | null;
  qtde_entrada: number | null;
  /** "Ult.P.Comp." — último preço de compra */
  ult_preco_compra: number | null;
  /** "PV:" — preço de venda */
  pv: number | null;
  /** "MC:" — margem de contribuição, em % */
  mc: number | null;
  /** "Estoque > Disp." — estoque disponível (na unidade do relatório; pode ser fração de caixa) */
  estoque?: number | null;
  /** "Estoque > Dias" — quantos dias o estoque cobre no giro atual */
  dias_estoque?: number | null;
  /** "Média Giro > Dia" — saída média por dia */
  giro_dia?: number | null;
  /** "Qt.Cx" — unidades por caixa (para traduzir 0,5 cx em unidades) */
  qt_cx?: number | null;
  /** "Pedidos Pendentes (Compra)" — compra em aberto para o produto */
  pedidos_pendentes?: number | null;
}

/**
 * Produto marcado para desativar: o cadastro termina com "*" (às vezes "**").
 * Só pode ser desativado de fato quando o estoque zerar.
 */
export const marcadoDesativar = (descricao: string) => /\*+\s*$/.test(descricao);

export type SituacaoDesativar = 'pode' | 'aguardando' | 'sem-estoque-lido';

export function situacaoDesativar(l: Pick<LinhaMargem, 'estoque'>): SituacaoDesativar {
  if (l.estoque == null) return 'sem-estoque-lido';
  return l.estoque <= 0 ? 'pode' : 'aguardando';
}

export interface CabecalhoRelatorio {
  /** quando o relatório foi tirado (canto superior direito), ISO */
  emitido_em: string | null;
}

// ------------------------------------------------------------------ números

/** "1.234,56" -> 1234.56; "-10.135,40" -> -10135.4 */
export function numBR(s: string | undefined | null): number | null {
  if (!s) return null;
  const t = s.trim();
  if (!/^-?[\d.]+(,\d+)?$/.test(t)) return null;
  const n = Number(t.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** "30/11/26" ou "30/11/2026" -> "2026-11-30" */
export function dataBR(s: string | undefined | null): string | null {
  const m = s?.trim().match(/^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/);
  if (!m) return null;
  const ano = m[3].length === 2 ? '20' + m[3] : m[3];
  return `${ano}-${m[2]}-${m[1]}`;
}

// ------------------------------------------------------------------ colunas
// Faixas de X medidas no relatório (página A4 paisagem, ~842 de largura).
const COL = {
  codigo: [14, 32],          // início da linha "104452 ALMONDEGAS ..."
  embalagem: [210, 235],     // "UN/1"
  ultPComp: [182, 205],      // "137,68"
  filial: [248, 258],        // "1" na linha da data
  valor: [258, 284],         // "144,98" (cima) / "106,11" (linha da data)
  data: [282, 300],          // "30/11/26"
  qtde: [292, 316],          // "20" / "1.584" (número grande começa mais à esquerda)
  // linha "Dia" (às vezes na mesma altura do código): giro | ideal | disp. | dias
  giroDia: [458, 490],       // "0,22"
  disp: [505, 550],          // "18,00000"
  dias: [550, 575],          // "82"
  pedidos: [575, 600],       // "0,00" — pedidos pendentes de compra
  qtCx: [70, 84],            // "24", na linha "21 | 24 | CX"
} as const;

const dentro = (x: number, [a, b]: readonly [number, number]) => x >= a && x < b;

const RE_PRODUTO = /^(\d{3,7})\s+(.+)$/;

/**
 * Lê os pedaços de UMA página e devolve os produtos dela.
 * `fornecedor` entra e sai: a página só repete o cabeçalho, então quem chama
 * passa o fornecedor da página anterior caso esta não traga um.
 */
export function lerPagina(pedacos: Pedaco[]): { linhas: LinhaMargem[]; emitido_em: string | null } {
  const ps = pedacos.filter((p) => p.s.trim()).map((p) => ({ ...p, s: p.s.trim() }));

  // ---- cabeçalho: emissão e fornecedor desta página
  let emitido_em: string | null = null;
  const emissao = ps.find((p) => /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}(:\d{2})?$/.test(p.s));
  if (emissao) {
    const [d, h] = emissao.s.split(' ');
    emitido_em = `${dataBR(d)}T${h.length === 5 ? h + ':00' : h}`;
  }

  // "Fornecedor:" aparece duas vezes: a lista do filtro (só números e vírgulas)
  // e o fornecedor do bloco (código + razão social na mesma altura)
  let fornCod: string | null = null;
  let fornNome: string | null = null;
  for (const rot of ps.filter((p) => p.s === 'Fornecedor:')) {
    const mesmaLinha = ps.filter((p) => Math.abs(p.y - rot.y) <= 2 && p.x > rot.x).sort((a, b) => a.x - b.x);
    if (mesmaLinha.length >= 2 && /^\d+$/.test(mesmaLinha[0].s)) {
      fornCod = mesmaLinha[0].s;
      fornNome = mesmaLinha[1].s;
    }
  }

  // ---- onde acabam os produtos: totais do fornecedor, se houver nesta página
  const totais = ps.find((p) => /^Totais do Fornecedor/i.test(p.s));
  const piso = totais ? totais.y : -Infinity;

  // ---- teto: os produtos começam abaixo do cabeçalho das colunas ("Repos/Dia:").
  // Sem isso o título "227 - Ficha Tecnica..." passava por produto.
  const cabCols = ps.find((p) => /^Repos\/Dia/i.test(p.s));
  const teto = cabCols ? cabCols.y - 2 : Infinity;

  // ---- âncoras: as linhas "código descrição"
  const ancoras = ps
    .filter((p) => dentro(p.x, COL.codigo) && RE_PRODUTO.test(p.s) && !/^\d+\s+-/.test(p.s)
      && p.y > piso && p.y < teto)
    .sort((a, b) => b.y - a.y);

  const linhas: LinhaMargem[] = [];
  ancoras.forEach((anc, i) => {
    const prox = ancoras[i + 1];
    // o bloco começa 2 pontos acima da âncora (a linha "Dia" às vezes fica 1
    // acima) e vai até 2 pontos acima da âncora seguinte
    const topo = anc.y + 2;
    const base = prox ? prox.y + 2 : piso;
    const bloco = ps.filter((p) => p.y <= topo && p.y > base && p !== anc);

    const [, codigo, descricao] = anc.s.match(RE_PRODUTO)!;
    const depois = (rot: string) => {
      const r = bloco.find((p) => p.s === rot);
      if (!r) return null;
      const viz = bloco.filter((p) => Math.abs(p.y - r.y) <= 2 && p.x > r.x).sort((a, b) => a.x - b.x)[0];
      return numBR(viz?.s);
    };

    const dataP = bloco.find((p) => dentro(p.x, COL.data) && dataBR(p.s));
    const valores = bloco.filter((p) => dentro(p.x, COL.valor) && numBR(p.s) != null).sort((a, b) => b.y - a.y);
    // o valor da linha da data é o "de baixo"; o outro é o de cima
    const vData = dataP ? valores.find((v) => Math.abs(v.y - dataP.y) <= 2) : undefined;
    const vCima = valores.find((v) => v !== vData);
    const qtde = bloco.find((p) => dentro(p.x, COL.qtde) && /^[\d.]+$/.test(p.s) && (!vCima || Math.abs(p.y - vCima.y) <= 2));
    const emb = bloco.find((p) => dentro(p.x, COL.embalagem) && /^[A-Z]{1,3}\/\d+$/.test(p.s))
      ?? ps.find((p) => Math.abs(p.y - anc.y) <= 2 && dentro(p.x, COL.embalagem));
    const upc = bloco.find((p) => dentro(p.x, COL.ultPComp) && numBR(p.s) != null);

    // estoque: na linha do rótulo "Dia" (a da média de giro), por posição
    const rotDia = bloco.find((p) => p.s === 'Dia');
    const naLinhaDia = (col: readonly [number, number]) => rotDia
      ? numBR(bloco.find((p) => Math.abs(p.y - rotDia.y) <= 2 && dentro(p.x, col) && numBR(p.s) != null)?.s)
      : null;
    // unidades por caixa: o número logo antes do "CX" (ou UN, FD...) da 2ª linha
    const rotEmb = bloco.find((p) => p.x > 80 && p.x < 95 && /^[A-Z]{2,3}$/.test(p.s));
    const qtCx = rotEmb
      ? numBR(bloco.find((p) => Math.abs(p.y - rotEmb.y) <= 2 && dentro(p.x, COL.qtCx))?.s)
      : null;

    linhas.push({
      codigo,
      descricao: descricao.replace(/\s+/g, ' ').trim(),
      fornecedor_cod: fornCod,
      fornecedor: fornNome,
      embalagem: emb?.s ?? null,
      data_entrada: dataBR(dataP?.s),
      valor_entrada: numBR(vData?.s),
      valor_entrada_bruto: numBR(vCima?.s),
      qtde_entrada: numBR(qtde?.s),
      ult_preco_compra: numBR(upc?.s),
      pv: depois('PV:'),
      mc: depois('MC:'),
      estoque: naLinhaDia(COL.disp),
      dias_estoque: naLinhaDia(COL.dias),
      giro_dia: naLinhaDia(COL.giroDia),
      qt_cx: qtCx,
      pedidos_pendentes: naLinhaDia(COL.pedidos),
    });
  });

  return { linhas, emitido_em };
}

/**
 * Junta as páginas: a página que não trouxe fornecedor herda o da anterior;
 * produto repetido (relatório reimpresso) fica com a última leitura.
 */
export function juntarPaginas(paginas: { linhas: LinhaMargem[]; emitido_em: string | null }[]) {
  let emitido_em: string | null = null;
  let ultCod: string | null = null;
  let ultNome: string | null = null;
  const porCodigo = new Map<string, LinhaMargem>();
  for (const pg of paginas) {
    emitido_em ??= pg.emitido_em;
    for (const l of pg.linhas) {
      if (l.fornecedor_cod) { ultCod = l.fornecedor_cod; ultNome = l.fornecedor; }
      porCodigo.set(l.codigo, { ...l, fornecedor_cod: l.fornecedor_cod ?? ultCod, fornecedor: l.fornecedor ?? ultNome });
    }
  }
  return { emitido_em, linhas: [...porCodigo.values()] };
}

// ------------------------------------------------------------------ comparação

/** Uma entrada guardada no banco (tabela margem_entradas). */
export interface EntradaMargem extends LinhaMargem {
  id?: number;
  unidade?: string;
  /** emissão do primeiro relatório em que esta entrada apareceu */
  visto_em?: string | null;
  /** emissão do último relatório que confirmou estes valores */
  atualizado_em?: string | null;
}

export type SituacaoMargem = 'nova' | 'primeira' | 'mesma' | 'sem-data';

export interface ComparacaoMargem {
  atual: LinhaMargem;
  /** a entrada imediatamente anterior a esta (data menor) */
  anterior: EntradaMargem | null;
  situacao: SituacaoMargem;
  /** diferença de MC em pontos percentuais (atual − anterior) */
  dMc: number | null;
  /** variação % do valor da entrada */
  dCusto: number | null;
  /** variação % do PV */
  dPv: number | null;
}

const varPct = (novo: number | null, velho: number | null | undefined) =>
  novo != null && velho != null && velho !== 0 ? ((novo - velho) / Math.abs(velho)) * 100 : null;

/**
 * Compara cada produto lido com o histórico.
 *
 *   nova     a data da entrada não existia no histórico — e havia uma antes
 *   primeira o produto nunca tinha sido lido (sem base de comparação)
 *   mesma    a data já era conhecida: é a mesma entrada, relida
 *   sem-data o relatório não trouxe data de entrada
 *
 * Em "mesma" a comparação é contra a entrada ANTERIOR à mesma data, para a
 * tela continuar mostrando quanto aquela entrada mexeu na margem.
 */
export function comparar(lidas: LinhaMargem[], historico: EntradaMargem[]): ComparacaoMargem[] {
  const porCodigo = new Map<string, EntradaMargem[]>();
  historico.forEach((h) => {
    const l = porCodigo.get(h.codigo) ?? [];
    l.push(h);
    porCodigo.set(h.codigo, l);
  });

  return lidas.map((atual) => {
    const hist = (porCodigo.get(atual.codigo) ?? [])
      .filter((h) => h.data_entrada)
      .sort((a, b) => (a.data_entrada! < b.data_entrada! ? 1 : -1));   // mais recente primeiro

    let situacao: SituacaoMargem;
    let anterior: EntradaMargem | null = null;
    if (!atual.data_entrada) {
      situacao = 'sem-data';
      anterior = hist[0] ?? null;
    } else if (hist.some((h) => h.data_entrada === atual.data_entrada)) {
      situacao = 'mesma';
      anterior = hist.find((h) => h.data_entrada! < atual.data_entrada!) ?? null;
    } else {
      anterior = hist.find((h) => h.data_entrada! < atual.data_entrada!) ?? null;
      situacao = hist.length ? 'nova' : 'primeira';
    }

    return {
      atual, anterior, situacao,
      dMc: atual.mc != null && anterior?.mc != null ? atual.mc - anterior.mc : null,
      dCusto: varPct(atual.valor_entrada, anterior?.valor_entrada),
      dPv: varPct(atual.pv, anterior?.pv),
    };
  });
}

/** Mudança de margem que merece destaque, em pontos percentuais. */
export const LIMIAR_MC = 0.5;

/**
 * Situação de cada produto a partir só do histórico salvo (a tela ao abrir,
 * sem PDF novo na mão): a entrada mais recente de cada produto contra a
 * anterior a ela. "nova" = a entrada apareceu pela primeira vez na última
 * leitura (visto_em igual à emissão da última leitura).
 */
export function situacaoDoHistorico(historico: EntradaMargem[], ultimaEmissao: string | null): ComparacaoMargem[] {
  const porCodigo = new Map<string, EntradaMargem[]>();
  historico.forEach((h) => {
    const l = porCodigo.get(h.codigo) ?? [];
    l.push(h);
    porCodigo.set(h.codigo, l);
  });
  const ult = ultimaEmissao ? new Date(ultimaEmissao).getTime() : null;

  return [...porCodigo.values()].map((lista) => {
    lista.sort((a, b) => (a.data_entrada! < b.data_entrada! ? 1 : -1));
    const [atual, anterior = null] = lista;
    const nesta = ult != null && atual.visto_em != null && new Date(atual.visto_em).getTime() === ult;
    const situacao: SituacaoMargem = nesta ? (anterior ? 'nova' : 'primeira') : 'mesma';
    return {
      atual, anterior, situacao,
      dMc: atual.mc != null && anterior?.mc != null ? atual.mc - anterior.mc : null,
      dCusto: varPct(atual.valor_entrada, anterior?.valor_entrada),
      dPv: varPct(atual.pv, anterior?.pv),
    };
  });
}

/**
 * Linhas para gravar no banco a partir de uma leitura.
 *
 * A mesma entrada relida (mesma data) mantém o `visto_em` de quando apareceu
 * pela primeira vez — é ele que diz "esta entrada é nova". E um PDF mais velho
 * que o último gravado não sobrescreve valores mais novos.
 */
export function linhasParaGravar(
  lidas: LinhaMargem[], historico: EntradaMargem[], unidade: string, emitido_em: string,
) {
  const existente = new Map(historico.map((h) => [`${h.codigo}@${h.data_entrada}`, h]));
  const t = new Date(emitido_em).getTime();
  return lidas
    .filter((l) => l.data_entrada)
    .flatMap((l) => {
      const ja = existente.get(`${l.codigo}@${l.data_entrada}`);
      if (ja?.atualizado_em && new Date(ja.atualizado_em).getTime() > t) return [];
      return [{
        unidade, codigo: l.codigo, descricao: l.descricao,
        fornecedor_cod: l.fornecedor_cod, fornecedor: l.fornecedor, embalagem: l.embalagem,
        data_entrada: l.data_entrada, valor_entrada: l.valor_entrada, valor_entrada_bruto: l.valor_entrada_bruto,
        qtde_entrada: l.qtde_entrada, ult_preco_compra: l.ult_preco_compra, pv: l.pv, mc: l.mc,
        estoque: l.estoque ?? null, dias_estoque: l.dias_estoque ?? null, giro_dia: l.giro_dia ?? null,
        qt_cx: l.qt_cx ?? null, pedidos_pendentes: l.pedidos_pendentes ?? null,
        visto_em: ja?.visto_em ?? emitido_em,
        atualizado_em: emitido_em,
      }];
    });
}

/** Lê o PDF no navegador (o arquivo não sai da máquina) — mesmo desenho da Validade. */
export async function lerPdfMargens(file: File, aoProgredir?: (pagina: number, total: number) => void) {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;

  const paginas: ReturnType<typeof lerPagina>[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const conteudo = await (await doc.getPage(n)).getTextContent();
    const pedacos = conteudo.items.flatMap((it) => ('str' in it && it.str.trim())
      ? [{ x: it.transform[4] as number, y: it.transform[5] as number, s: it.str }] : []);
    paginas.push(lerPagina(pedacos));
    aoProgredir?.(n, doc.numPages);
  }
  const r = juntarPaginas(paginas);
  if (!r.linhas.length) {
    throw new Error('Não encontrei nenhum produto neste PDF. Confira se é o relatório 227 — '
      + '"Ficha Técnica por Fornecedor", tipo Completo.');
  }
  return r;
}

/**
 * Demonstração: inventa entradas ANTERIORES para parte dos produtos lidos, de
 * forma estável (o mesmo código sempre gera o mesmo passado), para a tela ter
 * o que comparar sem banco.
 */
export function historicoDemo(lidas: LinhaMargem[]): EntradaMargem[] {
  const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return lidas.flatMap((l) => {
    const h = hash(l.codigo);
    if (!l.data_entrada || h % 10 < 3) return [];                   // 30% sem histórico
    const dias = 15 + (h % 40);
    const d = new Date(l.data_entrada + 'T12:00:00');
    d.setDate(d.getDate() - dias);
    const dataAnt = d.toISOString().slice(0, 10);
    const passos = [-3.2, -1.4, -0.6, 0, 0, 0, 0.4, 0.9, 1.8, 2.7];
    const dMc = passos[(h >>> 7) % passos.length];
    const fCusto = 1 - (((h >> 4) % 9) - 3) / 100;                  // custo anterior de -5% a +3%
    const ant: EntradaMargem = {
      ...l, data_entrada: dataAnt,
      mc: l.mc != null ? Math.round((l.mc - dMc) * 100) / 100 : null,
      valor_entrada: l.valor_entrada != null ? Math.round(l.valor_entrada * fCusto * 100) / 100 : null,
      pv: l.pv != null && dMc !== 0 ? Math.round(l.pv * (1 - dMc / 200) * 100) / 100 : l.pv,
      visto_em: dataAnt + 'T08:00:00', atualizado_em: dataAnt + 'T08:00:00',
    };
    // um terço dos que têm histórico: a data de hoje já era conhecida (mesma entrada)
    if (h % 3 === 0) return [ant, { ...l, visto_em: l.data_entrada + 'T09:00:00', atualizado_em: l.data_entrada + 'T09:00:00' }];
    return [ant];
  });
}
