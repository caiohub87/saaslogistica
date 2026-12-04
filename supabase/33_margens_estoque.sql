-- ============================================================
-- MARGEM POR ENTRADA: estoque, para os itens a desativar
-- ------------------------------------------------------------
-- ADITIVO: só acrescenta colunas em margem_entradas. Rode DEPOIS de
-- 32_margens.sql. Pode rodar de novo sem problema.
--
-- Produto com "*" no fim da descrição está marcado para desativar, mas só
-- pode ser desativado com o estoque zerado. O relatório 227 traz o estoque
-- (Estoque > Disp.), os dias de cobertura e os pedidos de compra em aberto;
-- cada leitura atualiza esses números na entrada mais recente do produto.
-- ============================================================

alter table margem_entradas add column if not exists estoque numeric;           -- Estoque > Disp. (em caixas, pode ser fração)
alter table margem_entradas add column if not exists dias_estoque numeric;      -- Estoque > Dias
alter table margem_entradas add column if not exists giro_dia numeric;          -- Média Giro > Dia
alter table margem_entradas add column if not exists qt_cx numeric;             -- Qt.Cx (unidades por caixa)
alter table margem_entradas add column if not exists pedidos_pendentes numeric; -- Pedidos Pendentes (Compra)
