-- =============================================================================
-- TaskManager v2 / Portal da Controladoria
-- PROJETOS: qualquer usuário logado pode CRIAR projeto
-- =============================================================================
--
-- Antes: a policy "projetos_write_admin" (FOR ALL) deixava só o admin gravar
--   em public.projetos — criar, editar e apagar.
--
-- Agora: entra uma policy só de INSERT para qualquer usuário autenticado.
--   Policies permissivas do Postgres somam (OR): o INSERT passa a valer para
--   todos, e UPDATE/DELETE continuam presos à policy de admin, que não muda.
--
-- Seguro rodar mais de uma vez (drop if exists antes do create).
-- Não apaga nem altera nenhum dado.
-- =============================================================================

drop policy if exists "projetos_insert_authenticated" on public.projetos;

create policy "projetos_insert_authenticated"
  on public.projetos for insert
  to authenticated
  with check (auth.uid() is not null);


-- ─── CONFERÊNCIA ─────────────────────────────────────────────────────────────
-- Rode em separado: deve listar a leitura para todos, a escrita do admin e a
-- nova policy de insert.
--
-- select policyname, cmd, roles, qual, with_check
-- from pg_policies
-- where schemaname = 'public' and tablename = 'projetos'
-- order by policyname;
