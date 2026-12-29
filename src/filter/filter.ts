// Filtro de entrada e saída (FILTERS_BOT.md, seção 3). Lógica pura.
// Regra: nada aqui registra termos em log. Quem chama decide o que fazer com o resultado.
import type { Blocklist, BlocklistCategory, MatchType } from "../config/types.js";
import { normalize } from "../text.js";

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "@": "a", $: "s" };
const MASK = "usuario";

/**
 * Cópia normalizada para as buscas "palavra" e "trecho":
 * minúsculas e sem acento, leetspeak, pontuação e hífen viram espaço,
 * letras repetidas 3+ vezes viram uma, espaços colapsados.
 */
export function normalizeForFilter(text: string): string {
  return normalize(text)
    .replace(/[01@$3]/g, (c) => LEET[c] ?? c)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/(\p{L})\1{2,}/gu, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Troca os nomes de usuário citados (com ou sem @) por um marcador neutro, só para a verificação. */
export function maskNames(text: string, names: readonly string[]): string {
  let out = text;
  const sorted = [...new Set(names.map((n) => n.toLowerCase()).filter((n) => n.length >= 2))].sort((a, b) => b.length - a.length);
  for (const n of sorted) {
    out = out.replace(new RegExp(`@?(?<![\\p{L}\\p{N}_])${escapeRegex(n)}(?![\\p{L}\\p{N}_])`, "giu"), MASK);
  }
  return out;
}

export interface FilterHit {
  level: 1 | 2;
  category: string;
  /** Só no nível 2: o que fazer com o pedido de entrada. */
  entrada?: "segurar" | "alertar";
  /** Termos da lista que bateram (vão para o registro de moderação, nunca para o log). */
  terms: string[];
}

export interface FilterResult {
  hits: FilterHit[];
  level1: FilterHit | null;
  /** Primeiro hit do nível 2 que segura o pedido; senão o primeiro que só alerta. */
  level2: FilterHit | null;
}

interface CompiledTerm {
  original: string;
  test: (normalized: string, raw: string) => boolean;
}
interface CompiledCategory {
  level: 1 | 2;
  name: string;
  entrada?: "segurar" | "alertar";
  allowed: RegExp[];
  terms: CompiledTerm[];
}

function wordRegex(term: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(term)}(?![\\p{L}\\p{N}])`, "u");
}

function compileTerm(match: MatchType, term: string): CompiledTerm | null {
  if (match === "regex") {
    try {
      const re = new RegExp(term, "iu");
      return { original: term, test: (_n, raw) => re.test(raw) };
    } catch {
      return null; // o validador já acusou
    }
  }
  const t = normalizeForFilter(term);
  if (!t) return null;
  if (match === "trecho") return { original: term, test: (n) => n.includes(t) };
  const re = wordRegex(t);
  return { original: term, test: (n) => re.test(n) };
}

function compileCategory(level: 1 | 2, name: string, c: BlocklistCategory, globalAllowed: string[]): CompiledCategory {
  const allowed = [...globalAllowed, ...(c.permitidos ?? [])].map(normalizeForFilter).filter(Boolean).map(wordRegex);
  const out: CompiledCategory = { level, name, allowed, terms: [] };
  if (c.entrada) out.entrada = c.entrada;
  for (const term of c.termos) {
    const ct = compileTerm(c.match, term);
    if (ct) out.terms.push(ct);
  }
  return out;
}

export class ContentFilter {
  private readonly categories: CompiledCategory[];

  constructor(blocklist: Blocklist) {
    const globalAllowed = blocklist.permitidos ?? [];
    this.categories = [
      ...Object.entries(blocklist.nivel1).map(([n, c]) => compileCategory(1, n, c, globalAllowed)),
      ...Object.entries(blocklist.nivel2).map(([n, c]) => compileCategory(2, n, c, globalAllowed)),
    ];
  }

  /** Verifica um texto. `names`: nomes de usuário a mascarar antes (citados no buffer ou no pedido). */
  check(text: string, names: readonly string[] = []): FilterResult {
    const raw = maskNames(text, names);
    const base = normalizeForFilter(raw);
    const hits: FilterHit[] = [];
    for (const cat of this.categories) {
      // "permitidos": palavras legítimas saem da cópia antes da busca.
      let n = base;
      for (const a of cat.allowed) n = n.replace(new RegExp(a.source, "gu"), " ");
      const terms = cat.terms.filter((t) => t.test(n, raw)).map((t) => t.original);
      if (terms.length === 0) continue;
      const hit: FilterHit = { level: cat.level, category: cat.name, terms };
      if (cat.entrada) hit.entrada = cat.entrada;
      hits.push(hit);
    }
    const l2 = hits.filter((h) => h.level === 2);
    return {
      hits,
      level1: hits.find((h) => h.level === 1) ?? null,
      level2: l2.find((h) => h.entrada === "segurar") ?? l2[0] ?? null,
    };
  }
}

/** Mantém um filtro compilado por versão do blocklist (a recarga troca o objeto). */
export class FilterCache {
  private last: { list: Blocklist; filter: ContentFilter } | null = null;
  get(list: Blocklist): ContentFilter {
    if (this.last?.list !== list) this.last = { list, filter: new ContentFilter(list) };
    return this.last.filter;
  }
}
