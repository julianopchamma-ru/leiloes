// Regras de praça usadas na coleta e na página (o gera-html embute estas funções no navegador).
// Datas são texto "AAAA-MM-DD HH:MM:SS" no horário de Brasília, comparáveis como string.

export function agoraBrasilia() {
  return new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' });
}

// Próxima praça a acontecer: a 1ª que ainda não encerrou. Se a 1ª passou, é a 2ª, e assim por diante.
// situacao: 0 = marcada, 1 = sem data divulgada, 2 = todas encerradas (devolve a última)
export function pracaVigente(lote, agora) {
  const l = lote.prazo || lote; // prazo: datas conferidas das vendas do Comprei (ver comprei.mjs)
  const lista = [
    { nome: '1ª', data: l.data_1a, valor: l.preco_1a },
    { nome: '2ª', data: l.data_2a, valor: l.preco_2a },
    { nome: '3ª', data: l.data_3a, valor: l.preco_3a },
  ].filter(p => p.data);
  const ultima = lista[lista.length - 1];
  if (l.data_leilao && (!ultima || l.data_leilao > ultima.data)) {
    lista.push({ nome: ultima ? 'Nova data' : 'Leilão', data: l.data_leilao, valor: l.preco });
  }
  if (!lista.length) return { nome: '', data: '', valor: '', situacao: 1 };
  const prox = lista.find(p => p.data >= agora);
  const p = prox || lista[lista.length - 1];
  // O preço principal do site é o da praça em andamento
  const valor = p.valor || (p.data === l.data_leilao ? l.preco : '');
  return { nome: p.nome, data: p.data, valor: Number(valor) >= 1 ? valor : '', situacao: prox ? 0 : 2 };
}

// Ordem de acontecimento: a mais próxima primeiro; depois sem data; por fim as encerradas (mais recentes antes)
export function comparaPracas(a, b) {
  if (a.situacao !== b.situacao) return a.situacao - b.situacao;
  if (a.data === b.data) return 0;
  return (a.data < b.data ? -1 : 1) * (a.situacao === 2 ? -1 : 1);
}
