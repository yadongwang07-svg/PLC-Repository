// 用 esbuild 打包测试并在 Node 里运行： node test/run.mjs [名称过滤]
import { build } from 'esbuild'; import { readdirSync, mkdirSync, rmSync } from 'fs'; import { pathToFileURL, fileURLToPath } from 'url'; import path from 'path';
const dir = path.dirname(fileURLToPath(import.meta.url)); const f = process.argv[2] || ''; mkdirSync(dir + '/out', { recursive: true });
let bad = 0; for (const x of readdirSync(dir).filter(x => x.endsWith('.test.ts') && x.includes(f)).sort()) {
  const out = `${dir}/out/${x.replace('.ts', '')}-${process.pid}.mjs`; await build({ entryPoints: [dir + '/' + x], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', jsx: 'automatic', jsxImportSource: 'preact', loader: { '.css': 'text' } });
  console.log('▶ ' + x); const m = await import(pathToFileURL(out).href + '?' + Date.now()); rmSync(out, { force: true }); const r = await m.default(process.argv.slice(3)); bad += r || 0;
} console.log(bad ? `✗ ${bad} 项失败` : '✓ 全部通过'); process.exit(bad ? 1 : 0);
