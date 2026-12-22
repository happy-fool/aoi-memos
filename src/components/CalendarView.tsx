import React, { useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import type { Memo, MemoAccount } from "../types/memos";
import { toDateKey } from "../utils/date";
import { MemoCard } from "./MemoCard";

interface CalendarViewProps {
  memos: Memo[];
  account: MemoAccount;
  fontSize: "sm" | "base" | "lg";
  onTagClick: (tag: string) => void;
  onUpdate: (
    memo: Memo,
    patch: Partial<Pick<Memo, "content" | "visibility" | "pinned" | "state" | "attachments" | "location">>
  ) => Promise<void>;
  onDelete: (memo: Memo) => Promise<void>;
  onPreviewImage: (src: string, title: string) => void;
  onFocusMemo: (memo: Memo) => void;
}

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

export const CalendarView: React.FC<CalendarViewProps> = ({
  memos,
  account,
  fontSize,
  onTagClick,
  onUpdate,
  onDelete,
  onPreviewImage,
  onFocusMemo,
}) => {
  const now = new Date();
  const todayKey = toDateKey(now.getTime());

  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth()); // 0-11
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);

  const memosByDate = useMemo(() => {
    const map: Record<string, Memo[]> = {};
    for (const m of memos) {
      const k = toDateKey(m.createdAt);
      if (!map[k]) map[k] = [];
      map[k].push(m);
    }
    return map;
  }, [memos]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(year, month, 1);
    const startOffset = firstDay.getDay(); // 0 (Sun) .. 6 (Sat)
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ dateKey: string; day: number; inMonth: boolean }> = [];

    // Leading days from previous month
    const prevMonthLast = new Date(year, month, 0).getDate();
    for (let i = startOffset - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, prevMonthLast - i);
      cells.push({ dateKey: toDateKey(d.getTime()), day: d.getDate(), inMonth: false });
    }
    // Current month days
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(year, month, day);
      cells.push({ dateKey: toDateKey(d.getTime()), day, inMonth: true });
    }
    // Trailing days to fill full weeks
    const remainder = cells.length % 7;
    if (remainder !== 0) {
      for (let day = 1; day <= 7 - remainder; day++) {
        const d = new Date(year, month + 1, day);
        cells.push({ dateKey: toDateKey(d.getTime()), day, inMonth: false });
      }
    }
    return cells;
  }, [year, month]);

  const monthStats = useMemo(() => {
    const prefix = `${year}-${String(month + 1).padStart(2, "0")}-`;
    let count = 0;
    let activeDays = 0;
    for (const [k, list] of Object.entries(memosByDate)) {
      if (k.startsWith(prefix)) {
        count += list.length;
        activeDays++;
      }
    }
    return { count, activeDays };
  }, [year, month, memosByDate]);

  const selectedMemos = useMemo(() => {
    return (memosByDate[selectedDateKey] || []).slice().sort((a, b) => b.createdAt - a.createdAt);
  }, [memosByDate, selectedDateKey]);

  const goPrevMonth = () => {
    if (month === 0) {
      setYear((y) => y - 1);
      setMonth(11);
    } else {
      setMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (month === 11) {
      setYear((y) => y + 1);
      setMonth(0);
    } else {
      setMonth((m) => m + 1);
    }
  };

  const goToday = () => {
    const t = new Date();
    setYear(t.getFullYear());
    setMonth(t.getMonth());
    setSelectedDateKey(toDateKey(t.getTime()));
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5 pb-10">
      {/* Month Calendar Card */}
      <div className="rounded-2xl border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-sm">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <CalendarDays className="w-5 h-5 text-emerald-500" />
            <h2 className="text-base font-semibold text-slate-800 dark:text-zinc-100">
              {year} 年 {month + 1} 月
            </h2>
            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400">
              {monthStats.count} 条笔记 · {monthStats.activeDays} 个活跃日
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={goPrevMonth}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
              title="上个月"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={goToday}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
            >
              今天
            </button>
            <button
              onClick={goNextMonth}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
              title="下个月"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Weekday Headers */}
        <div className="grid grid-cols-7 gap-1.5 mb-1.5">
          {WEEKDAYS.map((w) => (
            <div
              key={w}
              className="text-center text-[11px] font-medium text-slate-400 dark:text-zinc-500 py-1"
            >
              周{w}
            </div>
          ))}
        </div>

        {/* Days Grid */}
        <div className="grid grid-cols-7 gap-1.5">
          {calendarCells.map((cell) => {
            const list = memosByDate[cell.dateKey] || [];
            const count = list.length;
            const isSelected = cell.dateKey === selectedDateKey;
            const isToday = cell.dateKey === todayKey;
            const snippet = list[0]?.content.replace(/[#*`>\-\[\]]/g, "").trim().slice(0, 14);

            return (
              <button
                key={cell.dateKey}
                type="button"
                onClick={() => setSelectedDateKey(cell.dateKey)}
                className={`min-h-[70px] p-2 rounded-xl border text-left flex flex-col justify-between transition ${
                  isSelected
                    ? "border-emerald-500 bg-emerald-50/75 dark:bg-emerald-950/45 ring-2 ring-emerald-500/20"
                    : count > 0
                    ? "border-slate-200/80 dark:border-zinc-800 bg-slate-50/80 dark:bg-zinc-800/45 hover:border-emerald-400/70"
                    : "border-transparent bg-slate-50/40 dark:bg-zinc-900/50 hover:bg-slate-100/70 dark:hover:bg-zinc-800/50"
                } ${!cell.inMonth ? "opacity-40" : ""}`}
              >
                <div className="flex items-center justify-between w-full">
                  <span
                    className={`text-xs font-semibold leading-none w-5 h-5 rounded-full flex items-center justify-center ${
                      isToday
                        ? "bg-emerald-500 text-white"
                        : "text-slate-700 dark:text-zinc-200"
                    }`}
                  >
                    {cell.day}
                  </span>
                  {count > 0 && (
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                      {count}
                    </span>
                  )}
                </div>

                {snippet ? (
                  <div className="text-[10px] text-slate-500 dark:text-zinc-400 truncate w-full mt-1">
                    {snippet}
                  </div>
                ) : (
                  <div className="h-3" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Day Memos */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-sm font-semibold text-slate-700 dark:text-zinc-200">
            {selectedDateKey} 的记录 ({selectedMemos.length})
          </h3>
        </div>

        {selectedMemos.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 dark:border-zinc-800 py-10 text-center text-slate-400 dark:text-zinc-500 text-xs flex flex-col items-center gap-2">
            <Sparkles className="w-6 h-6 opacity-40 text-emerald-500" />
            <span>这一天还没有记录笔记</span>
          </div>
        ) : (
          selectedMemos.map((memo) => (
            <MemoCard
              key={memo.id}
              memo={memo}
              account={account}
              fontSize={fontSize}
              onTagClick={onTagClick}
              onUpdate={onUpdate}
              onDelete={onDelete}
              onPreviewImage={onPreviewImage}
              onFocusMemo={onFocusMemo}
            />
          ))
        )}
      </div>
    </div>
  );
};
