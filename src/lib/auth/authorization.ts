export type Role = "owner" | "admin" | "member" | "viewer";
export type Permission = "read" | "manage" | "ownership";
const grants: Record<Permission, readonly Role[]> = {
  read: ["owner", "admin", "member", "viewer"],
  manage: ["owner", "admin"],
  ownership: ["owner"],
};
export function can(role: Role, permission: Permission) {
  return grants[permission].includes(role);
}
export async function authorizeWorkspace(
  userId: string,
  workspaceId: string,
  permission: Permission,
  findMembership: (
    userId: string,
    workspaceId: string,
  ) => Promise<{ role: Role } | null>,
) {
  const membership = await findMembership(userId, workspaceId);
  if (!membership || !can(membership.role, permission))
    throw new Error("Workspace access denied.");
  return membership;
}
