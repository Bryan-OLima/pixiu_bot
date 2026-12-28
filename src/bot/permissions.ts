// Permissões por ação (ARCHITECTURE_BOT.md, seção 6). Lógica pura.
import type { Permissions, Role } from "../config/types.js";

/**
 * O usuário pode usar a ação se algum dos papéis dele estiver na lista (ou a lista tiver "todos").
 * O broadcaster sempre pode. Ação sem permissão definida: só o broadcaster.
 */
export function canUse(roles: readonly Role[], action: string, permissions: Permissions): boolean {
  if (roles.includes("broadcaster")) return true;
  const allowed = permissions[action];
  if (!allowed) return false;
  return allowed.includes("todos") || roles.some((r) => allowed.includes(r));
}
