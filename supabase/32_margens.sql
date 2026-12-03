-- ============================================================
-- MARGEM POR ENTRADA  ·  relatório 227 do WinThor (Ficha Técnica por Fornecedor)
-- ------------------------------------------------------------
-- ADITIVO: só cria tabelas novas. Rode depois de 10_usuarios_permissoes.sql.
--
-- A ideia: cada vez que o PDF é lido, cada produto traz a DATA da última
-- entrada. Uma linha aqui = um produto numa entrada (unidade, codigo, data).
--   data nova  -> linha nova: é uma entrada nova, compara com a anterior
--   data igual -> a mesma entrada relida: só atualiza os valores
-- Assim o histórico de margem por entrada se monta sozinho, leitura a leitura.
-- ============================================================

create table if not exists margem_entradas (
  id bigint generated always as identity primary key,
  unidade text not null,
  codigo text not null,
  descricao text not null,
  fornecedor_cod text,
  fornecedor text,
  embalagem text,
  data_entrada date not null,
  valor_entrada numeric,          -- "Última Entrada > Valor", linha da data
  valor_entrada_bruto numeric,    -- o valor da linha de cima, mesma coluna
  qtde_entrada numeric,
  ult_preco_compra numeric,       -- "Ult.P.Comp."
  pv numeric,                     -- "PV:"
  mc numeric,                     -- "MC:" (%)
  visto_em timestamptz not null,       -- emissão do 1º relatório que trouxe esta entrada
  atualizado_em timestamptz not null,  -- emissão do último relatório que a confirmou
  unique (unidade, codigo, data_entrada)
);
create index if not exists margem_entradas_codigo on margem_entradas (unidade, codigo, data_entrada desc);
create index if not exists margem_entradas_visto on margem_entradas (unidade, visto_em desc);

-- uma linha por PDF lido: quando foi emitido, quem subiu, quanto veio
create table if not exists margem_leituras (
  id bigint generated always as identity primary key,
  unidade text not null,
  emitido_em timestamptz not null,
  arquivo text,
  produtos int not null default 0,
  novas int not null default 0,
  lido_por uuid default auth.uid(),
  lido_em timestamptz not null default now(),
  unique (unidade, emitido_em)
);

-- ---------- tela no catálogo de permissões ----------
insert into app_telas (chave, nome, grupo, ordem, acoes) values
  ('margens', 'Margem por entrada', 'Compras', 117, array['ver','importar'])
on conflict (chave) do update
  set nome = excluded.nome, grupo = excluded.grupo, ordem = excluded.ordem, acoes = excluded.acoes;

-- ---------- RLS ----------
alter table margem_entradas enable row level security;
alter table margem_leituras enable row level security;

drop policy if exists "leitura margens" on margem_entradas;
drop policy if exists "escrita margens" on margem_entradas;
create policy "leitura margens" on margem_entradas for select to authenticated
  using ( unidade = minha_unidade() and pode('margens','ver') );
-- importar = inserir entradas novas e atualizar a mesma entrada relida
create policy "escrita margens" on margem_entradas for all to authenticated
  using ( unidade = minha_unidade() and pode('margens','importar') )
  with check ( unidade = minha_unidade() and pode('margens','importar') );

drop policy if exists "leitura leituras margem" on margem_leituras;
drop policy if exists "escrita leituras margem" on margem_leituras;
create policy "leitura leituras margem" on margem_leituras for select to authenticated
  using ( unidade = minha_unidade() and pode('margens','ver') );
create policy "escrita leituras margem" on margem_leituras for all to authenticated
  using ( unidade = minha_unidade() and pode('margens','importar') )
  with check ( unidade = minha_unidade() and pode('margens','importar') );

-- ============================================================
-- Conferir depois de rodar:
--   select count(*) from margem_entradas;
--   select * from margem_leituras order by emitido_em desc;
-- ============================================================
