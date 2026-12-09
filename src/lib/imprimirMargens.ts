'use client';

/**
 * Impressão das alterações de margem: o que caiu e o que subiu.
 *
 * Mesmo desenho das outras impressões (imprimirAgenda): janela separada com a
 * folha pronta, sem o CSS do app — o que aparece na prévia é o que sai no papel.
 * A4 deitado: são 8 colunas com "antes → depois", em pé espremeria os números.
 */

import { LIMIAR_MC, type ComparacaoMargem } from './margens';

const esc = (s: unknown) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const n = (v: number | null | undefined, casas = 2) =>
  v == null ? '—' : v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
const dt = (iso: string | null | undefined) =>
  iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '—';
const sinal = (v: number) => (v > 0 ? '+' : '');

export interface OpcoesImpressaoMargem {
  unidade: string;
  /** emissão da última leitura (ISO) */
  emissao: string | null;
  /** texto do recorte, ex.: "Entradas novas da última leitura · COLGATE" */
  recorte: string;
  incluir: 'ambos' | 'caiu' | 'subiu';
}

function linhas(itens: ComparacaoMargem[]) {
  return itens.map(({ atual: a, anterior: p, dMc, dCusto, dPv }) => `
    <tr>
      <td class="cod">${esc(a.codigo)}</td>
      <td><b>${esc(a.descricao)}</b><small>${esc(a.fornecedor ?? '')}</small></td>
      <td class="c">${dt(p?.data_entrada)} → <b>${dt(a.data_entrada)}</b></td>
      <td class="r">${n(p?.valor_entrada)} → <b>${n(a.valor_entrada)}</b>${dCusto != null ? `<small class="${dCusto >= 0.5 ? 'ruim' : dCusto <= -0.5 ? 'bom' : ''}">${sinal(dCusto)}${n(dCusto, 1)}%</small>` : ''}</td>
      <td class="r">${n(p?.pv)} → <b>${n(a.pv)}</b>${dPv != null ? `<small class="${dPv <= -0.5 ? 'ruim' : dPv >= 0.5 ? 'bom' : ''}">${sinal(dPv)}${n(dPv, 1)}%</small>` : ''}</td>
      <td class="r">${n(p?.mc)}% → <b>${n(a.mc)}%</b></td>
      <td class="r d ${dMc! < 0 ? 'ruim' : 'bom'}">${sinal(dMc!)}${n(dMc)} p.p.</td>
      <td class="ok"></td>
    </tr>`).join('');
}

function secao(titulo: string, classe: string, itens: ComparacaoMargem[]) {
  if (!itens.length) return '';
  return `
  <h3 class="${classe}">${titulo} <span>${itens.length} produto(s)</span></h3>
  <table>
    <thead><tr>
      <th style="width:52px">Código</th><th>Produto · fornecedor</th><th style="width:118px">Entrada</th>
      <th style="width:120px">Custo entrada</th><th style="width:120px">Preço venda</th>
      <th style="width:112px">Margem (MC)</th><th style="width:70px">Variação</th><th style="width:44px">Visto</th>
    </tr></thead>
    <tbody>${linhas(itens)}</tbody>
  </table>`;
}

/**
 * Imprime os produtos cuja margem mudou ≥ LIMIAR_MC em relação à entrada
 * anterior. A lista já vem recortada pela tela (aba, fornecedor, busca);
 * aqui só separa quem caiu de quem subiu e ordena pela maior variação.
 */
