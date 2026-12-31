const WORKSPACE_PREFIXES = ["/usage", "/profile", "/admin"] as const;

export function usesWorkspaceShell(pathname: string): boolean {
  if (pathname === "/") return true;
  return WORKSPACE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}
