// Coleta diária: varre o catálogo inteiro, atualiza preços e datas, acrescenta os novos,
// remove os que saíram e completa área/praças pela página de cada imóvel (uma vez só por imóvel).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { varreCatalogo, buscaDetalhes, completaPelaDescricao } from './site.mjs';
import { ajustaComprei } from './comprei.mjs';
import { agoraBrasilia, pracaVigente, comparaPracas } from './pracas.mjs';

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
  // Data nova que não é uma praça já conhecida: o anúncio mudou, então relê a página do imóvel
  const conhecida = !l.data_leilao || [a.data_leilao, a.data_1a, a.data_2a, a.data_3a].includes(l.data_leilao);
  // Prazos do Comprei são prorrogados: confere de novo a cada 7 dias
  const vencido = a.comprei && Date.now() - new Date(a.detalhes_em) > 7 * 864e5;
  if (a.detalhes_em && conhecida && !vencido) l.detalhes_em = a.detalhes_em;
  if (a.comprei) l.comprei = a.comprei;
  if (!l.path) { l.path = a.path; l.link_url = a.link_url; }
  const semPraca = !l.data_1a && !l.data_2a;
  if (semPraca || (!l.data_1a && a.data_1a && a.data_1a <= l.data_2a)) { l.data_1a = a.data_1a || ''; l.preco_1a = a.preco_1a || ''; }
  if (semPraca || (!l.data_2a && l.data_1a === a.data_1a)) { l.data_2a = a.data_2a || ''; l.preco_2a = a.preco_2a || ''; }
  if (semPraca && a.data_3a) { l.data_3a = a.data_3a; l.preco_3a = a.preco_3a || ''; }
  // A listagem apaga o valor das praças encerradas e nem sempre traz o da 2ª: mantém o já conhecido
  for (const n of ['1a', '2a', '3a']) {
    if (l[`data_${n}`] && l[`data_${n}`] === a[`data_${n}`] && !l[`preco_${n}`]) l[`preco_${n}`] = a[`preco_${n}`] || '';
  }
}

// Só remove quando a varredura cobriu o catálogo inteiro
let saidos = 0;
for (const [id, a] of antigos) {
  if (map.has(id)) continue;
  if (completo) saidos++; else map.set(id, a);
}
console.log(`novos: ${novos} | preço/data alterados: ${alterados} | saíram: ${saidos}`);

let resumoComprei;
function salva() {
  resumoComprei = ajustaComprei([...map.values()]);
  const agora = agoraBrasilia();
  const lotes = [...map.values()].map(l => [pracaVigente(l, agora), l])
    .sort(([p, a], [q, b]) => comparaPracas(p, q) || Number(b.id) - Number(a.id)).map(([, l]) => l);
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
      if (d.comprei) l.comprei = d.comprei;
      Object.assign(l, completaPelaDescricao(l, d.desc || ''));
      l.detalhes_em = new Date().toISOString().slice(0, 10);
      if (++feitos % 200 === 0) { salva(); console.log(`  ${feitos} consultados`); }
    } catch (e) { erros++; console.log(`  erro no imóvel ${l.id}: ${e.message}`); }
    await new Promise(r => setTimeout(r, 300));
  }
}));
salva();
console.log(`Comprei: ${JSON.stringify(resumoComprei.conta)} | datas em lote ignoradas: ${resumoComprei.emLote.join(', ')}`);
console.log(`OK total agora ${map.size}. Detalhes: ${feitos} consultados, ${erros} erros, ${fila.length} para a próxima execução.`);
