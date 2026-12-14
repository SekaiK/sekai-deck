// 서버 응답 읽기: 계산 서버가 꺼져 있거나 점검 중이면 JSON 대신 오류 페이지(HTML)가 오므로, 알아보기 쉬운 오류로 바꿈
export async function readApiJson<T = unknown>(res: Response): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new Error(`계산 서버가 지금 응답하지 않아요 (${res.status}). 서버를 다시 켜는 중일 수 있으니 잠시 후 다시 시도해 주세요.`);
    }
    throw new Error(`계산 서버에서 알 수 없는 응답이 왔어요 (${res.status}). 잠시 후 다시 시도해 주세요.`);
  }
}
