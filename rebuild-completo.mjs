// Reconstrói a base do zero: descarta lotes_total_final.json e roda a coleta completa.
// (A rotina diária já cria a base sozinha quando ela não existe.)
import { existsSync, renameSync } from 'node:fs';

const ARQ = 'lotes_total_final.json';
if (existsSync(ARQ)) renameSync(ARQ, ARQ + '.bak');
try {
  await import('./atualiza-diario-v2.mjs');
} catch (e) {
  if (!existsSync(ARQ) && existsSync(ARQ + '.bak')) renameSync(ARQ + '.bak', ARQ);
  throw e;
}
