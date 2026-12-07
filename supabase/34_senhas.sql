-- ============================================================
-- SENHAS: trocar a própria senha e senha provisória
-- ------------------------------------------------------------
-- ADITIVO. Rode depois de 10_usuarios_permissoes.sql.
--
-- trocar_senha = true  -> no próximo acesso a pessoa cai direto na tela
--                         "Trocar minha senha" e só sai de lá depois de
--                         trocar. O administrador marca ao liberar alguém
--                         com senha provisória, ou quando reseta a senha
--                         no painel do Supabase.
-- ============================================================

alter table usuarios add column if not exists trocar_senha boolean not null default false;

-- A pessoa não tem permissão de escrever em `usuarios` (só o administrador).
-- Esta função deixa ela desmarcar SÓ a própria marca, e nada mais, depois de
-- trocar a senha. security definer por isso; o "where id = auth.uid()" é o
-- que impede mexer em outra pessoa.
create or replace function senha_trocada()
returns void language sql security definer set search_path = public as $$
  update usuarios set trocar_senha = false where id = auth.uid();
$$;

grant execute on function senha_trocada() to authenticated;
