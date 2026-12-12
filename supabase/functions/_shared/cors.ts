// CORS para las funciones que llama el navegador (la app corre en otro dominio).
//
// Origen abierto a propósito: la autorización no depende del origen sino del
// JWT del usuario (o de la clave de API). No se usan cookies, así que `*` es
// seguro. Los encabezados permitidos son los que manda supabase-js / fetch, más
// `x-api-key` (la clave de API de la organización en fonos-ingest).
export const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-api-key',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
}

/** Responde el preflight. Devuelve null si el pedido no es OPTIONS. */
export function preflight(req: Request): Response | null {
  return req.method === 'OPTIONS' ? new Response('ok', { headers: corsHeaders }) : null
}
