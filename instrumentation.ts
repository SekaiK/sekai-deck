// 서버가 켜질 때 한 번 실행된다. 낮 12시와 오후 8시(한국 시간)에만 화면을 새로 만들도록 예약하고, 이벤트 랭킹 수집을 시작한다.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startRefreshSchedule } = await import("./lib/refreshSchedule");
  startRefreshSchedule();
  // 이벤트 랭킹판: Sekai Viewer 순위를 10분마다 받아 저장
  const { startRankingCollector } = await import("./lib/ranking");
  startRankingCollector();
}
