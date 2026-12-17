"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import {
  ROTINAS_DEPENDENTES_WHATSAPP,
  useWhatsappIntegracao,
} from "@/hooks/use-whatsapp-integracao";

export interface MenuItem {
  id: string;
  nome: string;
  icone?: string | null;
  rota?: string | null;
  ordem: number;
  disponivelTelaPequena: boolean;
  rotinas: { id: string; codigo: string; nome: string; disponivelTelaPequena: boolean }[];
  /** Segundo (e último) nível da árvore — ver EstruturaService.validarMenuPai. */
  submenus?: MenuItem[];
}

/**
 * A tela de uma rota está liberada para o celular? Vale a regra dos três
 * níveis: módulo, menu (ou submenu) e ao menos uma rotina precisam estar
 * marcados. É a mesma conta do guard de rota e do menu lateral.
 */
export function rotaDisponivelNoCelular(
  modulos: ModuloComMenus[] | undefined,
  rota: string,
): boolean {
  for (const modulo of modulos ?? []) {
    for (const menu of modulo.menus) {
      for (const candidato of [menu, ...(menu.submenus ?? [])]) {
        if (candidato.rota !== rota) continue;
        return (
          modulo.disponivelTelaPequena &&
          (candidato === menu || menu.disponivelTelaPequena) &&
          candidato.disponivelTelaPequena &&
          candidato.rotinas.some((rotina) => rotina.disponivelTelaPequena)
        );
      }
    }
  }
  return false;
}

export interface ModuloComMenus {
  id: string;
  nome: string;
  icone?: string | null;
  ordem: number;
  disponivelTelaPequena: boolean;
  menus: MenuItem[];
}

/**
 * Menu lateral filtrado pelas permissões (`<rotinaCodigo>.visualizar`) da
 * empresa ativa. Um menu só aparece se pelo menos uma das rotinas que ele
 * agrupa for visível ao usuário; um módulo só aparece se sobrar algum menu.
 * O perfil Admin (sistemaBase) recebe todas as permissões no seed, então
 * naturalmente enxerga tudo sem tratamento especial aqui.
 *
 * Rotinas que dependem de uma integração externa (ver
 * `ROTINAS_DEPENDENTES_WHATSAPP`) somem enquanto a integração está desligada,
 * mesmo para quem tem a permissão: o item levaria a uma tela sem serventia.
 */
/**
 * Módulo da administração do SaaS, montado no cliente em vez de vir de
 * `/modulos`.
 *
 * Não dá para ele nascer do catálogo como os outros: lá a visibilidade sai de
 * `<rotina>.visualizar`, permissão vive em perfil, e **perfis são globais** —
 * compartilhados por todas as empresas. Conceder a rotina ao Administrador
 * Empresa a daria a todo administrador de tenant, que é exatamente quem este
 * módulo precisa manter de fora. O corte aqui é `administradorPlataforma` do
 * usuário logado — vem do perfil do vínculo ATIVO (Perfil.administraPlataforma),
 * o mesmo que a API confere no `PlatformAdminGuard`.
 *
 * Isto é conveniência de navegação, não controle de acesso: quem digitar a URL
 * à mão continua batendo no 403 da API.
 */
