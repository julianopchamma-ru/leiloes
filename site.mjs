// Acesso e leitura do site leilaodefazenda.com.br (compartilhado pelos scripts de coleta)
import { leComprei } from './comprei.mjs';

export const SITE = 'https://www.leilaodefazenda.com.br';
const LISTA = `${SITE}/encontre-seu-imovel?ordem=`;
const espera = ms => new Promise(r => setTimeout(r, ms));

export async function fetchHtml(url, tentativas = 3) {
  for (let t = 1; ; t++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30000) });
      if (r.status === 404 || r.status === 410) return { status: r.status, html: '' };
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return { status: r.status, html: await r.text() };
    } catch (e) {
      if (t >= tentativas) throw e;
      await espera(2000 * t);
    }
  }
}

const numero = s => (s ? s.replace(/\./g, '').replace(',', '.') : '');

// "1ª Praça: 11/01/2027 15:00 R$ ..." (listagem) ou "1° Praça: 11/01/2027 às 15:00 R$ ..." (página do imóvel)
function lePraca(texto, n, sep) {
  const m = texto.match(new RegExp(`${n}[ªa°º]\\s*Praça:?\\s*(\\d{2})/(\\d{2})/(\\d{4})${sep}(?:\\s*R\\$\\s*([\\d.]+(?:,\\d+)?))?`, 'i'));
  return m ? { data: `${m[3]}-${m[2]}-${m[1]} ${m[4] || '00:00'}:00`, preco: numero(m[5]) } : { data: '', preco: '' };
}

function lePracas(texto, sep) {
  const p1 = lePraca(texto, 1, sep), p3 = lePraca(texto, 3, sep);
  let p2 = lePraca(texto, 2, sep);
  // Alguns leiloeiros cadastram "31/12" sem valor quando não há 2ª praça definida
  if (/-12-31/.test(p2.data) && !p2.preco) p2 = { data: '', preco: '' };
  return { data_1a: p1.data, preco_1a: p1.preco, data_2a: p2.data, preco_2a: p2.preco, data_3a: p3.data, preco_3a: p3.preco };
}

// Praça informada só no texto: "2º Leilão: 03/03/2027, às 14h30, com lance mínimo de R$ 287.496,10",
// "Lance 2º Leilão: R$... Encerramento 2º Leilão em: 24/02/2027 às 14:00"
function pracaNaDescricao(desc, n) {
  const ord = `${n}\\s?[ªºo°a]\\.?\\s*(?:leilão|praça|hasta)`;
  const semOutra = '(?:(?!\\d\\s?[ªºo°a]\\.?\\s*(?:leilão|praça|hasta))[^])'; // não invade a outra praça
  const d = desc.match(new RegExp(`${ord}(?:(?!R\\$)${semOutra}){0,60}?(\\d{2})[/.](\\d{2})[/.](20\\d{2})(?:${semOutra}{0,20}?\\b(\\d{1,2})\\s?[:h]\\s?(\\d{2})?)?(${semOutra}{0,60})`, 'i'));
  const v = desc.match(new RegExp(`(?:lance|valor)[^R\\d]{0,25}${ord}\\s*:?\\s*R\\$\\s*([\\d.]+,\\d{2})`, 'i')) ||
    (d && d[6].match(/(?:lance|valor)[^\d]{0,40}R\$\s*([\d.]+,\d{2})/i));
  return {
    data: d ? `${d[3]}-${d[2]}-${d[1]} ${(d[4] || '00').padStart(2, '0')}:${d[5] || '00'}:00` : '',
    preco: v ? numero(v[1]) : '',
  };
}

