/**
 * Painel "Hoje / Semana" no topo do Diário. A conta vem pronta de
 * js/limites.js; aqui é só texto e barra. Todo valor em US$ sai num span com
 * `data-valor-real`, para entrar na máscara de "Ocultar valores".
 */
import { aplicarOcultacao } from './ocultar-valores.js';

const valor = (texto) => `<span data-valor-real="${texto}">${texto}</span>`;

/** Qual limite mandou parar, ou '' se nenhum. O da semana vale por mais tempo. */
export function limiteAtingido({ dia, semana }) {
  return semana.atingido ? 'Limite da semana atingido' : dia.atingido ? 'Limite do dia atingido' : '';
}

function textoDoLimite({ limite, falta, stops, atingido }, risco, nome, dinheiro) {
  if (!limite) return 'Sem limite definido';
  if (atingido) return falta < 0 ? `Passou ${valor(dinheiro(-falta))} do limite` : `Limite ${nome} usado por inteiro`;
  if (stops === null) return `Faltam ${valor(dinheiro(falta))}`;
  if (stops === 0) return `Um stop de ${valor(dinheiro(risco))} já passa do limite`;
  return `${stops === 1 ? 'Cabe' : 'Cabem'} <span class="limite-mais">mais </span>${stops === 1 ? '1 stop' : `${stops} stops`}<span class="limite-cada"> de ${valor(dinheiro(risco))}</span>`;
}

function barra(rotulo, nome, s, risco, dinheiro, comSinal) {
  const cor = s.resultado > 0 ? 'pnl-positive' : s.resultado < 0 ? 'pnl-negative' : '';
  const alerta = s.atingido ? ' atingido' : s.stops !== null && s.stops <= 1 ? ' alerta' : '';
  // No positivo nada do limite foi usado: a barra vazia e o "de $250" liam como meta
  const noLucro = s.resultado > 0;
  return `
    <div class="limite${alerta}">
      <span class="limite-rotulo">${rotulo}</span>
      <span class="limite-valores">
        <strong class="limite-valor ${cor}">${valor(s.resultado ? comSinal(s.resultado) : dinheiro(0))}</strong>
        ${s.limite && !noLucro ? `<span class="limite-de">de ${valor(dinheiro(s.limite))}</span>` : ''}
      </span>
      <span class="limite-texto">${textoDoLimite(s, risco, nome, dinheiro)}</span>
      ${noLucro ? '' : `<div class="limite-trilho"><div class="limite-barra" style="width: ${(s.usado * 100).toFixed(1)}%"></div></div>`}
    </div>`;
}

export function desenharPainelDeLimites(limites, { dinheiro, comSinal }) {
  const painel = document.getElementById('painel-limites');
  const titulo = limiteAtingido(limites);
  painel.classList.toggle('limite-atingido', titulo !== '');
  document.getElementById('limites-parada').innerHTML = titulo === '' ? '' :
    `<strong>${titulo}</strong><span>${limites.semana.atingido
      ? 'Pare por aqui. O limite zera no domingo.'
      : 'Pare por hoje. O limite zera amanhã.'}</span>`;
  const barras = document.getElementById('limites-barras');
  barras.innerHTML = barra('Hoje', 'do dia', limites.dia, limites.risco, dinheiro, comSinal)
                   + barra('Semana', 'da semana', limites.semana, limites.risco, dinheiro, comSinal);
  aplicarOcultacao(barras);
}
