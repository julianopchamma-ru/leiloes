// Lê, nos cards da listagem, data e valor da 1ª e da 2ª praça e grava nos lotes do map.
const RE_PRACA = n => new RegExp(`${n}[ªa°º]\\s*Praça:?\\s*(\\d{2})/(\\d{2})/(\\d{4})(?:\\s+(\\d{2}:\\d{2}))?([^]*?)</span>`, 'i');

function lePraca(bloco, n) {
  const m = bloco.match(RE_PRACA(n));
  if (!m) return { data: '', preco: '' };
  const valor = m[5].match(/R\$\s*([\d.]+(?:,\d+)?)/);
  return {
    data: `${m[3]}-${m[2]}-${m[1]} ${m[4] || '00:00'}:00`,
    preco: valor ? valor[1].replace(/\./g, '').replace(',', '.') : '',
  };
}

export function parsePracas(html, map) {
  // Cada card vai do bloco "infos" até o dataLayer com o item_id do próprio imóvel
  const re = /<div class="infos">([^]*?)function tgonselected(\d+)\(/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const e = map.get(m[2]);
    if (!e) continue;
    const p1 = lePraca(m[1], 1), p2 = lePraca(m[1], 2);
    Object.assign(e, { data_1a: p1.data, preco_1a: p1.preco, data_2a: p2.data, preco_2a: p2.preco });
  }
}