// Completa com a descrição só o que o site não informou nos campos próprios
export function completaPelaDescricao(l, desc) {
  const d1 = pracaNaDescricao(desc, 1), d2 = pracaNaDescricao(desc, 2);
  const r = {};
  if (!l.data_1a && !l.data_2a && !l.data_leilao && d1.data) { r.data_1a = d1.data; r.preco_1a = d1.preco; }
  const data1 = l.data_1a || r.data_1a || '', preco1 = Number(l.preco_1a || r.preco_1a || 0);
  // Descrição de um leilão anterior (datas diferentes das do site) não serve
  const mesmoLeilao = !d1.data || !data1 || d1.data.slice(0, 10) === data1.slice(0, 10);
  if (!l.data_2a && mesmoLeilao && data1 && d2.data > data1) r.data_2a = d2.data;
  const data2 = l.data_2a || r.data_2a || '';
  if (data2 && !l.preco_2a && d2.preco && (!d2.data || d2.data.slice(0, 10) === data2.slice(0, 10)) &&
      (!preco1 || Number(d2.preco) <= preco1)) r.preco_2a = d2.preco;
  return r;
}

function leDescricao(html) {
  const d = html.match(/<b>Descrição:<\/b>([^]*?)<\/div>/);
  return d ? textoPuro(d[1]) : '';
}

function textoPuro(html) {
  return html
    .replace(/<(script|style)[^]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&sup2;/g, '²').replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}

// Lê uma página da listagem para o map (id -> lote). Devolve quantos itens encontrou.
export function parseLista(html, map) {
  let m, achados = 0;
  const re = /\{\s*item_id:\s*"(\d+)",\s*item_name:\s*"([^"]*)"([^}]*)\}/g;
  while ((m = re.exec(html)) !== null) {
    achados++;
    if (map.has(m[1])) continue;
    const campo = r => (m[3].match(r) || [])[1] || '';
    map.set(m[1], {
      id: m[1], nome: m[2],
      desconto: campo(/discount:\s*([\d.]+)/), brand: campo(/item_brand:\s*"([^"]*)"/),
      tipo: campo(/item_variant:\s*"([^"]*)"/), preco: campo(/price:\s*([\d.]+)/),
      data_leilao: campo(/item_category4:\s*"([^"]*)"/),
      data_1a: '', preco_1a: '', data_2a: '', preco_2a: '', data_3a: '', preco_3a: '', area: '', path: '', link_url: '',
    });
  }
  const rl = /href="(\/imovel\/[^"]+-(\d+))"/g;
  while ((m = rl.exec(html)) !== null) {
    const e = map.get(m[2]);
    if (e && !e.path) { e.path = m[1]; e.link_url = SITE + m[1]; }
  }
  const rc = /<div class="infos">([^]*?)function tgonselected(\d+)\(/g;
  while ((m = rc.exec(html)) !== null) {
    const e = map.get(m[2]);
    if (e) Object.assign(e, lePracas(textoPuro(m[1]), '(?:\\s+(\\d{2}:\\d{2}))?'));
  }
  return achados;
}

// Varre o catálogo inteiro. O site só mostra ~50 páginas por ordenação, então são duas
// varreduras em paralelo: mais novos primeiro e mais antigos primeiro.
export async function varreCatalogo() {
  const map = new Map();
  let ultimaPagina = 1, falhas = 0;
  async function varre(ordem) {
    let vazias = 0;
    for (let p = 1; p <= 60 && vazias < 2; p++) {
      try {
        const { html } = await fetchHtml(LISTA + ordem + (p > 1 ? `&pag=${p}` : ''));
        for (const m of html.matchAll(/[?&;]pag=(\d+)/g)) ultimaPagina = Math.max(ultimaPagina, Number(m[1]));
        vazias = parseLista(html, map) ? 0 : vazias + 1;
      } catch (e) {
        falhas++;
        console.log(`erro na listagem ${ordem} pág. ${p}: ${e.message}`);
        if (falhas >= 6) throw new Error('site inacessível: muitas páginas da listagem falharam');
      }
      await espera(500);
    }
  }
  await Promise.all([varre('dt_insert_d'), varre('dt_insert_a')]);
  // 20 imóveis por página; a última pode vir incompleta
  const completo = falhas === 0 && map.size > (ultimaPagina - 1) * 20;
  return { map, completo, ultimaPagina };
}

const UNIDADE = '(hectares?|h[aá]s?|m²|m ?2|metros quadrados|alqueires?)(?![\\p{L}\\d])';
const MEDIDA = `(?<![\\d.,/])(\\d[\\d.,]*)\\s*${UNIDADE}`;

