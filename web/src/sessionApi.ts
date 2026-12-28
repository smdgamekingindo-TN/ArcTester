// A host-only HttpOnly session set via /api cannot follow requests to Render.
export function sessionBase(production: boolean, configured?: string) {
  if (production) return "/api";
  return (configured || "https://arctester.onrender.com").replace(/\/+$/, "");
}

export const API = sessionBase(import.meta.env.PROD, import.meta.env.VITE_API_URL);
