'use client';

import { CircleCheck, KeyRound, Loader2, TriangleAlert } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { FormNovaSenha } from '@/components/layout/FormNovaSenha';
import { getSupabase } from '@/lib/supabase';

type Estado = 'abrindo' | 'pronto' | 'invalido' | 'feito';

/**
 * Página do link "Esqueci minha senha" que chega por e-mail.
 *
 * Aceita os dois formatos de link do Supabase:
 *   ?token_hash=...&type=recovery  (modelo de e-mail recomendado — funciona
 *                                   mesmo abrindo o link em outro aparelho)
 *   ?code=...                      (modelo padrão — só funciona no mesmo
 *                                   navegador em que o link foi pedido)
 * O cliente do Supabase troca o ?code sozinho ao carregar; aqui só se confere
 * se a sessão de recuperação abriu.
 */
export default function RedefinirSenhaPage() {
  const [estado, setEstado] = useState<Estado>('abrindo');
  const [motivo, setMotivo] = useState<string | null>(null);

  /* eslint-disable react-hooks/set-state-in-effect -- lê o link do e-mail uma vez, na montagem */
  useEffect(() => {
    const sb = getSupabase();
    if (!sb) { setEstado('invalido'); setMotivo('Banco não configurado.'); return; }
    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.slice(1));
    const erroUrl = url.searchParams.get('error_description') ?? hash.get('error_description');
    if (erroUrl) {
      setEstado('invalido');
      setMotivo(/expired|invalid/i.test(erroUrl) ? 'O link expirou ou já foi usado.' : erroUrl);
      return;
    }

    let cancelado = false;
    (async () => {
      const tokenHash = url.searchParams.get('token_hash');
      if (tokenHash) {
        const { error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' });
        if (cancelado) return;
        if (error) { setEstado('invalido'); setMotivo('O link expirou ou já foi usado.'); return; }
        // tira o token do endereço: recarregar a página não deve tentar usar de novo
        window.history.replaceState(null, '', '/redefinir-senha');
        setEstado('pronto');
        return;
      }
      // ?code=... ou #access_token=...: o cliente já trocou ao iniciar
      const { data } = await sb.auth.getSession();
      if (cancelado) return;
      if (data.session) { window.history.replaceState(null, '', '/redefinir-senha'); setEstado('pronto'); }
      else {
        setEstado('invalido');
        setMotivo(url.searchParams.get('code')
          ? 'Abra o link no mesmo navegador em que pediu a troca de senha, ou peça um link novo.'
          : 'Este endereço só funciona a partir do link enviado por e-mail.');
      }
    })();
    return () => { cancelado = true; };
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6">
          <Image src="/dilnor-logo.png" alt="" width={56} height={56}
            className="mb-5 rounded-2xl bg-white p-1.5 ring-1 ring-black/5 sombra" priority />
          <h1 className="flex items-center gap-2 text-[24px] font-semibold tracking-tight">
            <KeyRound aria-hidden className="size-6 text-marinho-500" /> Nova senha
          </h1>
          <p className="mt-1 text-sm txt-fraco">Escolha a senha que você vai usar daqui em diante.</p>
        </div>

        <div className="painel sombra-lg rounded-2xl p-6">
          {estado === 'abrindo' && (
            <p className="flex items-center gap-2 text-sm txt-fraco">
              <Loader2 aria-hidden className="size-4 animate-spin" /> Conferindo o link…
            </p>
          )}
          {estado === 'invalido' && (
            <div>
              <p className="flex items-start gap-2 text-sm text-erro-600">
                <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" /> {motivo}
              </p>
              <Link href="/entrar?esqueci=1"
                className="mt-4 flex w-full items-center justify-center rounded-xl bg-marinho-800 px-4 py-3 text-sm font-semibold text-white">
                Pedir um link novo
              </Link>
            </div>
          )}
          {estado === 'pronto' && <FormNovaSenha aoConcluir={() => setEstado('feito')} />}
          {estado === 'feito' && (
            <div className="text-center">
              <CircleCheck aria-hidden className="mx-auto size-10 text-ok-600" />
              <p className="mt-3 text-[15px] font-semibold">Senha trocada</p>
              <p className="mt-1 text-sm txt-fraco">Você já está dentro do sistema com a senha nova.</p>
              <Link href="/"
                className="mt-4 flex w-full items-center justify-center rounded-xl bg-marinho-800 px-4 py-3 text-sm font-semibold text-white">
                Entrar no sistema
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
