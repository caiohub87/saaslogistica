'use client';

import {
  AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, ChevronDown, CircleCheck, FileUp, Hourglass, Loader2,
  Percent, Printer, Search, Sparkles,
} from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  comparar, historicoDemo, LIMIAR_MC, lerPdfMargens, linhasParaGravar, marcadoDesativar, situacaoDesativar,
  situacaoDoHistorico, type ComparacaoMargem, type EntradaMargem,
} from '@/lib/margens';
import { NaTela } from '@/components/layout/NaTela';
import { getSupabase } from '@/lib/supabase';
import { useSessao } from '@/providers/SessionProvider';
import { cn } from '@/utils/cn';

type Filtro = 'novas' | 'mudou' | 'desativar' | 'todos';

/** Colunas que vieram no SQL 33: se o banco não tem, o erro cita uma delas. */
const COLUNAS_33 = /estoque|dias_estoque|giro_dia|qt_cx|pedidos_pendentes/i;

const fmtN = (n: number | null | undefined, casas = 2) =>
  n == null ? '—' : n.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
const fmtData = (iso: string | null | undefined) =>
  iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '—';
const fmtEmissao = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

/** Lê o histórico inteiro da unidade em páginas de 1000 (limite do Supabase). */
async function carregarHistorico(unidade: string) {
  const sb = getSupabase();
  if (!sb) throw new Error('Banco não configurado.');
  const todos: EntradaMargem[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await sb.from('margem_entradas').select('*')
      .eq('unidade', unidade).order('id').range(de, de + 999);
    if (error) throw error;
    todos.push(...((data ?? []) as EntradaMargem[]));
    if (!data || data.length < 1000) break;
  }
  const { data: ult } = await sb.from('margem_leituras').select('emitido_em')
    .eq('unidade', unidade).order('emitido_em', { ascending: false }).limit(1).maybeSingle();
  return { historico: todos, ultimaEmissao: (ult as { emitido_em: string } | null)?.emitido_em ?? null };
}

/**
 * Margem por entrada.
 *
 * Sobe o PDF do relatório 227 → cada produto traz a data da última entrada.
 * Data que ainda não existia = entrada nova, e a tela compara MC, custo e PV
 * com a entrada anterior do mesmo produto. A mesma data relida não conta
 * como entrada nova.
 */
