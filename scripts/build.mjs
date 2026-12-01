import { copyFile, lstat, mkdir, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../src/', import.meta.url));
const output = fileURLToPath(new URL('../dist', import.meta.url));
const files = ['index.html', 'style.css', 'model.mjs', 'app.mjs'];

async function inspectOutput(check) {
  let stat;
  try {
    stat = await lstat(output);
  } catch (error) {
    if (error.code !== 'ENOENT' || check) throw error;
    await mkdir(output);
    return;
  }
  if (!stat.isDirectory()) throw new Error('dist は通常のディレクトリである必要があります。');
  for (const entry of await readdir(output, { withFileTypes: true })) {
    if (!files.includes(entry.name)) throw new Error(`dist に余分なエントリがあります: ${entry.name}`);
    if (!entry.isFile()) throw new Error(`通常のファイルが必要です: dist/${entry.name}`);
  }
}
async function run() {
  const args = process.argv.slice(2);
  const check = args.length === 1 && args[0] === '--check';
  if (args.length && !check) throw new Error('使用方法: node scripts/build.mjs [--check]');
  await inspectOutput(check);
  for (const name of files) {
    const from = join(source, name);
    const to = join(output, name);
    if (check) {
      const [expected, actual] = await Promise.all([readFile(from), readFile(to)]);
      if (!expected.equals(actual)) throw new Error(`バイト列が一致しません: dist/${name}`);
    } else {
      await copyFile(from, to);
    }
  }
  console.log(check ? '検証完了。dist の 4 ファイルは元ファイルと一致します。' : 'dist に 4 ファイルをコピーしました。');
}
run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
