#!/usr/bin/env node
// Conferência estática de fontes AdvPL (.prw/.tlpp) antes de entregar.
// NÃO substitui a compilação: pega o que dá para pegar sem o AppServer.
//
// Uso:  node conferir-prw.js <arquivo.prw> [mais arquivos...]
// Saída: uma linha por achado; código de saída 1 se houver ERRO.
//
// ERRO  = o compilador recusaria (estrutura aberta/fechada errada).
// AVISO = fere uma regra do docs/integracao/advpl/PLANO.md ou o formato do
//         arquivo (CP-1252, CRLF). Código antigo já tem avisos: o que importa é
//         não introduzir novos — compare com a versão anterior do fonte.
'use strict';
const fs = require('fs');

const ABRE = [
  [/^If\b/i, 'If'],
  [/^Do\s+Case\b/i, 'Do Case'],
  [/^(Do\s+)?While\b/i, 'While'],
  [/^For\b/i, 'For'],
  [/^Begin\s+Sequence\b/i, 'Begin Sequence'],
  [/^Begin\s+Transaction\b/i, 'Begin Transaction'],
];
// "End" sozinho fecha While (forma usada nos fontes BJ) — e também é aceito
// pelo compilador para outras estruturas; aqui ele fecha o que estiver no topo.
const FECHA = [
  [/^EndIf\b/i, 'If'],
  [/^EndCase\b/i, 'Do Case'],
  [/^(EndDo|End\s*While)\b/i, 'While'],
  [/^Next\b/i, 'For'],
  [/^End\s+Sequence\b/i, 'Begin Sequence'],
  [/^End\s+Transaction\b/i, 'Begin Transaction'],
  [/^End\s*$/i, '*'],
];
const MEIO = [
  [/^(Else|ElseIf\b)/i, 'If'],
  [/^(Case\b|Otherwise\b)/i, 'Do Case'],
  [/^Recover\b/i, 'Begin Sequence'],
];

