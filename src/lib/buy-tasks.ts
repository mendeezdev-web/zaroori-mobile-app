import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";

import { getFromDashboard } from "./dashboard";

/** One item the office told this scout to buy. */
export type BuyTask = { id: string; item: string; shop: string | null; photo: string | null; qty: number; note: string | null; price: number | null };

/**
 * The items the office approved this scout to buy. Loaded when the app opens, when it comes back to the front, when
 * signal returns and every minute. With no signal the list stays as it was. Empty until the office approves something.
 */
export function useBuyTasks(online: boolean): { tasks: BuyTask[]; reload: () => void } {
  const [tasks, setTasks] = useState<BuyTask[]>([]);
  const load = useCallback(async () => {
    const reply = await getFromDashboard<{ tasks: BuyTask[] }>("/api/mobile/scout-buy", 20_000);
    if (reply.ok && Array.isArray(reply.body.tasks)) setTasks(reply.body.tasks);
  }, []);

  useEffect(() => {
    if (!online) return;
    const first = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), 60_000);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void load();
    });
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      sub.remove();
    };
  }, [online, load]);

  return { tasks, reload: () => void load() };
}
