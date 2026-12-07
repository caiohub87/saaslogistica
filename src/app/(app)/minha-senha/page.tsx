'use client';

import { CircleCheck, KeyRound, ShieldAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { FormNovaSenha } from '@/components/layout/FormNovaSenha';
import { getSupabase } from '@/lib/supabase';
import { useSessao } from '@/providers/SessionProvider';

/**
 * Trocar minha senha.
 *
 * Também é para onde o sistema manda quem entrou com senha provisória
 * (usuarios.trocar_senha): o layout não deixa sair daqui antes de trocar.
 */
export default function MinhaSenhaPage() {
  const { usuario, demo, recarregar } = useSessao();
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [pronto, setPronto] = useState(false);
  const obrigatoria = !!usuario?.trocar_senha;

  useEffect(() => {
    const sb = getSupabase();
    if (!sb || demo) return;
    void sb.auth.getUser().then((r: { data: { user: { email?: string } | null } }) => setEmail(r.data.user?.email ?? null));
  }, [demo]);

  return (
    <div className="mx-auto max-w-md motion-safe:animate-entrada">
      <header className="mb-5">
        <h1 className="flex items-center gap-2 text-xl font-bold">
          <KeyRound aria-hidden className="size-5 text-marinho-500" />
          Trocar minha senha
        </h1>
        {!obrigatoria && <p className="mt-1 text-sm txt-fraco">Confirme a senha atual e escolha uma nova.</p>}
      </header>

      {obrigatoria && !pronto && (
        <div className="mb-4 flex items-start gap-2.5 rounded-2xl bg-ouro-100 px-4 py-3 text-[13px] text-ouro-700">
          <ShieldAlert aria-hidden className="mt-0.5 size-4.5 shrink-0" />
          <span>
            <b>Você entrou com uma senha provisória.</b> Escolha uma senha só sua para continuar — o sistema
            libera as telas assim que a troca for feita.
          </span>
        </div>
      )}

      <section className="painel sombra rounded-2xl p-5">
        {demo ? (
          <p className="text-sm txt-fraco">No modo de demonstração não há senha para trocar.</p>
        ) : pronto ? (
          <div className="py-4 text-center">
            <CircleCheck aria-hidden className="mx-auto size-10 text-ok-600" />
            <p className="mt-3 text-[15px] font-semibold">Senha trocada</p>
            <p className="mt-1 text-sm txt-fraco">Da próxima vez, entre com a senha nova.</p>
            <button type="button" onClick={() => router.replace('/')}
              className="mt-4 rounded-xl bg-marinho-800 px-5 py-2.5 text-sm font-semibold text-white">
              Ir para o início
            </button>
          </div>
        ) : !email ? (
          <p className="text-sm txt-fraco">Carregando…</p>
        ) : (
          <FormNovaSenha
            email={email}
            aoConcluir={async () => { await recarregar(); setPronto(true); }}
          />
        )}
      </section>
    </div>
  );
}