const MODULO_PLATAFORMA: ModuloComMenus = {
  id: "plataforma",
  nome: "Plataforma",
  icone: "shield",
  // Depois de Administração (1) e antes de Comercial (2), porque quem
  // administra o SaaS entra por aqui.
  ordem: 0,
  disponivelTelaPequena: false,
  menus: [
    // Hierarquia Grupo econômico → Empresa: o grupo vem antes.
    {
      id: "plataforma-grupos",
      nome: "Grupos econômicos",
      icone: "network",
      rota: "/plataforma/grupos",
      ordem: 0,
      disponivelTelaPequena: false,
      rotinas: [],
    },
    {
      id: "plataforma-empresas",
      nome: "Empresas",
      icone: "building-2",
      rota: "/plataforma/empresas",
      ordem: 1,
      disponivelTelaPequena: false,
      rotinas: [],
    },
    {
      id: "plataforma-planos",
      nome: "Pacotes & Planos",
      icone: "package",
      rota: "/plataforma/planos",
      ordem: 2,
      disponivelTelaPequena: false,
      rotinas: [],
    },
    {
      id: "plataforma-assinaturas",
      nome: "Assinaturas & Cobranças",
      icone: "credit-card",
      rota: "/plataforma/assinaturas",
      ordem: 3,
      disponivelTelaPequena: false,
      rotinas: [],
    },
    {
      id: "plataforma-admins",
      nome: "Administradores",
      icone: "user-cog",
      rota: "/plataforma/admins",
      ordem: 4,
      disponivelTelaPequena: false,
      rotinas: [],
    },
    {
      id: "plataforma-auditoria",
      nome: "Registro de alterações",
      icone: "scroll-text",
      rota: "/plataforma/auditoria",
      ordem: 5,
      disponivelTelaPequena: false,
      rotinas: [],
    },
    {
      id: "plataforma-erros",
      nome: "Erros",
      icone: "bug",
      rota: "/plataforma/erros",
      ordem: 6,
      disponivelTelaPequena: false,
      rotinas: [],
    },
    {
      id: "plataforma-armazenamento",
      nome: "Armazenamento",
      icone: "hard-drive",
      rota: "/plataforma/armazenamento",
      ordem: 7,
      disponivelTelaPequena: false,
      rotinas: [],
    },
    {
      id: "plataforma-backups",
      nome: "Backups de empresas",
      icone: "archive",
      rota: "/plataforma/backups",
      ordem: 8,
      disponivelTelaPequena: false,
      rotinas: [],
    },
    {
      id: "plataforma-servicos-externos",
      nome: "Endereços dos serviços",
      icone: "network",
      rota: "/plataforma/servicos-externos",
      ordem: 9,
      disponivelTelaPequena: false,
      rotinas: [],
    },
  ],
};

export function useMenu() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const permissoes = useAuthStore((s) => s.user?.permissoes);
  const administradorPlataforma = useAuthStore(
    (s) => s.user?.administradorPlataforma,
  );
  const { ativo: whatsappAtivo } = useWhatsappIntegracao();

  const query = useQuery({
    queryKey: ["modulos"],
    queryFn: () => apiFetch<ModuloComMenus[]>("/modulos"),
    enabled: !!accessToken,
    staleTime: 5 * 60_000,
  });

  const data = useMemo(() => {
    if (!query.data || !permissoes) return undefined;
    const podeVer = (codigo: string) =>
      permissoes.includes(`${codigo}.visualizar`) &&
      (whatsappAtivo === true ||
        !ROTINAS_DEPENDENTES_WHATSAPP.includes(codigo));

    /**
     * Um menu que só agrupa (sem rota nem rotina própria) sobrevive se algum
     * submenu sobreviver — senão o grupo sumiria levando junto os filhos que o
     * usuário pode ver.
     */
    const filtrarMenu = (menu: MenuItem): MenuItem | null => {
      const submenus = (menu.submenus ?? [])
        .map(filtrarMenu)
        .filter((sub): sub is MenuItem => sub !== null);
      const rotinas = (menu.rotinas ?? []).filter((rotina) => podeVer(rotina.codigo));
      if (rotinas.length === 0 && submenus.length === 0) return null;
      return { ...menu, rotinas, submenus };
    };

    const doCatalogo = query.data
      .map((modulo) => ({
        ...modulo,
        menus: modulo.menus
          .map(filtrarMenu)
          .filter((menu): menu is MenuItem => menu !== null),
      }))
      .filter((modulo) => modulo.menus.length > 0);

    // O módulo da plataforma não passa pelo filtro de permissão acima porque
    // não tem rotinas — ver o comentário em MODULO_PLATAFORMA.
    return administradorPlataforma
      ? [MODULO_PLATAFORMA, ...doCatalogo]
      : doCatalogo;
  }, [query.data, permissoes, whatsappAtivo, administradorPlataforma]);

  return { ...query, data };
}
