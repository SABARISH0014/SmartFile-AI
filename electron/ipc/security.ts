import { app, IpcMainInvokeEvent } from 'electron';

export function assertValidSender(event: IpcMainInvokeEvent): void {
  const url = event.senderFrame?.url;
  if (!url || typeof url !== 'string' || url.trim().length === 0) {
    throw new Error('Unauthorized IPC sender origin: empty sender URL');
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Unauthorized IPC sender origin: invalid sender URL');
  }

  if (parsed.protocol === 'file:') {
    return;
  }

  if (
    !app.isPackaged &&
    (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
  ) {
    return;
  }

  throw new Error(`Unauthorized IPC sender origin: ${parsed.protocol}//${parsed.host}`);
}
