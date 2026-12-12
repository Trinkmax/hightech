// Compartido entre el layout (servidor) y los proveedores (cliente): por eso no
// lleva 'use client' (una constante exportada desde un módulo de cliente llega
// al servidor como referencia, no como texto).

export const THEME_KEY = 'fonos-theme'

/** Corre antes de pintar: pone el tema guardado, o el del sistema. */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");var d=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.setAttribute("data-theme",d?"dark":"light")}catch(e){}})()`
