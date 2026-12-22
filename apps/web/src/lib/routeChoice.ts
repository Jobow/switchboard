import type { RouteChoice, RoutingSettings } from "@/lib/api";
import { DEFAULT_ROUTING, routeLabel } from "@/lib/api";
import type { StatusPayload } from "@/components/chat/types";

export const ROUTE_CHOICES: RouteChoice[] = ["auto", "ollama", "unsloth", "cloud"];

export function asRoute(route: unknown): RouteChoice {
  return ROUTE_CHOICES.includes(route as RouteChoice)
    ? (route as RouteChoice)
    : "auto";
}

export function asRouting(
  raw: Partial<RoutingSettings> | undefined,
): RoutingSettings {
  const profile = raw?.profile;
  return {
    route: asRoute(raw?.route),
    profile:
      profile === "code" || profile === "concise" || profile === "chat"
        ? profile
        : "chat",
    temperature:
      typeof raw?.temperature === "number"
        ? raw.temperature
        : DEFAULT_ROUTING.temperature,
    max_completion_tokens:
      typeof raw?.max_completion_tokens === "number"
        ? raw.max_completion_tokens
        : DEFAULT_ROUTING.max_completion_tokens,
    sampling_override: Boolean(raw?.sampling_override),
  };
}

export function routeDisplayLabel(route: string | null | undefined): string {
  if (!route) return "—";
  if (route === "local") return routeLabel("ollama");
  if (ROUTE_CHOICES.includes(route as RouteChoice)) {
    return routeLabel(route as RouteChoice);
  }
  return route;
}

export function responseRouteLabel(
  route?: string,
  model?: string,
  fallback?: boolean,
  failedSide?: string | null,
): string {
  const base = routeDisplayLabel(route);
  const withModel = model ? `${base} (${model})` : base;
  if (fallback && failedSide) {
    return `${withModel} · fell back from ${routeDisplayLabel(failedSide)}`;
  }
  if (fallback) return `${withModel} · fallback`;
  return withModel;
}

export function localRuntimeUp(status: StatusPayload | null | undefined): boolean {
  return Boolean(status?.ollama?.up || status?.unsloth?.up);
}

export function selectedLocalDown(
  status: StatusPayload | null | undefined,
  route: RouteChoice,
): boolean {
  if (!status || route === "cloud") return false;
  if (route === "unsloth") return !status.unsloth?.up;
  if (route === "ollama") return !status.ollama.up;
  if (status.local_backend === "unsloth") return !status.unsloth?.up;
  return !status.ollama.up;
}

export function routeHealth(
  status: StatusPayload | null | undefined,
  route: RouteChoice,
): { up: boolean; label: string } {
  if (route === "cloud") {
    if (!status?.cloud.configured) return { up: false, label: "Not configured" };
    return {
      up: Boolean(status.cloud.up),
      label: status.cloud.up ? "Online" : "Offline",
    };
  }
  if (route === "unsloth") {
    return {
      up: Boolean(status?.unsloth?.up),
      label: status?.unsloth?.up ? "Online" : "Offline",
    };
  }
  if (route === "ollama") {
    return {
      up: Boolean(status?.ollama.up),
      label: status?.ollama.up ? "Online" : "Offline",
    };
  }
  const localName = selectedLocalName(status, "auto");
  const localUp =
    localName === "Unsloth"
      ? Boolean(status?.unsloth?.up)
      : Boolean(status?.ollama.up);
  if (localUp) return { up: true, label: `${localName} default` };
  if (status?.cloud.up) return { up: true, label: "Cloud fallback" };
  return { up: false, label: "Unavailable" };
}

export function selectedLocalName(
  status: StatusPayload | null | undefined,
  route: RouteChoice,
): "Ollama" | "Unsloth" {
  if (route === "unsloth") return "Unsloth";
  if (route === "ollama") return "Ollama";
  return status?.local_backend === "unsloth" ? "Unsloth" : "Ollama";
}

export function localDownMessage(
  status: StatusPayload | null | undefined,
  route: RouteChoice,
): string {
  const name = selectedLocalName(status, route);
  const start =
    name === "Unsloth"
      ? "Start the Unsloth runtime"
      : "Start Ollama on the host";
  return `Local ${name} looks down. ${start}, then refresh status from Account. Cloud still works if configured.`;
}
