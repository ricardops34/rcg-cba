"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { useAuthGuard } from "@/hooks/use-auth-guard";
import { useIsMobile } from "@/hooks/use-mobile";
import { AppSidebar, MobileSidebar } from "@/components/layout/app-sidebar";
import { AppTopbar } from "@/components/layout/app-topbar";
import { PlataformaAccessGate } from "@/components/auth/plataforma-access-gate";
import { AgenteFab } from "@/components/agente/agente-fab";
import { OrcamentoJanela } from "@/components/crud/orcamento-janela";
import { ConfirmarHost } from "@/components/ui/confirmar";
import { ResponsiveRouteGuard } from "@/components/layout/responsive-route-guard";
import { FaixaInstitucional } from "@/components/layout/faixa-institucional";
import { AvisoAvaliacao } from "@/components/layout/aviso-avaliacao";
import { AvisoSuportePlataforma } from "@/components/layout/aviso-suporte-plataforma";
import { AvisoPersonificacao } from "@/components/layout/aviso-personificacao";
import { TourProvider } from "@/components/tour/tour-provider";
import { RegistroUsoRotina } from "@/components/layout/registro-uso-rotina";
import { AppCelularLogado } from "@/components/layout/app-celular-logado";
import { FaixaAtivarAvisos } from "@/components/layout/faixa-ativar-avisos";

const PAGE_TITLES: Record<string, { title: string; subtitle: string }> = {
  "/": { title: "Mural de atalhos", subtitle: "Acesso rápido e comunicados" },
  "/admin/empresas": { title: "Empresas", subtitle: "Cadastro base" },
  "/admin/usuarios": { title: "Usuários", subtitle: "Cadastro e permissões" },
  "/admin/perfis": { title: "Perfis", subtitle: "Papéis e permissões (RBAC)" },
  "/admin/suporte-acesso": { title: "Liberação de Suporte", subtitle: "Acesso da Plataforma e auditoria" },
  "/admin/estrutura": {
    title: "Estrutura de menu",
    subtitle: "Módulos, menus e rotinas",
  },
  "/admin/clientes-config": {
    title: "Campos do Cliente",
    subtitle: "Defina quais campos podem ser alterados",
  },
  "/admin/acessos": {
    title: "Acessos",
    subtitle: "Entradas, tempo de uso e tentativas sem sucesso",
  },
  "/cadastros/clientes-alteracoes": {
    title: "Alterações de Cliente",
    subtitle: "Aprove ou recuse mudanças no cadastro",
  },
  "/admin/agente": {
    title: "Agente IA",
    subtitle: "Chave de API, personalidade e ajustes do assistente",
  },
  "/gerencial/sugestao-compra": {
    title: "Sugestão de Compra",
    subtitle: "O que clientes parecidos compram e este ainda não",
  },
  "/perfil": { title: "Meu perfil", subtitle: "Dados da conta" },
  "/comercial/produtos": {
    title: "Produtos",
    subtitle: "Catálogo de produtos",
  },
};

export default function AppShellLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isReady } = useAuthGuard();
  const pathname = usePathname();
  const isMobile = useIsMobile();
  const [collapsed, setCollapsed] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);

  if (!isReady) {
    return (
      <div className="flex min-h-svh items-center justify-center text-muted-foreground">
        Carregando...
      </div>
    );
  }

  const page = PAGE_TITLES[pathname];
  const handleToggleSidebar = () => {
    if (isMobile) setMobileOpen((open) => !open);
    else setCollapsed((c) => !c);
  };

  return (
    <PlataformaAccessGate>
      <TourProvider>
        <RegistroUsoRotina />
        <div className="flex min-h-svh w-full max-w-full min-w-0 flex-col overflow-x-clip">
          <FaixaInstitucional />
          <AvisoAvaliacao />
          <AvisoSuportePlataforma />
          <AvisoPersonificacao />
          <AppCelularLogado />
          <FaixaAtivarAvisos />

          <div className="flex min-h-0 flex-1">
            <AppSidebar collapsed={collapsed} />
            <MobileSidebar open={mobileOpen} onOpenChange={setMobileOpen} />
            <div className="flex min-w-0 flex-1 flex-col">
              <AppTopbar
                onToggleSidebar={handleToggleSidebar}
                title={page?.title}
                subtitle={page?.subtitle}
              />
              <main className="flex-1 overflow-y-auto overflow-x-hidden bg-muted/30 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4 lg:p-6">
                <ResponsiveRouteGuard>{children}</ResponsiveRouteGuard>
              </main>
            </div>
          </div>

          {/* Montado uma vez no shell: fica disponível em toda tela do app e não
          existe no login. */}
          <AgenteFab />
          {/* O orçamento em andamento: sobrevive à navegação e minimiza no carrinho. */}
          <OrcamentoJanela />
          {/* Confirmações das telas (confirmar()), no lugar de window.confirm. */}
          <ConfirmarHost />
        </div>
      </TourProvider>
    </PlataformaAccessGate>
  );
}