export function imprimirMargens(itens: ComparacaoMargem[], op: OpcoesImpressaoMargem) {
  const comVar = itens.filter((c) => c.dMc != null && Math.abs(c.dMc) >= LIMIAR_MC);
  const caiu = comVar.filter((c) => c.dMc! < 0).sort((a, b) => a.dMc! - b.dMc!);
  const subiu = comVar.filter((c) => c.dMc! > 0).sort((a, b) => b.dMc! - a.dMc!);
  const mostraCaiu = op.incluir !== 'subiu';
  const mostraSubiu = op.incluir !== 'caiu';
  const total = (mostraCaiu ? caiu.length : 0) + (mostraSubiu ? subiu.length : 0);
  const emissao = op.emissao ? new Date(op.emissao).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';

  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Alterações de margem — ${esc(emissao)}</title>
<style>
 @page{size:A4 landscape;margin:9mm}
 *{box-sizing:border-box}
 body{font-family:"Segoe UI",Arial,sans-serif;color:#0d2038;margin:0;font-size:10px}
 .ph{display:flex;align-items:center;gap:16px;border-bottom:3px solid #005da8;padding-bottom:8px;margin-bottom:10px}
 .ph img{height:42px}
 .tt{flex:1}
 .tt small{color:#5b6b80;font-size:9.5px;letter-spacing:1.5px;text-transform:uppercase}
 .tt h2{margin:0;font-size:18px;color:#005da8;text-transform:uppercase;letter-spacing:.5px}
 .pd{text-align:right;font-size:9.5px;color:#33465e;white-space:nowrap}
 .pd b{display:block;font-size:13px;color:#0d2038}
 .resumo{display:flex;gap:8px;margin-bottom:6px;font-size:9px;color:#5b6b80;flex-wrap:wrap}
 .resumo span{border:1px solid #cfdae8;border-radius:8px;padding:3px 10px;text-transform:uppercase;letter-spacing:.4px}
 .resumo b{color:#0d2038;font-size:12px}
 .resumo .c b{color:#b3261e} .resumo .s b{color:#1e7d43}
 .recorte{font-size:9.5px;color:#33465e;margin-bottom:8px}
 h3{font-size:12px;margin:12px 0 5px;padding:4px 8px;border-radius:5px;text-transform:uppercase;letter-spacing:.5px}
 h3 span{font-weight:400;font-size:10px;margin-left:6px;text-transform:none;letter-spacing:0}
 h3.caiu{background:#fdeeed;color:#b3261e} h3.subiu{background:#eef8f2;color:#1e7d43}
 table{width:100%;border-collapse:collapse;table-layout:fixed}
 thead{display:table-header-group}
 tr{page-break-inside:avoid}
 th{background:#005da8;color:#fff;font-size:8.5px;text-transform:uppercase;letter-spacing:.5px;padding:4px 5px;border:1px solid #005da8;text-align:left}
 td{border:1px solid #cfdae8;padding:3px 5px;vertical-align:top;font-size:9.3px;overflow-wrap:anywhere}
 td small{display:block;color:#5b6b80;font-size:8px}
 td.cod{color:#33465e}
 td.c{white-space:nowrap}
 td.r{text-align:right;white-space:nowrap}
 td.d{font-weight:800;font-size:10.5px}
 .ruim{color:#b3261e} .bom{color:#1e7d43}
 small.ruim,small.bom{font-weight:700}
 td.ok{background:#fff}
 .vazio{padding:30px;text-align:center;color:#5b6b80;font-size:12px;border:1px dashed #cfdae8;border-radius:8px}
 .pfoot{margin-top:10px;display:flex;justify-content:space-between;font-size:8.5px;color:#5b6b80}
 @media print{ body{-webkit-print-color-adjust:exact;print-color-adjust:exact} }
</style></head><body>
<div class="ph">
  <img src="${location.origin}/dilnor-logo.png" alt="">
  <div class="tt"><small>Sistema de Gestão Logística · ${esc(op.unidade)} · Compras</small>
    <h2>Alterações de margem por entrada</h2></div>
  <div class="pd">Relatório 227 de<b>${esc(emissao)}</b>Impresso em ${new Date().toLocaleString('pt-BR')}</div>
</div>
<div class="resumo">
  ${mostraCaiu ? `<span class="c">Margem caiu <b>${caiu.length}</b></span>` : ''}
  ${mostraSubiu ? `<span class="s">Margem subiu <b>${subiu.length}</b></span>` : ''}
  <span>Variação mínima <b>${n(LIMIAR_MC, 1)} p.p.</b></span>
</div>
<div class="recorte">Recorte: ${esc(op.recorte)}. Comparação de cada produto com a entrada anterior dele.</div>
${total ? `${mostraCaiu ? secao('Margem caiu', 'caiu', caiu) : ''}${mostraSubiu ? secao('Margem subiu', 'subiu', subiu) : ''}`
    : '<div class="vazio">Nenhuma margem mudou neste recorte.</div>'}
<div class="pfoot">
  <span>Custo e preço: variação % sobre a entrada anterior · Margem: diferença em pontos percentuais (p.p.)</span>
  <span>${esc(op.unidade)} · página gerada pelo sistema</span>
</div>
</body></html>`;

  const janela = window.open('', '_blank');
  if (!janela) { alert('O navegador bloqueou a janela de impressão. Libere os pop-ups para este site.'); return; }
  janela.document.write(html);
  janela.document.close();
  // espera a logo carregar para não sair um quadro vazio no cabeçalho
  janela.onload = () => { janela.focus(); janela.print(); };
}
