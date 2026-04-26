"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Alarm = {
  id: string;
  time: string;
  label: string;
  enabled: boolean;
  lastFired?: string;
};

const STORAGE_KEY = "tick-tock-alarms";

function pad(n: number) {
  return n.toString().padStart(2, "0");
}

function formatClock(d: Date) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatDate(d: Date) {
  const days = ["日", "月", "火", "水", "木", "金", "土"];
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 (${days[d.getDay()]})`;
}

function timeUntil(target: string, now: Date) {
  const [h, m] = target.split(":").map(Number);
  const next = new Date(now);
  next.setHours(h, m, 0, 0);
  if (next.getTime() <= now.getTime()) {
    next.setDate(next.getDate() + 1);
  }
  const diff = next.getTime() - now.getTime();
  const totalMin = Math.round(diff / 60000);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours === 0) return `あと${mins}分`;
  return `あと${hours}時間${mins}分`;
}

export default function AlarmApp() {
  const [alarms, setAlarms] = useState<Alarm[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [newTime, setNewTime] = useState("07:00");
  const [newLabel, setNewLabel] = useState("");
  const [ringing, setRinging] = useState<Alarm | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const oscillatorsRef = useRef<OscillatorNode[]>([]);
  const ringIntervalRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Alarm[];
        if (Array.isArray(parsed)) setAlarms(parsed);
      }
    } catch {
      // ignore
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(alarms));
    } catch {
      // ignore
    }
  }, [alarms, hydrated]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const playBeep = useCallback(() => {
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new Ctx();
      }
      const ctx = audioCtxRef.current;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.4, ctx.currentTime + 0.02);
      gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.5);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.55);
      oscillatorsRef.current.push(osc);
      osc.onended = () => {
        oscillatorsRef.current = oscillatorsRef.current.filter(
          (o) => o !== osc,
        );
      };
    } catch {
      // ignore audio errors
    }
  }, []);

  const startRinging = useCallback(
    (alarm: Alarm) => {
      setRinging(alarm);
      playBeep();
      if (ringIntervalRef.current !== null) {
        window.clearInterval(ringIntervalRef.current);
      }
      ringIntervalRef.current = window.setInterval(() => {
        playBeep();
      }, 700);
      if (
        typeof Notification !== "undefined" &&
        Notification.permission === "granted"
      ) {
        new Notification("⏰ アラーム", {
          body: alarm.label || `${alarm.time} の時間やで！`,
        });
      }
    },
    [playBeep],
  );

  const stopRinging = useCallback(() => {
    setRinging(null);
    if (ringIntervalRef.current !== null) {
      window.clearInterval(ringIntervalRef.current);
      ringIntervalRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (ringing) return;
    const stamp = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    const dayKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const dueAlarm = alarms.find(
      (a) =>
        a.enabled &&
        a.time === stamp &&
        a.lastFired !== `${dayKey}T${stamp}` &&
        now.getSeconds() === 0,
    );
    if (dueAlarm) {
      setAlarms((prev) =>
        prev.map((a) =>
          a.id === dueAlarm.id
            ? { ...a, lastFired: `${dayKey}T${stamp}` }
            : a,
        ),
      );
      startRinging(dueAlarm);
    }
  }, [now, alarms, ringing, startRinging]);

  useEffect(() => {
    return () => {
      if (ringIntervalRef.current !== null) {
        window.clearInterval(ringIntervalRef.current);
      }
    };
  }, []);

  const requestNotificationPermission = useCallback(async () => {
    if (typeof Notification === "undefined") return;
    if (Notification.permission === "default") {
      try {
        await Notification.requestPermission();
      } catch {
        // ignore
      }
    }
  }, []);

  const addAlarm = useCallback(() => {
    if (!/^\d{2}:\d{2}$/.test(newTime)) return;
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2);
    setAlarms((prev) =>
      [
        ...prev,
        {
          id,
          time: newTime,
          label: newLabel.trim(),
          enabled: true,
        },
      ].sort((a, b) => a.time.localeCompare(b.time)),
    );
    setNewLabel("");
    requestNotificationPermission();
  }, [newTime, newLabel, requestNotificationPermission]);

  const toggleAlarm = useCallback((id: string) => {
    setAlarms((prev) =>
      prev.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a)),
    );
  }, []);

  const removeAlarm = useCallback((id: string) => {
    setAlarms((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const sorted = useMemo(
    () => [...alarms].sort((a, b) => a.time.localeCompare(b.time)),
    [alarms],
  );

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-slate-100">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-5 py-10 sm:py-16">
        <header className="text-center">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            <span className="bg-gradient-to-r from-indigo-300 via-fuchsia-300 to-amber-200 bg-clip-text text-transparent">
              Tick-Tock Alarm
            </span>
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            シンプルで頼れるブラウザアラーム
          </p>
        </header>

        <section className="rounded-3xl border border-white/10 bg-white/5 p-6 shadow-2xl backdrop-blur-md sm:p-8">
          <p className="text-xs uppercase tracking-widest text-slate-400">
            現在時刻
          </p>
          <p
            className="mt-2 font-mono text-5xl font-bold tabular-nums sm:text-6xl"
            suppressHydrationWarning
          >
            {formatClock(now)}
          </p>
          <p
            className="mt-2 text-sm text-slate-400"
            suppressHydrationWarning
          >
            {formatDate(now)}
          </p>
        </section>

        <section className="rounded-3xl border border-white/10 bg-white/5 p-6 shadow-xl backdrop-blur-md sm:p-8">
          <h2 className="text-lg font-semibold">アラームを追加</h2>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <input
              type="time"
              value={newTime}
              onChange={(e) => setNewTime(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-slate-900/60 px-4 py-3 font-mono text-lg outline-none focus:border-indigo-400 sm:w-40"
              aria-label="アラーム時刻"
            />
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="ラベル（任意）"
              maxLength={40}
              className="w-full flex-1 rounded-xl border border-white/10 bg-slate-900/60 px-4 py-3 outline-none placeholder:text-slate-500 focus:border-indigo-400"
              aria-label="ラベル"
            />
            <button
              type="button"
              onClick={addAlarm}
              className="rounded-xl bg-gradient-to-r from-indigo-500 to-fuchsia-500 px-5 py-3 font-semibold text-white shadow-lg transition hover:from-indigo-400 hover:to-fuchsia-400 active:scale-[0.98]"
            >
              ＋ 追加
            </button>
          </div>
        </section>

        <section className="rounded-3xl border border-white/10 bg-white/5 p-6 shadow-xl backdrop-blur-md sm:p-8">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold">登録済みアラーム</h2>
            <span className="text-xs text-slate-400">
              {sorted.length} 件
            </span>
          </div>
          {sorted.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-400">
              まだアラームないで。上のフォームから追加してな。
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {sorted.map((a) => (
                <li
                  key={a.id}
                  className={`flex items-center gap-3 rounded-2xl border p-4 transition ${
                    a.enabled
                      ? "border-indigo-400/30 bg-indigo-500/10"
                      : "border-white/10 bg-slate-900/40 opacity-60"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleAlarm(a.id)}
                    className={`relative h-7 w-12 shrink-0 rounded-full transition ${
                      a.enabled ? "bg-indigo-500" : "bg-slate-600"
                    }`}
                    aria-label={a.enabled ? "オフにする" : "オンにする"}
                    aria-pressed={a.enabled}
                  >
                    <span
                      className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${
                        a.enabled ? "left-6" : "left-1"
                      }`}
                    />
                  </button>
                  <div className="flex-1 min-w-0">
                    <p className="font-mono text-2xl font-bold tabular-nums">
                      {a.time}
                    </p>
                    <p className="truncate text-sm text-slate-400">
                      {a.label || "ラベルなし"}
                      {a.enabled && (
                        <span
                          className="ml-2 text-indigo-300"
                          suppressHydrationWarning
                        >
                          · {timeUntil(a.time, now)}
                        </span>
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeAlarm(a.id)}
                    className="shrink-0 rounded-lg px-3 py-2 text-sm text-slate-400 transition hover:bg-red-500/20 hover:text-red-300"
                    aria-label="削除"
                  >
                    削除
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <footer className="pb-4 text-center text-xs text-slate-500">
          ブラウザを開いている間だけ動作します
        </footer>
      </div>

      {ringing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-5 backdrop-blur-sm">
          <div className="flex w-full max-w-md flex-col items-center gap-6 rounded-3xl border border-amber-300/40 bg-gradient-to-br from-amber-500/30 via-fuchsia-500/20 to-indigo-500/30 p-8 text-center shadow-2xl">
            <div className="text-6xl animate-bounce">⏰</div>
            <div>
              <p className="font-mono text-4xl font-bold">{ringing.time}</p>
              <p className="mt-2 text-lg text-slate-100">
                {ringing.label || "時間やで！"}
              </p>
            </div>
            <button
              type="button"
              onClick={stopRinging}
              className="w-full rounded-xl bg-white px-6 py-4 text-lg font-bold text-slate-900 shadow-lg transition hover:bg-slate-100 active:scale-[0.98]"
            >
              停止
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
