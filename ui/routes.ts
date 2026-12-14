/**
 * Rutas con hash de la aplicación. Funciones puras (sin DOM) para poder probarlas.
 *   #proyectos                  lista de proyectos (ruta por defecto)
 *   #proyecto/<id>/disenar      asistente de diseño del proyecto
 *   #proyecto/<id>              espacio de trabajo del proyecto
 */

export type Route = { name: "projects" } | { name: "design"; id: string } | { name: "workspace"; id: string };

const ID = /^[A-Za-z0-9_-]{1,80}$/;

export const PROJECTS_HASH = "#proyectos";

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").replace(/\/+$/, "").split("/");
  if (parts[0] === "proyecto" && parts[1]) {
    let id = parts[1];
    try {
      id = decodeURIComponent(id);
    } catch {
      return { name: "projects" };
    }
    if (!ID.test(id)) return { name: "projects" };
    if (parts.length === 2) return { name: "workspace", id };
    if (parts.length === 3 && parts[2] === "disenar") return { name: "design", id };
  }
  return { name: "projects" };
}

export function buildHash(route: Route): string {
  if (route.name === "projects") return PROJECTS_HASH;
  return route.name === "design" ? `#proyecto/${route.id}/disenar` : `#proyecto/${route.id}`;
}

export const designHash = (id: string) => buildHash({ name: "design", id });
export const workspaceHash = (id: string) => buildHash({ name: "workspace", id });

export const sameRoute = (a: Route, b: Route) => buildHash(a) === buildHash(b);
