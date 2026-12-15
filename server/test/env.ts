import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Tests never read server/.env or touch real data: no keys, no database, a throwaway data folder.
process.env.DOTENV_CONFIG_PATH = path.join(tmpdir(), 'ratesniper-no-env');
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'ratesniper-test-'));
process.env.DATA_KEY = 'test-data-key-0123456789-abcdefghijklmnop';
process.env.DATABASE_URL = '';
process.env.WORKER_ENABLED = 'false';
process.env.PUBLIC_APP_URL = 'https://rate-sniper.vercel.app';
delete process.env.RENDER;
