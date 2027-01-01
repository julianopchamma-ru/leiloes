// Coleta diária: varre o catálogo inteiro, atualiza preços e datas, acrescenta os novos,
// remove os que saíram e completa área/praças pela página de cada imóvel (uma vez só por imóvel).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { varreCatalogo, buscaDetalhes } from './site.mjs';

const ARQ = 'lotes_total_final.json';
const LIMITE_MS = Number(process.env.LIMITE_DETALHES_MS || 9 * 60 * 1000);
const antigos = new Map((existsSync(ARQ) ? JSON.parse(readFileSync(ARQ, 'utf8')).lotes : []).map(l => [String(l.id), l]));
console.log(`base: ${antigos.size}`);

const { map, completo, ultimaPagina } = await varreCatalogo();
console.log(`catálogo: ${map.size} imóveis em ${ultimaPagina} páginas${completo ? '' : ' (INCOMPLETO)'}`);
if (map.size === 0) throw new Error('nenhum imóvel coletado (site inacessível ou layout mudou)');

// Mantém o que a listagem não mostra mais (praças encerradas) e o que veio da página do imóvel
let novos = 0, alterados = 0;
for (const [id, l] of map) {
  const a = antigos.get(id);
  if (!a) { novos++; continue; }
  if (a.preco !== l.preco || a.data_leilao !== l.data_leilao) alterados++;
  l.area = a.area || '';
  if (a.detalhes_em) l.detalhes_em = a.detalhes_em;
  if (!l.path) { l.path = a.path; l.link_url = a.link_url; }
  const semPraca = !l.data_1a && !l.data_2a;
  if (semPraca || (!l.data_1a && a.data_1a && a.data_1a <= l.data_2a)) { l.data_1a = a.data_1a || ''; l.preco_1a = a.preco_1a || ''; }
  if (semPraca || (!l.data_2a && l.data_1a === a.data_1a)) { l.data_2a = a.data_2a || ''; l.preco_2a = a.preco_2a || ''; }
}

// Só remove quando a varredura cobriu o catálogo inteiro
let saidos = 0;
for (const [id, a] of antigos) {
  if (map.has(id)) continue;
  if (completo) saidos++; else map.set(id, a);
}
console.log(`novos: ${novos} | preço/data alterados: ${alterados} | saíram: ${saidos}`);

function salva() {
  const ultima = l => [l.data_2a, l.data_1a, l.data_leilao].reduce((x, y) => ((y || '') > x ? y : x), '');
  const lotes = [...map.values()].sort((a, b) => ultima(b).localeCompare(ultima(a)) || Number(b.id) - Number(a.id));
  writeFileSync(ARQ, JSON.stringify({ total: lotes.length, data: new Date().toISOString(), lotes }, null, 2), 'utf8');
}
salva();

const fila = [...map.values()].filter(l => l.path && !l.detalhes_em);
const fim = Date.now() + LIMITE_MS;
let feitos = 0, erros = 0;
console.log(`páginas de imóvel a consultar: ${fila.length}`);
await Promise.all([1, 2, 3, 4].map(async () => {
  while (fila.length && Date.now() < fim && erros < 30) {
    const l = fila.shift();
    try {
      const d = await buscaDetalhes(l.path);
      if (d.area) l.area = d.area;
      if (!l.data_1a && d.data_1a) { l.data_1a = d.data_1a; l.preco_1a = d.preco_1a; }
      if (!l.data_2a && d.data_2a) { l.data_2a = d.data_2a; l.preco_2a = d.preco_2a; }
      l.detalhes_em = new Date().toISOString().slice(0, 10);
      if (++feitos % 200 === 0) { salva(); console.log(`  ${feitos} consultados`); }
    } catch (e) { erros++; console.log(`  erro no imóvel ${l.id}: ${e.message}`); }
    await new Promise(r => setTimeout(r, 300));
  }
}));
salva();
console.log(`OK total agora ${map.size}. Detalhes: ${feitos} consultados, ${erros} erros, ${fila.length} para a próxima execução.`);
