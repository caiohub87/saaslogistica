'use client';

import { FlaskConical, Loader2, LogOut, ShieldAlert } from 'lucide-react';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { BarraTopo, Sidebar } from '@/components/layout/Sidebar';
import { TopNav } from '@/components/layout/TopNav';
import { RelatorioProvider } from '@/providers/RelatorioProvider';
import { useSessao } from '@/providers/SessionProvider';

/**
 * Camada protegida: sem login válido, ninguém passa daqui.
 * O bloqueio de verdade é a RLS no banco — isto aqui só evita telas quebradas.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { carregando, usuario, erro, demo, sair } = useSessao();
  const router = useRouter();
  const caminho = usePathname();
  // senha provisória (SQL 34): nada além da troca de senha até ela ser feita
  const trocaObrigatoria = !!usuario?.trocar_senha && !demo;

  useEffect(() => {
    if (!carregando && !usuario && !erro) router.replace('/entrar');
  }, [carregando, usuario, erro, router]);

  useEffect(() => {
    if (trocaObrigatoria && caminho !== '/minha-senha') router.replace('/minha-senha');
  }, [trocaObrigatoria, caminho, router]);

  if (carregando) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Loader2 aria-hidden className="size-7 animate-spin text-marinho-500" />
        <span className="sr-only">Carregando…</span>
      </div>
    );
  }

  if (erro) {
    return (
      <div className="flex min-h-dvh items-center justify-center px-6">
        <div className="painel sombra w-full max-w-md rounded-2xl p-6 text-center">
          <span className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-ouro-100 text-ouro-700">
            <ShieldAlert aria-hidden className="size-6" />
          </span>
          <h1 className="text-lg font-bold">Acesso não liberado</h1>
          <p className="mt-2 text-sm txt-fraco">{erro}</p>
          <button
            type="button"
            onClick={() => router.replace('/entrar')}
            className="mt-5 rounded-xl bg-marinho-800 px-5 py-2.5 text-sm font-semibold text-white"
          >
            Voltar para a entrada
          </button>
        </div>
      </div>
    );
  }

  if (!usuario) return null;

  if (trocaObrigatoria) {
    // sem menu: a única saída é trocar a senha (ou sair)
    return (
      <div className="min-h-dvh">
        <header className="flex items-center gap-3 border-b borda px-5 py-3">
          <Image src="/dilnor-logo.png" alt="" width={34} height={34} className="rounded-lg bg-white p-0.5" />
          <span className="text-[14px] font-semibold">Gestão Logística</span>
          <button type="button" onClick={() => void sair()}
            className="ml-auto flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold txt-fraco hover:text-erro-600">
            <LogOut aria-hidden className="size-4" /> Sair
          </button>
        </header>
        <main id="conteudo" className="px-4 py-8">
          {caminho === '/minha-senha' ? children : null}
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-dvh">
      {/* no computador o aviso fica no rodapé do menu lateral */}
      {demo && (
        <div className="flex items-center justify-center gap-2 bg-ouro-500 px-4 py-1.5 text-center text-[12.5px] font-semibold text-marinho-950 lg:hidden">
          <FlaskConical aria-hidden className="size-3.5 shrink-0" />
          Modo de demonstração — sem login. Nada aqui é gravado no banco.
        </div>
      )}
      <RelatorioProvider unidade={usuario.unidade}>
        <Sidebar />
        <div className="lg:pl-[264px]">
          <TopNav />
          <BarraTopo />
          <main id="conteudo" className="mx-auto max-w-[1600px] px-4 py-6 lg:px-8 lg:py-8">
            {children}
          </main>
        </div>
      </RelatorioProvider>
    </div>
  );
}
