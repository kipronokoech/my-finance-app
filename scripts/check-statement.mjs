#!/usr/bin/env node
/**
 * Checks the statement parser against a real M-PESA statement kept in
 * private/ (git-ignored). Asks for the PDF password without echoing it and
 * hands it to the check only through the child process's environment.
 * The report shows counts, kinds and checks; any text is masked.
 *
 *   npm run check:statement                 first PDF in private/
 *   npm run check:statement -- path/to.pdf  a specific file
 *   npm run check:statement -- --layout     also print the masked page layout
 */
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const layout = args.includes('--layout');
const fileArg = args.find((a) => !a.startsWith('--'));
let file = fileArg && resolve(fileArg);
if (!file) {
  const pdfs = readdirSync('private').filter((f) => f.toLowerCase().endsWith('.pdf')).sort();
  if (!pdfs.length) {
    console.error('No PDF found in private/.');
    process.exit(1);
  }
  file = resolve(join('private', pdfs[0]));
}

function askHidden(prompt) {
  return new Promise((done) => {
    const { stdin, stdout } = process;
    stdout.write(prompt);
    if (!stdin.isTTY) {
      let buf = '';
      stdin.on('data', (d) => (buf += d)).on('end', () => done(buf.split(/\r?\n/)[0]));
      return;
    }
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (chunk) => {
      // A paste arrives wrapped in escape codes (bracketed paste); drop them and other control sequences.
      chunk = chunk.replace(/\x1b\[[0-9;]*[~A-Za-z]/g, '');
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          stdout.write(`\n(read ${value.length} characters)\n`);
          return done(value);
        }
        if (ch === '\u0003') process.exit(130);
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

const password = await askHidden('Statement password (leave empty if none): ');
const child = spawn('npx', ['vitest', 'run', '--config', 'vitest.private.config.ts', '--reporter=dot', '--silent=false'], {
  stdio: 'inherit',
  env: { ...process.env, MPESA_FILE: file, MPESA_PASSWORD: password, MPESA_LAYOUT: layout ? '1' : '' },
});
child.on('exit', (code) => process.exit(code ?? 1));