function conferir(arquivo) {
  const achados = [];
  const bytes = fs.readFileSync(arquivo);
  const erro = (l, m) => achados.push({ nivel: 'ERRO', linha: l, msg: m });
  const aviso = (l, m) => achados.push({ nivel: 'AVISO', linha: l, msg: m });

  // Formato: CP-1252 (CON-007) e CRLF.
  const texto = bytes.toString('latin1');
  const utf8Multibyte = /[Â-ô][\u0080-¿]/.test(texto) &&
    Buffer.from(bytes.toString('utf8'), 'utf8').equals(bytes);
  if (utf8Multibyte) aviso(0, 'arquivo parece UTF-8 com acentos — os fontes são CP-1252 (CON-007)');
  const lf = (texto.match(/\n/g) || []).length;
  const crlf = (texto.match(/\r\n/g) || []).length;
  if (lf > 0 && crlf < lf) aviso(0, `${lf - crlf} quebra(s) de linha sem CR — os fontes usam CRLF`);

  const linhas = texto.split(/\r?\n/);
  let pilha = [];
  let funcao = null; // { nome, linha, temDoc }
  let docPendente = false; // viu um /*/{Protheus.doc} desde a última função
  let emBloco = false; // dentro de /* ... */ ou /*/ ... /*/
  const prw = /\.prw$/i.test(arquivo);
  const nomes10 = new Map(); // 10 primeiros caracteres -> nome completo

  const fecharFuncao = (l) => {
    // Um "End" genérico fecha o que estiver no topo: se faltou um EndIf no
    // meio, o End do laço fecha o If, e quem aparece aberto é o laço — o
    // fechamento que falta está entre esta linha e o fim da função.
    for (const p of pilha) {
      erro(
        p.linha,
        `${p.tipo} aberto e não fechado em ${funcao ? funcao.nome : 'arquivo'} ` +
          `(o fechamento que falta pode ser de outra estrutura, entre a linha ${p.linha} e a ${n})`,
      );
    }
    pilha = [];
  };

  linhas.forEach((bruta, i) => {
    const n = i + 1;
    let l = bruta;

    // Comentários de bloco e ProtheusDOC (/*/ ... /*/).
    if (emBloco) {
      const fim = l.indexOf('*/');
      if (fim < 0) return;
      emBloco = false;
      l = l.slice(fim + 2);
    }
    if (/^\s*\/\*\/\s*\{Protheus\.doc\}/i.test(l)) docPendente = true;
    const ini = l.indexOf('/*');
    if (ini >= 0) {
      const resto = l.slice(ini + 2);
      // "/*/" abre ProtheusDOC; o fecha é a próxima linha com "/*/" ou "*/".
      const fimMesmaLinha = resto.slice(1).indexOf('*/');
      if (fimMesmaLinha < 0) emBloco = true;
      l = l.slice(0, ini);
    }

    // Strings e comentário de linha não contam.
    l = l.replace(/"[^"]*"/g, '""').replace(/'[^']*'/g, "''").replace(/\/\/.*$/, '').trim();
    if (!l) return;

    const fn = l.match(/^(Static\s+|User\s+|Main\s+)?Function\s+(\w+)/i);
    if (fn) {
      if (funcao || pilha.length) fecharFuncao(n);
      if (!fn[1]) aviso(n, `"Function ${fn[2]}" sem User/Static (PAT-003)`);
      // Em .prw o compilador so considera os 10 primeiros caracteres do nome
      // (aviso "has more than 10 characters", 26/11/2026). Dois nomes iguais
      // nos 10 primeiros viram a mesma funcao - isso e erro.
      if (prw && fn[2].length > 10) {
        aviso(n, `${fn[2]} tem ${fn[2].length} caracteres — em .prw o limite é 10 (o compilador avisa e corta o nome)`);
      }
      if (prw) {
        const curto = fn[2].slice(0, 10).toUpperCase();
        if (nomes10.has(curto)) erro(n, `${fn[2]} é igual a ${nomes10.get(curto)} nos 10 primeiros caracteres — em .prw viram a mesma função`);
        else nomes10.set(curto, fn[2]);
      }
      if (!docPendente) aviso(n, `${fn[2]} sem bloco /*/{Protheus.doc} antes (PAT-009)`);
      funcao = { nome: fn[2], linha: n };
      docPendente = false;
      return;
    }

    // Regras do PLANO (avisos).
    if (/\bConOut\s*\(/i.test(l)) aviso(n, 'ConOut — use FWLogMsg (PAT-006)');
    if (/\bIIf\s*\(/i.test(l)) aviso(n, 'IIf — use If/Else/EndIf explícito (PAT-007)');
    if (/\bSuperGetMV\s*\(/i.test(l)) aviso(n, 'SuperGetMV guarda cache — os fontes BJ usam GetMV (ver README dos parâmetros)');
    if (/\bFwFreeObj\s*\(/i.test(l)) aviso(n, 'FwFreeObj — use Destroy() (PAT-010)');
    if (/\bMostraErro\s*\(/i.test(l)) aviso(n, 'MostraErro em job grava arquivo e não devolve texto — use GetAutoGRLog() com lAutoErrNoFile');
    if (/\bE1_PORCJUR\b/i.test(l)) aviso(n, 'E1_PORCJUR guarda a MULTA no BjBoletos, não juros — confira a intenção');

    for (const [re, tipo] of FECHA) {
      if (re.test(l)) {
        const topo = pilha.pop();
        if (!topo) erro(n, `fecha ${tipo === '*' ? 'End' : tipo} sem nada aberto`);
        else if (tipo !== '*' && topo.tipo !== tipo) erro(n, `fecha ${tipo}, mas o aberto é ${topo.tipo} (linha ${topo.linha})`);
        return;
      }
    }
    for (const [re, tipo] of MEIO) {
      if (re.test(l)) {
        const topo = pilha[pilha.length - 1];
        if (!topo || topo.tipo !== tipo) erro(n, `${l.split(/\s/)[0]} fora de ${tipo}${topo ? ` (aberto: ${topo.tipo} da linha ${topo.linha})` : ''}`);
        return;
      }
    }
    for (const [re, tipo] of ABRE) {
      // "If ... EndIf" ou "If x; y; EndIf" numa linha só não abre bloco.
      if (re.test(l) && !(tipo === 'If' && /\bEndIf\b/i.test(l))) {
        pilha.push({ tipo, linha: n });
        return;
      }
    }
  });
  fecharFuncao(linhas.length);
  return achados;
}

const arquivos = process.argv.slice(2);
if (arquivos.length === 0) {
  console.error('uso: node conferir-prw.js <arquivo.prw> [...]');
  process.exit(2);
}
let erros = 0;
for (const a of arquivos) {
  const achados = conferir(a);
  const e = achados.filter((x) => x.nivel === 'ERRO').length;
  erros += e;
  console.log(`== ${a}: ${e} erro(s), ${achados.length - e} aviso(s)`);
  for (const x of achados) console.log(`${x.nivel.padEnd(5)} ${String(x.linha).padStart(5)}  ${x.msg}`);
}
process.exit(erros > 0 ? 1 : 0);
