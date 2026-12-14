// Copies the flag SVGs (country-flag-icons, 3x2) to public/flags, so each flag loads only when shown.
import { cpSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const pkg = dirname(createRequire(import.meta.url).resolve('country-flag-icons/package.json'));
mkdirSync('public/flags', { recursive: true });
cpSync(join(pkg, '3x2'), 'public/flags', { recursive: true });
