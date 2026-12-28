/** Normalização usada em palavras-chave, tags e nomes: minúsculas e sem acentos. */
export function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
}