function medida(num, uni) {
  const n = num.replace(/[.,]+$/, ''), u = uni.toLowerCase();
  // "9.025" e "1.234,5" usam ponto de milhar; "2.04" usa ponto decimal
  const un = u.startsWith('h') ? 'ha' : u.startsWith('a') ? 'alq' : 'm²';
  if (un === 'm²' && /^[1-9]\d{0,2},\d{3}$/.test(n)) return medida(n.replace(',', '.'), uni); // "48,400 m²" = 48.400
  const valor = Number(n.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(n) ? n.replace(/\./g, '').replace(',', '.') : n);
  return { valor, texto: n, un };
}

// Área em texto, com a unidade do anúncio. O campo "Área Total" do site é pouco confiável
// (mostra 67.600 m² como "67,60 m²" e hectares/alqueires como m²), então só vale quando a
// descrição o confirma ou quando não há outra informação e o valor é plausível.
export function leArea(html) {
  const desc = leDescricao(html);
  const lidas = [...desc.matchAll(new RegExp(MEDIDA, 'giu'))]
    .map(m => ({ ...medida(m[1], m[2]), antes: desc.slice(Math.max(0, m.index - 60), m.index) }))
    .filter(m => m.valor !== 0);
  // Menos de 100 m² não é área de terreno rural: é cômodo, construção ou erro de digitação
  const fmt = m => (m && !(m.un === 'm²' && m.valor < 100) ? `${m.texto} ${m.un}` : '');
  const digitos = t => t.replace(/\D/g, '');

  const campos = {};
  for (const c of html.matchAll(/<div class="detail"[^]*?<p[^>]*>([^<]*)<\/p>[^]*?<span>([^<]*)<\/span>/g)) {
    const m = c[2].trim().match(new RegExp(MEDIDA, 'iu'));
    if (m) campos[c[1].trim().replace(/:$/, '').toLowerCase()] = medida(m[1], m[2]);
  }
  const campo = [campos['área total'], campos['área terreno']].find(c => c && c.valor > 0);
  if (campo) {
    const igual = lidas.find(m => Math.abs(m.valor - campo.valor) <= 0.011) ||
      lidas.find(m => m.un === 'ha' && /[.,]\d+[.,]/.test(m.texto) && digitos(m.texto) === digitos(campo.texto)); // 53,24,82 ha
    const milhar = lidas.find(m => m.un === 'm²' && Math.abs(m.valor / 1000 - campo.valor) <= 0.006);
    if (igual || milhar) return fmt(igual || milhar);
    if (campo.valor >= 1000) return fmt(campo); // o erro de milhar só gera valores pequenos
  }
  const construida = /constru|edifica|casa|galp|barrac|curral|privativa|sede/i;
  const daTerra = m => /área|terreno|terra|gleba|lote|medindo|chácara|sítio/i.test(m.antes) && !construida.test(m.antes);
  const melhor = lidas.find(m => /área\s+(?:total|superficial)(?!\s*constru)[^\d]{0,40}$/i.test(m.antes)) ||
    lidas.find(m => m.un === 'ha') || lidas.find(m => m.un === 'alq') ||
    lidas.find(daTerra) || lidas.find(m => m.valor >= 1000 && !construida.test(m.antes));
  return fmt(melhor || (campo && campo.valor >= 100 ? campo : null));
}

// Página do imóvel: área e praças (inclusive as já encerradas, que a listagem não mostra)
export async function buscaDetalhes(path) {
  const { status, html } = await fetchHtml(SITE + path);
  if (!html) return { status };
  return { status, ...leDetalhes(html) };
}

export function leDetalhes(html) {
  const texto = textoPuro(html), desc = leDescricao(html);
  const descHtml = (html.match(/<b>Descrição:<\/b>([^]*?)<\/div>/) || ['', ''])[1];
  return { area: leArea(html), desc, comprei: leComprei(texto, descHtml, desc), ...lePracas(texto, '\\s+às\\s+(\\d{2}:\\d{2})') };
}
