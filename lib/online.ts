// 현재 접속자 수: 사이트를 열어 둔 브라우저가 30초마다 알려 오고, 최근 70초 안에 알려 온 브라우저 수를 셈.
// 서버 메모리에만 두므로 서버를 다시 켜면 0부터 다시 셈 (1분 안에 원래대로 돌아옴).
import "server-only";

const ALIVE_MS = 70_000;
const MAX_CLIENTS = 20_000;

declare global {
  // eslint-disable-next-line no-var
  var __sekaiOnline: Map<string, number> | undefined;
}

function seen() {
  globalThis.__sekaiOnline ??= new Map();
  return globalThis.__sekaiOnline;
}

export function onlineCount(now = Date.now()) {
  const m = seen();
  for (const [id, t] of m) if (now - t > ALIVE_MS) m.delete(id);
  return m.size;
}

export function markOnline(id: string, now = Date.now()) {
  const m = seen();
  if (/^[A-Za-z0-9-]{8,64}$/.test(id) && (m.has(id) || m.size < MAX_CLIENTS)) m.set(id, now);
}
