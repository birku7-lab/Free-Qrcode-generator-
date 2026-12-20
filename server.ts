import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import dotenv from 'dotenv';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PYTHON_SCRIPT = path.resolve(__dirname, 'python', 'qr_generator.py');
const PORT = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';

const VALID_EC_LEVELS = new Set(['L', 'M', 'Q', 'H']);
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

interface QrPayload {
  data: string;
  ec: string;
  fg: string;
  bg: string;
  border: number;
  scale: number;
  transparent: boolean;
}

function validateQrInput(body: unknown): { ok: true; value: QrPayload } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid request body.' };
  }
  const input = body as Record<string, unknown>;
  const data = typeof input.data === 'string' ? input.data : '';
  if (!data.trim()) {
    return { ok: false, error: 'Enter text or a URL to generate a QR code.' };
  }
  if (Buffer.byteLength(data, 'utf8') > 600) {
    return { ok: false, error: 'Input is too long. Keep it under 600 UTF-8 bytes.' };
  }

  const ec = typeof input.ec === 'string' ? input.ec.toUpperCase() : 'M';
  if (!VALID_EC_LEVELS.has(ec)) {
    return { ok: false, error: 'Error correction level must be L, M, Q, or H.' };
  }

  const fg = typeof input.fg === 'string' && HEX_COLOR_RE.test(input.fg.trim())
    ? input.fg.trim()
    : '#111827';
  const bg = typeof input.bg === 'string' && HEX_COLOR_RE.test(input.bg.trim())
    ? input.bg.trim()
    : '#FFFFFF';

  const rawBorder = Number(input.border ?? 4);
  const border = Number.isFinite(rawBorder) ? Math.max(0, Math.min(10, Math.round(rawBorder))) : 4;

  const rawScale = Number(input.scale ?? 10);
  const scale = Number.isFinite(rawScale) ? Math.max(2, Math.min(20, Math.round(rawScale))) : 10;

  const transparent = Boolean(input.transparent);

  return { ok: true, value: { data, ec, fg, bg, border, scale, transparent } };
}

function runPythonQr(payload: QrPayload): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const child = spawn('python3', [PYTHON_SCRIPT, '--json-stdin'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('QR generation timed out.'));
    }, 5000);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`Unable to start Python 3: ${err.message}`));
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        try {
          const parsed = JSON.parse(stderr) as { error?: string };
          reject(new Error(parsed.error || 'Python QR generator failed.'));
        } catch {
          reject(new Error(stderr.trim() || 'Python QR generator failed.'));
        }
        return;
      }

      try {
        resolve(JSON.parse(stdout) as Record<string, unknown>);
      } catch {
        reject(new Error('Received invalid output from Python QR generator.'));
      }
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/qr', async (req: Request, res: Response) => {
    const validation = validateQrInput(req.body);
    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }

    try {
      const result = await runPythonQr(validation.value);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate QR code.';
      res.status(422).json({ error: message });
    }
  });

  app.get('/api/script', async (_req: Request, res: Response) => {
    try {
      const source = await fs.readFile(PYTHON_SCRIPT, 'utf8');
      res.json({ filename: 'qr_generator.py', source });
    } catch {
      res.status(500).json({ error: 'Could not read Python source file.' });
    }
  });

  app.get('/api/script/download', async (_req: Request, res: Response) => {
    try {
      const source = await fs.readFile(PYTHON_SCRIPT, 'utf8');
      res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="qr_generator.py"');
      res.send(source);
    } catch {
      res.status(500).json({ error: 'Could not download Python source file.' });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PyQR server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
