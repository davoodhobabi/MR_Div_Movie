import type { RunCapturedOptions, RunCapturedResult } from './proc.type';

async function readLimited(
  stream: ReadableStream<Uint8Array> | null,
  maxBytes: number,
  onOverflow: () => void,
) {
  if (!stream) return Buffer.alloc(0);
  const reader = stream.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = Buffer.from(value);
    size += chunk.length;
    if (size > maxBytes) {
      onOverflow();
      throw new Error('TOO_LARGE');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function runCaptured(
  command: string[],
  options: RunCapturedOptions = {},
): Promise<RunCapturedResult> {
  const proc = Bun.spawn(command, {
    stdin: options.stdin || 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const timeoutMs = options.timeoutMs || 0;
  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          proc.kill('SIGKILL');
        }, timeoutMs)
      : null;
  try {
    const maxStdout = options.maxStdout || 64 * 1024 * 1024;
    const [stdout, stderr, status] = await Promise.all([
      readLimited(proc.stdout, maxStdout, () => proc.kill('SIGKILL')),
      readLimited(proc.stderr, 2 * 1024 * 1024, () => proc.kill('SIGKILL')),
      proc.exited,
    ]);
    return { status, stdout, stderr };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function spawnInherit(command: string[], cwd: string) {
  return Bun.spawn(command, {
    cwd,
    env: process.env,
    stdin: 'ignore',
    stdout: 'inherit',
    stderr: 'inherit',
  });
}

export function runSync(command: string[], timeoutMs = 8000) {
  return Bun.spawnSync(command, {
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: timeoutMs,
  });
}
