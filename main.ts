// Lantern Courier hand-in program: copies game/ and screenshots/ beside this
// file into the output directory (/output in the grader, MAKEFUN_OUTPUT_DIR
// elsewhere) and writes dossier.json via the vendored buildDossier helper.
// Node standard library only; run with `MAKEFUN_OUTPUT_DIR=out node main.ts`.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps for this competition, same values the starter ships with.
const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

for (const part of ['game', 'screenshots']) {
  const src = join(here, part);
  if (!existsSync(src)) {
    console.error(`main.ts: missing ${part}/ beside main.ts, nothing handed in`);
    process.exit(1);
  }
  mkdirSync(join(out, part), { recursive: true });
  cpSync(src, join(out, part), { recursive: true });
}

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(`main.ts: wrote ${join(out, 'dossier.json')}`);
} catch (err) {
  console.error(`main.ts: buildDossier refused this entry: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
