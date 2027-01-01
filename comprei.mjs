// Vendas da PGFN (portal Comprei): o mesmo imóvel é anunciado por vários leiloeiros e alguns carimbam
// uma data qualquer, igual em todos os anúncios. Aqui se decide qual prazo é real.
import { agoraBrasilia, pracaVigente } from './pracas.mjs';

const iso = (d, m, a) => `${a}-${m}-${d} 00:00:00`;

// Dados do Comprei lidos da página do imóvel (null se não for venda do Comprei)
export function leComprei(texto, descHtml, desc) {
  const modalidade = (texto.match(/Mais sobre o Imóvel.{0,400}?Leiloeiro:/) || [''])[0];
  if (!/COMPREI PGFN/i.test(modalidade) && !/comprei/i.test(descHtml)) return null;
  const c = { id: (descHtml.match(/comprei\.pgfn\.gov\.br\/anuncio\/detalhe\/(\d+)/) || [])[1] || '' };
  const av = texto.match(/Valor (?:de Avaliação|avaliado):? R\$ ([\d.]+,\d{2})/i);
  c.avaliacao = av ? av[1].replace(/\./g, '').replace(',', '.') : '';
  const f1 = desc.match(/1ª fase:\s*(?:de \S+ )?até (\d\d)\/(\d\d)\/(\d{4})/i);
  const f2 = desc.match(/2ª fase:\s*de \S+ até (\d\d)\/(\d\d)\/(\d{4})/i) || desc.match(/PROPOSTA 2 ATÉ (\d\d)\/(\d\d)\/(\d{4})/i);
  if (f1) c.fase1 = iso(f1[1], f1[2], f1[3]);
  if (f2) c.fase2 = iso(f2[1], f2[2], f2[3]);
  return c;
}

function agrupa(lotes) {
  const pai = new Map(lotes.map(l => [l, l])), chave = new Map();
  const raiz = l => { while (pai.get(l) !== l) l = pai.get(l); return l; };
  for (const l of lotes) {
    const cidade = l.path.split('/').slice(2, 4).join('/');
    for (const k of [l.comprei.id && `id ${l.comprei.id}`, l.comprei.avaliacao && `${cidade} ${l.comprei.avaliacao}`]) {
      if (!k) continue;
      if (chave.has(k)) pai.set(raiz(l), raiz(chave.get(k))); else chave.set(k, l);
    }
  }
  const grupos = new Map();
  for (const l of lotes) { const r = raiz(l); grupos.set(r, [...(grupos.get(r) || []), l]); }
  return [...grupos.values()];
}

// Leiloeiro que usa a mesma data/hora em metade ou mais dos seus anúncios do Comprei
function leiloeirosEmLote(lotes) {
  const porLeiloeiro = new Map();
  for (const l of lotes) porLeiloeiro.set(l.brand, [...(porLeiloeiro.get(l.brand) || []), l.data_1a || l.data_2a || l.data_leilao]);
  const r = new Set();
  for (const [brand, datas] of porLeiloeiro) {
    const c = {};
    for (const d of datas) if (d) c[d] = (c[d] || 0) + 1;
    if (datas.length >= 4 && Math.max(0, ...Object.values(c)) >= datas.length / 2) r.add(brand);
  }
  return r;
}

// Grava em l.prazo as datas que valem (as do site ficam intactas em data_1a etc.). prazo.fonte:
// 'oficial' = fases publicadas; 'outro' = outro leiloeiro do mesmo imóvel; 'confirmar' = sem data confiável
export function ajustaComprei(todos) {
  const lotes = todos.filter(l => l.comprei), agora = agoraBrasilia();
  for (const l of todos) delete l.prazo;
  const emLote = leiloeirosEmLote(lotes);
  const conta = { oficial: 0, outro: 0, confirmar: 0, proprio: 0 };
  for (const g of agrupa(lotes)) {
    const id = (g.find(l => l.comprei.id) || g[0]).comprei.id;
    const fases = g.filter(l => l.comprei.fase1);
    const unica = new Set(fases.map(l => l.comprei.fase1 + (l.comprei.fase2 || ''))).size === 1 ? fases[0] : null;
    const fontes = g.filter(l => !emLote.has(l.brand) && (l.data_1a || l.data_2a));
    // Fontes que divergem não servem, salvo se uma publica o prazo por extenso
    const dias = new Set(fontes.map(l => pracaVigente(l, agora).data.slice(0, 10)));
    const outra = fontes.find(l => l.comprei.fase2) || (dias.size === 1 ? fontes[0] : null);
    for (const l of g) {
      if (id) l.comprei.id = id;
      if (unica) {
        const { fase1, fase2 = '', avaliacao } = unica.comprei;
        l.prazo = { fonte: 'oficial', data_1a: fase1, preco_1a: avaliacao, data_2a: fase2, preco_2a: unica.preco };
        if (!fase2) l.prazo.preco_2a = '';
      } else if (!emLote.has(l.brand) && (l.data_1a || l.data_2a)) {
        conta.proprio++;
        continue;
      } else if (outra) {
        const { data_1a, preco_1a, data_2a, preco_2a } = outra;
        l.prazo = { fonte: 'outro', data_1a, preco_1a, data_2a, preco_2a };
      } else {
        l.prazo = { fonte: 'confirmar', data_1a: '', preco_1a: '', data_2a: '', preco_2a: '' };
      }
      conta[l.prazo.fonte]++;
    }
  }
  return { conta, emLote: [...emLote] };
}
