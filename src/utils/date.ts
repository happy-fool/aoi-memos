export function toDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function formatRelativeTime(ts: number): string {
  const now = Date.now();
  const diffSec = Math.floor((now - ts) / 1000);
  if (diffSec < 45) return "刚刚";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;

  const date = new Date(ts);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");

  if (toDateKey(ts) === toDateKey(yesterday.getTime())) {
    return `昨天 ${hh}:${mm}`;
  }

  if (date.getFullYear() === today.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日 ${hh}:${mm}`;
  }

  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")} ${hh}:${mm}`;
}

export function formatFullDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(
    d.getMinutes()
  ).padStart(2, "0")}`;
}

export interface HeatmapCell {
  dateKey: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
  isFuture: boolean;
}

export function buildHeatmapGrid(counts: Record<string, number>, weeks = 15): HeatmapCell[][] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayKey = toDateKey(today.getTime());

  // End on Saturday of the current week so columns stay aligned Sun..Sat
  const end = new Date(today);
  end.setDate(today.getDate() + (6 - today.getDay()));

  const totalDays = weeks * 7;
  const start = new Date(end);
  start.setDate(end.getDate() - totalDays + 1);

  const columns: HeatmapCell[][] = [];
  const cursor = new Date(start);

  for (let w = 0; w < weeks; w++) {
    const col: HeatmapCell[] = [];
    for (let d = 0; d < 7; d++) {
      const ts = cursor.getTime();
      const key = toDateKey(ts);
      const count = counts[key] || 0;
      const isFuture = ts > today.getTime();
      let level: 0 | 1 | 2 | 3 | 4 = 0;
      if (count >= 6) level = 4;
      else if (count >= 4) level = 3;
      else if (count >= 2) level = 2;
      else if (count >= 1) level = 1;

      col.push({
        dateKey: key,
        count,
        level,
        isToday: key === todayKey,
        isFuture,
      });
      cursor.setDate(cursor.getDate() + 1);
    }
    columns.push(col);
  }

  return columns;
}
