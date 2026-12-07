'use client';

import { Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
import { useState } from 'react';

import { getSupabase } from '@/lib/supabase';

export const SENHA_MIN = 8;

/** Traduz as mensagens do Supabase Auth que a pessoa pode encontrar aqui. */
export function erroSenha(m: string) {
  if (/different from the old/i.test(m)) return 'A senha nova precisa ser diferente da atual.';
  if (/weak|at least|characters|should contain/i.test(m)) return `Senha fraca: use pelo menos ${SENHA_MIN} caracteres, misturando letras e números.`;
  if (/reauthentication|nonce/i.test(m)) return 'O Supabase pediu para confirmar a identidade. Saia, entre de novo e troque a senha logo em seguida.';
  if (/session|jwt|expired/i.test(m)) return 'Sua sessão expirou. Peça um link novo ou entre de novo.';
  if (/rate limit|too many/i.test(m)) return 'Muitas tentativas seguidas. Aguarde alguns minutos.';
  return m;
}

/**
 * Formulário de senha nova.
 *
 * `email` presente = pede a senha atual e a confere antes (trocar a própria
 * senha). Sem `email` = já há uma sessão de recuperação aberta pelo link do
 * e-mail, então só pede a senha nova.
 *
 * Depois de trocar, desmarca o "trocar no próximo acesso" (SQL 34). Se a
 * função ainda não existe no banco, segue sem ela — a troca já valeu.
 */
export function FormNovaSenha({ email, aoConcluir, rotuloBotao = 'Salvar senha nova' }: {
  email?: string | null;
  aoConcluir: () => void | Promise<void>;
  rotuloBotao?: string;
}) {
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [confirma, setConfirma] = useState('');
  const [ver, setVer] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    if (nova.length < SENHA_MIN) { setErro(`A senha nova precisa ter pelo menos ${SENHA_MIN} caracteres.`); return; }
    if (nova !== confirma) { setErro('A confirmação não bate com a senha nova.'); return; }
    if (email && nova === atual) { setErro('A senha nova precisa ser diferente da atual.'); return; }
    const sb = getSupabase();
    if (!sb) { setErro('Banco não configurado.'); return; }

    setEnviando(true);
    if (email) {
      // confere a senha atual: quem pegou o computador destravado não troca a senha de ninguém
      const { error } = await sb.auth.signInWithPassword({ email, password: atual });
      if (error) { setEnviando(false); setErro('A senha atual está incorreta.'); return; }
    }
    const { error } = await sb.auth.updateUser({ password: nova });
    if (error) { setEnviando(false); setErro(erroSenha(error.message)); return; }
    await sb.rpc('senha_trocada');
    setEnviando(false);
    await aoConcluir();
  }

  const campo = 'painel-2 w-full rounded-xl border borda px-3.5 py-2.5 pr-11 text-sm outline-none focus:border-marinho-500';
  const tipo = ver ? 'text' : 'password';

  return (
    <form onSubmit={salvar} noValidate className="flex flex-col gap-3">
      {email && (
        <label className="block">
          <span className="mb-1 block text-[13px] font-semibold">Senha atual</span>
          <input type={tipo} autoComplete="current-password" value={atual}
            onChange={(e) => setAtual(e.target.value)} className={campo} required />
        </label>
      )}
      <label className="block">
        <span className="mb-1 block text-[13px] font-semibold">Senha nova</span>
        <span className="relative block">
          <input type={tipo} autoComplete="new-password" value={nova}
            onChange={(e) => setNova(e.target.value)} className={campo} required minLength={SENHA_MIN} />
          <button type="button" onClick={() => setVer((v) => !v)} aria-label={ver ? 'Ocultar senhas' : 'Mostrar senhas'}
            className="absolute right-1.5 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-lg txt-fraco hover:bg-[var(--painel-2)]">
            {ver ? <EyeOff aria-hidden className="size-4.5" /> : <Eye aria-hidden className="size-4.5" />}
          </button>
        </span>
        <span className="mt-1 block text-[11.5px] txt-fraco">Pelo menos {SENHA_MIN} caracteres. Misture letras e números.</span>
      </label>
      <label className="block">
        <span className="mb-1 block text-[13px] font-semibold">Repita a senha nova</span>
        <input type={tipo} autoComplete="new-password" value={confirma}
          onChange={(e) => setConfirma(e.target.value)} className={campo} required />
      </label>

      {erro && <p role="alert" className="rounded-xl bg-erro-500/10 px-3.5 py-2.5 text-sm text-erro-600">{erro}</p>}

      <button type="submit" disabled={enviando}
        className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-marinho-800 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60">
        {enviando ? <Loader2 aria-hidden className="size-4.5 animate-spin" /> : <KeyRound aria-hidden className="size-4.5" />}
        {enviando ? 'Salvando…' : rotuloBotao}
      </button>
    </form>
  );
}
