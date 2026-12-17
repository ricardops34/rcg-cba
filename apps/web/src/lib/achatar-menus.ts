/**
 * Menus e submenus numa lista só, na ordem da tela. Quem lê as rotinas da
 * árvore precisa disto: percorrer apenas `modulo.menus` perde tudo o que está
 * dentro de um grupo.
 */
export function achatarMenus<T extends { submenus?: T[] }>(menus: T[]): T[] {
  return menus.flatMap((menu) => [menu, ...achatarMenus(menu.submenus ?? [])]);
}
