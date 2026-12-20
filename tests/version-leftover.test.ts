// SPDX-License-Identifier: GPL-3.0-or-later
// File phát hành không còn số phiên bản 0.2.x của khuôn dựng (app đang ở 0.1.x).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const files = ['deploy/.env.example', 'launcher/app.manifest', 'docs/04-cai-dat-vps.md', ...fs.readdirSync(path.join(root, 'installer')).filter((f) => f.endsWith('.nsi')).map((f) => `installer/${f}`)];

describe('số phiên bản cũ của khuôn', () => {
  it.each(files.filter((f) => fs.existsSync(path.join(root, f))))('%s không nhắc 0.2.0 / 0.2.1', (f) => {
    expect(fs.readFileSync(path.join(root, f), 'utf8')).not.toMatch(/\b0\.2\.[01]\b/);
  });
});
