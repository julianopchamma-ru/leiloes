#!/usr/bin/env node
// Rotina diária: coleta + gera HTML completo
import { spawn, execSync } from 'node:child_process';
import { writeFileSync, existsSync } from 'node:fs';

const LOG_FILE = `log-${new Date().toISOString().split('T')[0]}.txt`;
let log = [];

function logLine(msg) {
  const ts = new Date().toISOString();
  const line = `[${ts}] ${msg}`;
  log.push(line);
  console.log(line);
}

async function runScript(script, label) {
  return new Promise((resolve, reject) => {
    logLine(`▶ ${label}...`);
    const child = spawn('node', [script], {
      stdio: 'pipe',
      // Faz o fetch do Node respeitar HTTPS_PROXY (necessário no ambiente em nuvem)
      env: { ...process.env, NODE_USE_ENV_PROXY: '1' },
    });
    let stdout = '', stderr = '';

    child.stdout.on('data', (d) => {
      stdout += d;
      process.stdout.write(d);
    });
    child.stderr.on('data', (d) => {
      stderr += d;
      process.stderr.write(d);
    });

    child.on('close', (code) => {
      if (code === 0) {
        logLine(`✓ ${label} OK`);
        resolve(stdout);
      } else {
        logLine(`✗ ${label} ERRO (código ${code})`);
        reject(new Error(`${label} falhou`));
      }
    });
  });
}

async function main() {
  logLine('═══════════════════════════════════════════');
  logLine('ROTINA DIÁRIA - LEILÃO FAZENDA');
  logLine('═══════════════════════════════════════════');
  logLine('');

  try {
    // 0. A base pode não existir neste container (ela não fica salva entre sessões
    // a menos que o git a guarde). Se faltar, reconstrói do zero antes de atualizar.
    if (!existsSync('lotes_total_final.json')) {
      logLine('lotes_total_final.json ausente neste container — reconstruindo a base...');
      await runScript('rebuild-completo.mjs', 'Reconstrução da base');
      logLine('');
    }

    // 1. Coleta dados com extraction expandida
    await runScript('atualiza-diario-v2.mjs', 'Coleta de dados');
    logLine('');

    // 2. Gera HTML completo com todas as informações
    await runScript('gera-html-v2.mjs', 'Geração de HTML');
    logLine('');

    // 3. Persiste os arquivos gerados no git, para não perdê-los quando o
    // container deste ambiente for reciclado.
    try {
      execSync('git add lotes_total_final.json lotes_fazenda.html', { stdio: 'pipe' });
      const hasChanges = execSync('git diff --cached --name-only', { encoding: 'utf8' }).trim();
      if (hasChanges) {
        const hoje = new Date().toISOString().slice(0, 10);
        execSync(`git commit -m "Atualização diária de leilões (${hoje})"`, { stdio: 'pipe' });
        execSync('git push origin HEAD:main', { stdio: 'pipe' });
        logLine('✓ lotes_total_final.json e lotes_fazenda.html commitados e enviados ao git');
      } else {
        logLine('Sem mudanças nos dados — nada para commitar');
      }
    } catch (e) {
      logLine(`✗ Falha ao commitar/enviar para o git: ${e.message}`);
      throw new Error('dados gerados, mas não salvos no git');
    }
    logLine('');

    logLine('═══════════════════════════════════════════');
    logLine('✓ SUCESSO - Todos os passos completados');
    logLine('═══════════════════════════════════════════');
    logLine('');
    logLine('Arquivos atualizados:');
    logLine('  • lotes_total_final.json (banco de dados)');
    logLine('  • lotes_fazenda.html (dashboard)');

  } catch (e) {
    logLine('');
    logLine('═══════════════════════════════════════════');
    logLine('✗ ERRO - Execução abortada');
    logLine('═══════════════════════════════════════════');
    logLine(`Motivo: ${e.message}`);
    process.exit(1);
  } finally {
    writeFileSync(LOG_FILE, log.join('\n'), 'utf8');
  }
}

main().catch(e => {
  console.error('Fatal:', e);
  process.exit(1);
});