export default function MargensPage() {
  const { pode, usuario, demo } = useSessao();
  const podeImportar = pode('margens', 'importar');

  const [historico, setHistorico] = useState<EntradaMargem[]>([]);
  const [ultimaEmissao, setUltimaEmissao] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [lendo, setLendo] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const [filtro, setFiltro] = useState<Filtro>('novas');
  const [fornecedor, setFornecedor] = useState('');
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState<string | null>(null);
  const [limite, setLimite] = useState(200);
  // impressão das alterações de margem
  const [abrirImpressao, setAbrirImpressao] = useState(false);
  const [escopoImp, setEscopoImp] = useState<'novas' | 'todas'>('novas');
  const [incluirImp, setIncluirImp] = useState<'ambos' | 'caiu' | 'subiu'>('ambos');
  const arquivo = useRef<HTMLInputElement>(null);

  const recarregar = useCallback(async () => {
    if (demo || !usuario) { setCarregando(false); return; }
    try {
      const r = await carregarHistorico(usuario.unidade);
      setHistorico(r.historico);
      setUltimaEmissao(r.ultimaEmissao);
      setErro(null);
    } catch (e) {
      const m = (e as { message?: string }).message ?? String(e);
      setErro(m + (/relation|does not exist|schema cache/i.test(m) ? ' — rode o SQL 32_margens.sql no Supabase.' : ''));
    }
    setCarregando(false);
  }, [demo, usuario]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial vinda do banco
  useEffect(() => { void recarregar(); }, [recarregar]);

  async function aoEscolher(file: File) {
    setErro(null); setMsg(null);
    setLendo('Abrindo o PDF…');
    try {
      const r = await lerPdfMargens(file, (p, t) => setLendo(`Lendo página ${p} de ${t}…`));
      // o relatório traz a hora sem fuso: é a hora local de quem tirou
      const emitido = r.emitido_em ? new Date(r.emitido_em).toISOString() : new Date().toISOString();
      const base = demo ? historicoDemo(r.linhas) : historico;
      const comp = comparar(r.linhas, base);
      const novas = comp.filter((c) => c.situacao === 'nova').length;
      const primeiras = comp.filter((c) => c.situacao === 'primeira').length;
      // primeira leitura (ou só produtos novos): não há com o que comparar ainda
      const resumo = novas
        ? `${novas} entrada(s) nova(s) comparada(s) com a anterior`
        : 'nenhuma entrada nova'
          + (primeiras ? ` · ${primeiras} produto(s) entraram na base — a comparação deles começa na próxima entrada` : '');
      const linhas = linhasParaGravar(r.linhas, base, usuario!.unidade, emitido);

      if (demo) {
        // sem banco: aplica a mesma regra de gravação em memória
        const chave = (e: EntradaMargem) => `${e.codigo}@${e.data_entrada}`;
        const m = new Map(base.map((e) => [chave(e), e]));
        linhas.forEach((l) => m.set(chave(l as EntradaMargem), l as EntradaMargem));
        setHistorico([...m.values()]);
        setUltimaEmissao(emitido);
        setMsg(`${r.linhas.length} produtos lidos · ${resumo}. Demonstração: o histórico anterior é inventado e nada é gravado.`);
      } else {
        setLendo('Gravando…');
        const sb = getSupabase()!;
        for (let i = 0; i < linhas.length; i += 500) {
          const { error } = await sb.from('margem_entradas')
            .upsert(linhas.slice(i, i + 500), { onConflict: 'unidade,codigo,data_entrada' });
          if (error) throw error;
        }
        const { error } = await sb.from('margem_leituras').upsert({
          unidade: usuario!.unidade, emitido_em: emitido, arquivo: file.name,
          produtos: r.linhas.length, novas,
        }, { onConflict: 'unidade,emitido_em' });
        if (error) throw error;
        await recarregar();
        setMsg(`${r.linhas.length} produtos lidos do relatório de ${fmtEmissao(emitido)} · ${resumo}.`);
      }
      setFiltro(novas ? 'novas' : 'todos');
    } catch (e) {
      const m = (e as { message?: string }).message ?? String(e);
      setErro('Não consegui ler: ' + m + (COLUNAS_33.test(m) ? ' — rode o SQL 33_margens_estoque.sql no Supabase.'
        : /relation|does not exist|schema cache/i.test(m) ? ' — rode o SQL 32_margens.sql no Supabase.'
        : /permission|policy|row-level/i.test(m) ? ' — seu acesso não permite importar.' : ''));
    }
    setLendo(null);
    if (arquivo.current) arquivo.current.value = '';
  }

  // ---------- comparação e filtros ----------
  const itens = useMemo(() => situacaoDoHistorico(historico, ultimaEmissao), [historico, ultimaEmissao]);
  const historicoPorCodigo = useMemo(() => {
    const m = new Map<string, EntradaMargem[]>();
    historico.forEach((h) => m.set(h.codigo, [...(m.get(h.codigo) ?? []), h]));
    m.forEach((l) => l.sort((a, b) => (a.data_entrada! < b.data_entrada! ? 1 : -1)));
    return m;
  }, [historico]);

  const fornecedores = useMemo(
    () => [...new Set(itens.map((i) => i.atual.fornecedor).filter(Boolean) as string[])].sort(), [itens]);

  const mudou = (c: ComparacaoMargem) => c.dMc != null && Math.abs(c.dMc) >= LIMIAR_MC;
  // só conta como nova a entrada que tem uma anterior para comparar; o produto
  // que acabou de entrar na base aparece em "Todos" com o selo 1ª LEITURA
  const ehNova = (c: ComparacaoMargem) => c.situacao === 'nova';

  const kpi = useMemo(() => {
    const novas = itens.filter(ehNova);
    const desat = itens.filter((c) => marcadoDesativar(c.atual.descricao));
    return {
      produtos: itens.length,
      novas: novas.length,
      caiu: novas.filter((c) => c.dMc != null && c.dMc <= -LIMIAR_MC).length,
      subiu: novas.filter((c) => c.dMc != null && c.dMc >= LIMIAR_MC).length,
      desativar: desat.length,
      podeDesativar: desat.filter((c) => situacaoDesativar(c.atual) === 'pode').length,
      aguardando: desat.filter((c) => situacaoDesativar(c.atual) === 'aguardando').length,
      // gravados antes de a tela guardar o estoque (ou SQL 33 rodado depois da leitura)
      semEstoque: desat.filter((c) => situacaoDesativar(c.atual) === 'sem-estoque-lido').length,
      comPedido: desat.filter((c) => (c.atual.pedidos_pendentes ?? 0) > 0).length,
    };
  }, [itens]);

  const visiveis = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return itens
      .filter((c) => filtro === 'todos'
        || (filtro === 'novas' ? ehNova(c) : filtro === 'mudou' ? mudou(c) : marcadoDesativar(c.atual.descricao)))
      .filter((c) => !fornecedor || c.atual.fornecedor === fornecedor)
      .filter((c) => !q || c.atual.codigo.includes(q) || c.atual.descricao.toLowerCase().includes(q))
      .sort((a, b) => {
        if (filtro === 'desativar') {
          // primeiro o que já pode sair (estoque zero), depois do menor estoque ao maior
          const pa = situacaoDesativar(a.atual) === 'pode' ? 0 : 1, pb = situacaoDesativar(b.atual) === 'pode' ? 0 : 1;
          if (pa !== pb) return pa - pb;
          return (a.atual.estoque ?? Infinity) - (b.atual.estoque ?? Infinity);
        }
        const na = ehNova(a) ? 0 : 1, nb = ehNova(b) ? 0 : 1;
        if (na !== nb) return na - nb;
        return Math.abs(b.dMc ?? 0) - Math.abs(a.dMc ?? 0);
      });
  }, [itens, filtro, fornecedor, busca]);

  /** O que vai para a folha: escopo escolhido + fornecedor e busca da tela. */
  const paraImprimir = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return itens
      .filter((c) => (escopoImp === 'novas' ? c.situacao === 'nova' : true))
      .filter((c) => !fornecedor || c.atual.fornecedor === fornecedor)
      .filter((c) => !q || c.atual.codigo.includes(q) || c.atual.descricao.toLowerCase().includes(q))
      .filter((c) => c.dMc != null && Math.abs(c.dMc) >= LIMIAR_MC)
      .filter((c) => incluirImp === 'ambos' || (incluirImp === 'caiu' ? c.dMc! < 0 : c.dMc! > 0));
  }, [itens, escopoImp, incluirImp, fornecedor, busca]);

  async function imprimir() {
    const { imprimirMargens } = await import('@/lib/imprimirMargens');
    const partes = [escopoImp === 'novas' ? 'Entradas novas da última leitura' : 'Última entrada de cada produto'];
    if (fornecedor) partes.push(fornecedor);
    if (busca.trim()) partes.push(`busca "${busca.trim()}"`);
    imprimirMargens(paraImprimir, {
      unidade: usuario?.unidade ?? 'Dilnor', emissao: ultimaEmissao, recorte: partes.join(' · '), incluir: incluirImp,
    });
    setAbrirImpressao(false);
  }

  if (!pode('margens', 'ver')) {
    return (
      <div className="painel sombra mx-auto max-w-md rounded-2xl p-6 text-center">
        <h1 className="text-lg font-bold">Sem acesso</h1>
        <p className="mt-2 text-sm txt-fraco">Você não tem permissão para ver as margens.</p>
      </div>
    );
  }

  return (
    <div className="motion-safe:animate-entrada">
      <header className="mb-5 flex flex-wrap items-start gap-3">
        {/* base larga: no celular o botão desce para a linha de baixo */}
        <div className="min-w-0 flex-1 basis-[30rem]">
          <h1 className="flex items-center gap-2 text-xl font-bold">
            <Percent aria-hidden className="size-5 text-marinho-500" />
            Margem por entrada
          </h1>
          <p className="mt-1 text-sm txt-fraco">
            Suba o relatório <b>227 – Ficha Técnica por Fornecedor</b> do WinThor. A cada entrada nova de um produto,
            a tela compara a margem (MC), o custo e o preço de venda com a entrada anterior.
          </p>
        </div>
        {itens.length > 0 && (
          <button type="button" onClick={() => setAbrirImpressao(true)}
            className="painel flex items-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold">
            <Printer aria-hidden className="size-4" /> Imprimir alterações
          </button>
        )}
        {(podeImportar || demo) && (
          <>
            <input ref={arquivo} type="file" accept=".pdf,application/pdf" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void aoEscolher(f); }} />
            <button type="button" disabled={!!lendo} onClick={() => arquivo.current?.click()}
              className="flex items-center gap-2 rounded-xl bg-marinho-800 px-4 py-2.5 text-[13px] font-semibold text-white disabled:opacity-60">
              {lendo ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <FileUp aria-hidden className="size-4" />}
              {lendo ?? 'Ler PDF do relatório'}
            </button>
          </>
        )}
      </header>

      {erro && <p role="alert" className="mb-4 rounded-xl bg-erro-500/10 px-4 py-3 text-sm font-semibold text-erro-600">{erro}</p>}
      {msg && <p className="mb-4 rounded-xl bg-ok-500/10 px-4 py-3 text-sm font-semibold text-ok-600">{msg}</p>}

      {carregando ? (
        <div className="flex justify-center py-16"><Loader2 aria-hidden className="size-6 animate-spin text-marinho-500" /></div>
      ) : !itens.length ? (
        <div className="painel sombra rounded-2xl p-10 text-center">
          <FileUp aria-hidden className="mx-auto size-10 text-marinho-500" />
          <p className="mt-3 text-[15px] font-semibold">Nenhuma leitura ainda</p>
          <p className="mx-auto mt-1 max-w-md text-[13px] txt-fraco">
            No WinThor, tire o relatório 227 (tipo Completo) e suba o PDF aqui. A primeira leitura monta a base;
            a partir da segunda, cada entrada nova aparece com a comparação da margem.
          </p>
        </div>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi rotulo="Produtos acompanhados" valor={kpi.produtos} nota={`última leitura ${fmtEmissao(ultimaEmissao)}`} />
            <Kpi rotulo="Entradas novas" valor={kpi.novas} nota="na última leitura" destaque="text-marinho-500" />
            <Kpi rotulo="Margem caiu" valor={kpi.caiu} nota={`≥ ${fmtN(LIMIAR_MC, 1)} p.p. nas entradas novas`} destaque="text-erro-600" />
            <Kpi rotulo="Margem subiu" valor={kpi.subiu} nota={`≥ ${fmtN(LIMIAR_MC, 1)} p.p. nas entradas novas`} destaque="text-ok-600" />
          </div>

          {kpi.desativar > 0 && (
            <button type="button" onClick={() => { setFiltro('desativar'); setLimite(200); }}
              className="painel sombra elevar mb-4 flex w-full flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl p-4 text-left">
              <span className="flex items-center gap-3">
                <span className="flex size-10 items-center justify-center rounded-xl bg-ouro-100 text-[18px] font-bold text-ouro-700">*</span>
                <span>
                  <span className="block text-[14px] font-semibold">{kpi.desativar} itens marcados para desativar</span>
                  <span className="block text-[12px] txt-fraco">Descrição terminada em &quot;*&quot; · só podem sair com o estoque zerado</span>
                </span>
              </span>
              <span className="flex items-center gap-2 text-[13px]">
                <CircleCheck aria-hidden className="size-4 text-ok-600" />
                <b className="text-ok-600">{kpi.podeDesativar}</b> já podem ser desativados
              </span>
              <span className="flex items-center gap-2 text-[13px]">
                <Hourglass aria-hidden className="size-4 text-ouro-600" />
                <b>{kpi.aguardando}</b> aguardando o estoque zerar
              </span>
              {kpi.semEstoque > 0 && (
                <span className="flex items-center gap-2 text-[13px] font-semibold text-ouro-700">
                  <AlertTriangle aria-hidden className="size-4" /> {kpi.semEstoque} sem estoque lido — suba o PDF de novo
                </span>
              )}
              {kpi.comPedido > 0 && (
                <span className="flex items-center gap-2 text-[13px] font-semibold text-erro-600">
                  <AlertTriangle aria-hidden className="size-4" /> {kpi.comPedido} com pedido de compra em aberto
                </span>
              )}
              <span className="ml-auto text-[12.5px] font-semibold text-marinho-500">Ver lista →</span>
            </button>
          )}

          <section className="painel sombra rounded-2xl p-4">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              {([
                ['novas', `Entradas novas (${kpi.novas})`],
                ['mudou', 'Margem mudou'],
                ['desativar', `A desativar (${kpi.desativar})`],
                ['todos', 'Todos'],
              ] as const).map(([id, nome]) => (
                <button key={id} type="button" onClick={() => { setFiltro(id); setLimite(200); }}
                  className={cn('px-3 py-1.5 text-[12.5px] font-semibold', filtro === id ? 'aba aba-on' : 'aba aba-off txt-fraco')}>
                  {nome}
                </button>
              ))}
              <select value={fornecedor} onChange={(e) => setFornecedor(e.target.value)}
                className="painel-2 ml-auto max-w-64 rounded-lg border borda px-2.5 py-1.5 text-[12.5px] outline-none">
                <option value="">Todos os fornecedores</option>
                {fornecedores.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
              <label className="painel-2 flex min-w-52 items-center gap-1.5 rounded-lg border borda px-2.5 py-1.5">
                <Search aria-hidden className="size-3.5 txt-fraco" />
                <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Código ou produto…"
                  className="w-full bg-transparent text-[12.5px] outline-none" />
              </label>
            </div>

            {filtro === 'desativar' && visiveis.length > 0 ? (
              <>
                {kpi.semEstoque > 0 && (
                  <div className="mb-3 flex items-start gap-2 rounded-xl bg-ouro-100 px-4 py-3 text-[13px] text-ouro-700">
                    <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
                    <span>
                      <b>{kpi.semEstoque} item(ns) sem estoque lido.</b> A leitura gravada é de antes de a tela guardar o
                      estoque. Suba o PDF de novo — pode ser o mesmo arquivo: a mesma emissão não cria entrada nova, só
                      preenche o estoque que faltou.
                    </span>
                  </div>
                )}
                <TabelaDesativar itens={visiveis} />
              </>
            ) : !visiveis.length ? (
              <p className="py-10 text-center text-sm txt-fraco">
                {filtro === 'novas'
                  ? 'Nenhuma entrada nova na última leitura. Se esta foi a primeira, ela montou a base: a comparação aparece a partir da próxima.'
                  : 'Nada no filtro atual.'}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[13px]">
                  <thead>
                    <tr className="text-left">
                      <Th>Produto</Th>
                      <Th>Entrada</Th>
                      <Th direita>Custo entrada</Th>
                      <Th direita>Preço venda</Th>
                      <Th direita>Margem (MC)</Th>
                      <Th />
                    </tr>
                  </thead>
                  <tbody>
                    {visiveis.slice(0, limite).map((c) => {
                      const a = c.atual, ant = c.anterior;
                      const abre = aberto === a.codigo;
                      return (
                        <Fragment key={a.codigo}>
                          <tr onClick={() => setAberto(abre ? null : a.codigo)}
                            className="cursor-pointer border-b borda align-top">
                            <td className="px-3 py-2.5">
                              <span className="font-semibold">{a.descricao}</span>
                              {marcadoDesativar(a.descricao) && <Selo cls="ml-1.5 bg-ouro-100 text-ouro-700">A DESATIVAR</Selo>}
                              <span className="block text-[11.5px] txt-fraco">{a.codigo} · {a.fornecedor ?? '—'}</span>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5">
                              <span className="flex items-center gap-1.5">
                                {ant && <span className="txt-fraco">{fmtData(ant.data_entrada)}</span>}
                                {ant && <ArrowRight aria-hidden className="size-3 txt-fraco" />}
                                <b>{fmtData(a.data_entrada)}</b>
                                {c.situacao === 'nova' && <Selo cls="bg-marinho-100 text-marinho-800">NOVA</Selo>}
                                {c.situacao === 'primeira' && <Selo cls="bg-ouro-100 text-ouro-700">1ª LEITURA</Selo>}
                              </span>
                            </td>
                            <Celula ant={ant?.valor_entrada} atual={a.valor_entrada} delta={c.dCusto} sufixo="%" inverter />
                            <Celula ant={ant?.pv} atual={a.pv} delta={c.dPv} sufixo="%" />
                            <td className="whitespace-nowrap px-3 py-2.5 text-right">
                              <span className="txt-fraco">{ant ? `${fmtN(ant.mc)}% → ` : ''}</span>
                              <b className="text-[14px]">{fmtN(a.mc)}%</b>
                              {c.dMc != null && (
                                <span className={cn('ml-2 inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11.5px] font-bold tabular-nums',
                                  c.dMc <= -LIMIAR_MC ? 'bg-erro-500/12 text-erro-600'
                                    : c.dMc >= LIMIAR_MC ? 'bg-ok-500/12 text-ok-600' : 'txt-fraco')}>
                                  {c.dMc <= -LIMIAR_MC ? <ArrowDownRight aria-hidden className="size-3" />
                                    : c.dMc >= LIMIAR_MC ? <ArrowUpRight aria-hidden className="size-3" /> : null}
                                  {c.dMc > 0 ? '+' : ''}{fmtN(c.dMc)} p.p.
                                </span>
                              )}
                            </td>
                            <td className="px-2 py-2.5 txt-fraco">
                              <ChevronDown aria-hidden className={cn('size-4 transition-transform', abre && 'rotate-180')} />
                            </td>
                          </tr>
                          {abre && (
                            <tr className="border-b borda">
                              <td colSpan={6} className="painel-2 px-3 py-3">
                                <Historico entradas={historicoPorCodigo.get(a.codigo) ?? []} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
                {visiveis.length > limite && (
                  <button type="button" onClick={() => setLimite((l) => l + 300)}
                    className="mx-auto mt-3 block rounded-lg border borda px-4 py-2 text-[12.5px] font-semibold txt-fraco">
                    Mostrar mais ({visiveis.length - limite} restantes)
                  </button>
                )}
              </div>
            )}
            <p className="mt-3 flex items-start gap-1.5 text-[11.5px] txt-fraco">
              <Sparkles aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              Entrada nova = a data da última entrada mudou desde a leitura anterior. A mesma data relida não conta
              como nova. Clique num produto para ver o histórico de todas as entradas dele.
            </p>
          </section>
        </>
      )}

      {abrirImpressao && (<NaTela>
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 motion-safe:animate-surgir"
          onClick={(e) => { if (e.target === e.currentTarget) setAbrirImpressao(false); }} role="presentation">
          <div role="dialog" aria-modal="true" aria-label="Imprimir alterações de margem"
            className="painel sombra-lg w-full max-w-md rounded-2xl p-5 motion-safe:animate-subir">
            <h3 className="flex items-center gap-2 text-[16px] font-bold">
              <Printer aria-hidden className="size-4.5 text-marinho-500" /> Imprimir alterações de margem
            </h3>
            <p className="mt-1 text-[12.5px] txt-fraco">
              Sai uma folha A4 deitada com os produtos cuja margem mudou {fmtN(LIMIAR_MC, 1)} p.p. ou mais em
              relação à entrada anterior — primeiro o que caiu, depois o que subiu.
            </p>
            <p className="mb-1.5 mt-4 text-[12.5px] font-semibold">Quais entradas</p>
            <div className="flex flex-wrap gap-1.5">
              <Opcao valor="novas" atual={escopoImp} aoEscolher={setEscopoImp}>Só as novas da última leitura</Opcao>
              <Opcao valor="todas" atual={escopoImp} aoEscolher={setEscopoImp}>Todas</Opcao>
            </div>
            <p className="mb-1.5 mt-3 text-[12.5px] font-semibold">Mostrar</p>
            <div className="flex flex-wrap gap-1.5">
              <Opcao valor="ambos" atual={incluirImp} aoEscolher={setIncluirImp}>Caiu e subiu</Opcao>
              <Opcao valor="caiu" atual={incluirImp} aoEscolher={setIncluirImp}>Só o que caiu</Opcao>
              <Opcao valor="subiu" atual={incluirImp} aoEscolher={setIncluirImp}>Só o que subiu</Opcao>
            </div>
            {(fornecedor || busca.trim()) && (
              <p className="mt-3 text-[12px] txt-fraco">
                Respeita o filtro da tela: {[fornecedor, busca.trim() && `busca "${busca.trim()}"`].filter(Boolean).join(' · ')}.
              </p>
            )}
            <p className="mt-3 rounded-xl painel-2 px-3 py-2 text-[13px]">
              <b>{paraImprimir.length}</b> produto(s) vão para a folha.
            </p>
            <div className="mt-4 flex items-center gap-2">
              <button type="button" onClick={() => void imprimir()} disabled={!paraImprimir.length}
                className="flex items-center gap-2 rounded-xl bg-marinho-800 px-4 py-2.5 text-[13px] font-semibold text-white disabled:opacity-50">
                <Printer aria-hidden className="size-4" /> Imprimir
              </button>
              <button type="button" onClick={() => setAbrirImpressao(false)}
                className="rounded-xl border borda px-3 py-2.5 text-[13px] font-semibold txt-fraco">
                Cancelar
              </button>
            </div>
          </div>
        </div>
      </NaTela>)}
    </div>
  );
}

const fmtEstoque = (cx: number | null | undefined, qtCx: number | null | undefined) => {
  if (cx == null) return '—';
  const casas = Number.isInteger(cx) ? 0 : 2;
  const un = qtCx ? Math.round(cx * qtCx) : null;
  return `${fmtN(cx, casas)} cx${un != null && !Number.isInteger(cx) ? ` (${un.toLocaleString('pt-BR')} un)` : ''}`;
};

/**
 * Itens com "*": o estoque decide se já podem ser desativados.
 * Pedido de compra em aberto num item que vai sair é sinal de erro — destaca.
 */
function TabelaDesativar({ itens }: { itens: ComparacaoMargem[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="text-left">
            <Th>Produto</Th>
            <Th direita>Estoque disponível</Th>
            <Th direita>Dias de estoque</Th>
            <Th direita>Saída/dia</Th>
            <Th direita>Última entrada</Th>
            <Th>Situação</Th>
          </tr>
        </thead>
        <tbody>
          {itens.map(({ atual: a }) => {
            const s = situacaoDesativar(a);
            const pedido = (a.pedidos_pendentes ?? 0) > 0;
            return (
              <tr key={a.codigo} className="border-b borda align-top">
                <td className="px-3 py-2.5">
                  <span className="font-semibold">{a.descricao}</span>
                  <span className="block text-[11.5px] txt-fraco">{a.codigo} · {a.fornecedor ?? '—'}</span>
                </td>
                <td className={cn('whitespace-nowrap px-3 py-2.5 text-right tabular-nums font-semibold', s === 'pode' && 'text-ok-600')}>
                  {fmtEstoque(a.estoque, a.qt_cx)}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                  {a.dias_estoque ? `${fmtN(a.dias_estoque, 0)} dias` : '—'}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{fmtN(a.giro_dia)}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right txt-fraco">{fmtData(a.data_entrada)}</td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  {s === 'pode' ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-ok-500/12 px-2 py-0.5 text-[11.5px] font-bold text-ok-600">
                      <CircleCheck aria-hidden className="size-3.5" /> Pode desativar
                    </span>
                  ) : s === 'aguardando' ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-ouro-100 px-2 py-0.5 text-[11.5px] font-bold text-ouro-700">
                      <Hourglass aria-hidden className="size-3.5" /> Aguardando zerar
                    </span>
                  ) : (
                    <span className="text-[11.5px] txt-fraco">Estoque não lido</span>
                  )}
                  {pedido && (
                    <span className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-erro-600">
                      <AlertTriangle aria-hidden className="size-3" /> pedido de compra em aberto ({fmtN(a.pedidos_pendentes, 0)})
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Opcao<T extends string>({ valor, atual, aoEscolher, children }: {
  valor: T; atual: T; aoEscolher: (v: T) => void; children: React.ReactNode;
}) {
  return (
    <button type="button" onClick={() => aoEscolher(valor)}
      className={cn('rounded-lg px-3 py-1.5 text-[12.5px] font-semibold', atual === valor ? 'aba aba-on' : 'aba aba-off txt-fraco')}>
      {children}
    </button>
  );
}

function Kpi({ rotulo, valor, nota, destaque }: { rotulo: string; valor: number; nota: string; destaque?: string }) {
  return (
    <div className="painel sombra rounded-2xl p-4">
      <p className="text-[12px] font-semibold txt-fraco">{rotulo}</p>
      <p className={cn('mt-1 text-[28px] font-bold leading-none tabular-nums', destaque)}>{valor.toLocaleString('pt-BR')}</p>
      <p className="mt-1.5 text-[11.5px] txt-fraco">{nota}</p>
    </div>
  );
}

function Selo({ cls, children }: { cls: string; children: React.ReactNode }) {
  return <span className={cn('rounded px-1.5 py-0.5 text-[9.5px] font-bold tracking-wide', cls)}>{children}</span>;
}

/** Valor anterior → atual, com a variação %. `inverter`: subir é ruim (custo). */
function Celula({ ant, atual, delta, sufixo, inverter }: {
  ant: number | null | undefined; atual: number | null; delta: number | null; sufixo: string; inverter?: boolean;
}) {
  const ruim = delta != null && (inverter ? delta >= 0.5 : delta <= -0.5);
  const bom = delta != null && (inverter ? delta <= -0.5 : delta >= 0.5);
  return (
    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
      {ant != null && <span className="txt-fraco">{fmtN(ant)} → </span>}
      <span className="font-semibold">{fmtN(atual)}</span>
      {delta != null && Math.abs(delta) >= 0.05 && (
        <span className={cn('block text-[11px] font-semibold', ruim ? 'text-erro-600' : bom ? 'text-ok-600' : 'txt-fraco')}>
          {delta > 0 ? '+' : ''}{fmtN(delta, 1)}{sufixo}
        </span>
      )}
    </td>
  );
}

/** Todas as entradas de um produto, com a margem desenhada ao longo delas. */
function Historico({ entradas }: { entradas: EntradaMargem[] }) {
  const cron = [...entradas].reverse();                     // mais antiga primeiro
  const mcs = cron.map((e) => e.mc ?? 0);
  const lo = Math.min(...mcs), hi = Math.max(...mcs);
  const W = 260, H = 64, p = 8;
  const pts = cron.map((e, i) => {
    const x = cron.length === 1 ? W / 2 : p + (i * (W - 2 * p)) / (cron.length - 1);
    const y = hi === lo ? H / 2 : H - p - (((e.mc ?? 0) - lo) / (hi - lo)) * (H - 2 * p);
    return [x, y] as const;
  });
  return (
    <div className="flex flex-wrap items-start gap-5">
      {cron.length > 1 && (
        <figure className="shrink-0">
          <figcaption className="mb-1 text-[11px] font-semibold uppercase tracking-wide txt-fraco">MC por entrada</figcaption>
          <svg width={W} height={H} role="img" aria-label="Margem ao longo das entradas">
            <polyline fill="none" stroke="var(--serie)" strokeWidth={2} points={pts.map((q) => q.join(',')).join(' ')} />
            {pts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={3.5} fill="var(--serie)" />)}
          </svg>
        </figure>
      )}
      <table className="min-w-[420px] flex-1 text-[12.5px]">
        <thead>
          <tr className="text-left">
            <Th>Entrada</Th><Th direita>Custo</Th><Th direita>Últ. compra</Th><Th direita>PV</Th><Th direita>MC</Th><Th>Lido em</Th>
          </tr>
        </thead>
        <tbody>
          {entradas.map((e, i) => {
            const ant = entradas[i + 1];
            const d = e.mc != null && ant?.mc != null ? e.mc - ant.mc : null;
            return (
              <tr key={e.data_entrada} className="border-b borda last:border-0">
                <td className="px-3 py-1.5 font-semibold">{fmtData(e.data_entrada)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{fmtN(e.valor_entrada)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{fmtN(e.ult_preco_compra)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{fmtN(e.pv)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">
                  <b>{fmtN(e.mc)}%</b>
                  {d != null && Math.abs(d) >= 0.01 && (
                    <span className={cn('ml-1.5 text-[11px] font-semibold', d < 0 ? 'text-erro-600' : 'text-ok-600')}>
                      {d > 0 ? '+' : ''}{fmtN(d)}
                    </span>
                  )}
                </td>
                <td className="px-3 py-1.5 txt-fraco">{e.visto_em ? fmtEmissao(e.visto_em) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Th({ children, direita }: { children?: React.ReactNode; direita?: boolean }) {
  return (
    <th className={cn('whitespace-nowrap px-3 py-2 text-[11px] font-bold uppercase tracking-wide txt-fraco', direita && 'text-right')}>
      {children}
    </th>
  );
}
