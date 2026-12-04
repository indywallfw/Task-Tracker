import Link from "next/link";
import { eq, ne } from "drizzle-orm";
import { tasks } from "@/db";
import { requireUser } from "@/lib/auth";
import { queryTasks } from "@/lib/tasks-query";
import { todayISO } from "@/lib/constants";
import { getTodoLists } from "@/lib/todos";
import { formatTime } from "@/lib/todo-meta";
import { fromISO } from "@/lib/recurrence";
import {
  freeMinutes,
  getLastWeek,
  getNeedsYou,
  getNextUp,
  getPulse,
  getToday,
  getWaitingOnMe,
  getWeekAhead,
  getWrapUp,
  recordVisit,
  weekStart,
  type NeedsItem,
  type NextItem,
  type PulseItem,
  type WeekItem,
} from "@/lib/my-work";
import { carryOverToTomorrow, dismissWeekCard, nextUpAction } from "@/actions/home";
import { TaskList } from "@/components/task-list";
import { TodoQuickAdd } from "@/components/todo-quick-add";
import { waitingAge } from "@/components/waiting-chip";
import type { CalItem } from "@/lib/calendar";
import { getChatDigest, type ChatDigestItem } from "@/lib/chat";
import { Avatar } from "@/components/avatar";
import { LocalTime } from "@/components/chat/local-time";

export const metadata = { title: "My work" };

/**
 * My work: from the big picture down to right now.
 * Pulse (pinned) → greeting and your day in a line → who's waiting on you → today → next up
 * → what changed since your last visit. Quick add is pinned to the bottom on phones.
 * On desktop: today and next up on the left, unblock and needs you on the right.
 */
export default async function HomePage({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  const sp = await searchParams;
  const today = todayISO();
  const now = new Date();
  const hour = now.getHours();
  // ?mode=morning|day|evening previews another time of day
  const mode = sp.mode === "morning" || sp.mode === "day" || sp.mode === "evening" ? sp.mode : hour < 12 ? "morning" : hour < 17 ? "day" : "evening";
  const monday = weekStart(today);
  const dow = fromISO(today).getDay();

  const visit = await recordVisit(user.id);
  const mine = await queryTasks([eq(tasks.assigneeId, user.id), ne(tasks.status, "done")]);
  const showWeek = dow >= 1 && dow <= 3 && visit.weekDismissed !== monday;
  const [pulse, waiting, next, day, wrap, needs, lists, lastWeek, week, chat] = await Promise.all([
    getPulse(user.id, today),
    getWaitingOnMe(user.id),
    getNextUp(user.id, mine, today),
    getToday(user.id, today),
    getWrapUp(user.id, mine, today),
    getNeedsYou(user.id, visit.since, today),
    getTodoLists(user.id),
    showWeek ? getLastWeek(user.id, monday) : Promise.resolve(null),
    getWeekAhead(user.id, mine, today),
    getChatDigest(user),
  ]);

  const hm = `${String(hour).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const upcoming = day.timed.filter((i) => (i.end ?? i.start!) > hm);
  const gap = freeMinutes(day.timed, now);
  const dueToday = next.filter((n) => /due today|overdue/.test(n.context)).length;
  const first = user.name.split(" ")[0];
  const greeting = mode === "morning" ? "Good morning" : mode === "day" ? "Good afternoon" : "Good evening";

  const line: string[] = [];
  if (mode === "evening") {
    if (wrap.done.length) line.push(`${wrap.done.length} done today`);
    if (wrap.left) line.push(`${wrap.left} to carry over`);
  } else {
    if (upcoming.length) line.push(`${upcoming.length} ${upcoming.length === 1 ? "thing" : "things"} on the calendar`);
    if (dueToday) line.push(`${dueToday} due`);
    if (mode === "day" && wrap.done.length) line.push(`${wrap.done.length} done so far`);
  }
  if (waiting.length) {
    const names = [...new Set(waiting.map((w) => w.assigneeName?.split(" ")[0] ?? "Someone"))];
    line.push(`${names.length === 1 ? names[0] : `${names.length} people`} ${names.length === 1 ? "is" : "are"} waiting on you`);
  }
  const summary = line.length ? `${line.join(" · ")}.` : "Nothing urgent. A good day to get ahead.";

  const listNames = lists.map((l) => l.name);

  return (
    <div className="pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-10">
      <PulseStrip pulse={pulse} />

      <div className="mx-auto max-w-5xl px-4 pt-4 md:px-8 md:pt-6">
        <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight md:text-2xl">
              {greeting}, {first}
            </h1>
            <p className="mt-0.5 text-sm text-stone-600">{summary}</p>
          </div>
        </header>
        <div className="mb-5 hidden md:block">
          <TodoQuickAdd today={today} listNames={listNames} defaultDate={today} confirm placeholder="Add a to-do… “Call Sam tomorrow 5pm #Work”" />
        </div>

        {lastWeek && <WeekCard week={lastWeek} />}

        <div className="flex flex-col gap-5 md:grid md:grid-cols-2 md:items-start md:gap-6">
          <div className="contents md:flex md:flex-col md:gap-6">
            <div className="order-2 md:order-none">
              {mode === "evening" ? <WrapUp done={wrap.done} left={wrap.left} upcoming={upcoming} /> : <Today timed={day.timed} allDay={day.allDay} hm={hm} />}
            </div>
            <div className="order-3 md:order-none">
              <NextUp items={next} gap={gap} />
            </div>
          </div>
          <div className="contents md:flex md:flex-col md:gap-6">
            {waiting.length > 0 && (
              <div className="order-1 md:order-none">
                <Unblock items={waiting} />
              </div>
            )}
            <div className="hidden md:block">
              <WeekAhead week={week} today={today} />
            </div>
            <div className="order-5 md:order-none">
              <NeedsYou items={needs} />
            </div>
            <div className="hidden md:block">
              <ChatCard chat={chat} />
            </div>
          </div>
        </div>

        <details className="group mt-6">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
            <Chevron />
            All your open tasks ({mine.length})
          </summary>
          <div className="mt-2">
            <TaskList tasks={mine} showProject empty="Nothing assigned to you." />
          </div>
        </details>
      </div>

      {/* phones: quick add pinned above the home indicator, leaving room for the Docs button */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-[var(--background)] px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pr-28 md:hidden">
        <TodoQuickAdd today={today} listNames={listNames} defaultDate={today} confirm placeholder="Add a to-do for today…" compact />
      </div>
    </div>
  );
}

function Chevron() {
  return (
    <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-90" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="m7 5 5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SectionTitle({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-baseline justify-between gap-2">
      <h2 className="text-sm font-medium text-stone-700">{children}</h2>
      {aside && <span className="text-xs text-stone-500">{aside}</span>}
    </div>
  );
}

/** Launch pulse: one ring per product's active pipeline, and the team's state. Pinned under the header. */
function PulseStrip({ pulse }: { pulse: { items: PulseItem[]; inProgress: number; blocked: number } }) {
  return (
    <div className="sticky top-[calc(env(safe-area-inset-top)+45px)] z-10 border-b border-stone-200 bg-[var(--background)] md:top-0">
      <div className="mx-auto flex max-w-5xl items-center gap-4 overflow-x-auto px-4 py-2 [scrollbar-width:none] md:px-8">
        {pulse.items.map((p) => (
          <Link
            key={p.productId}
            href={`/products/${p.productId}?tab=pipeline`}
            className="flex shrink-0 items-center gap-1.5 rounded-md text-xs text-stone-700 hover:text-stone-950"
            title={`${p.product} ${p.version}: ${p.percent}% ready${p.blocked ? `, ${p.blocked} blocked` : ""}${p.overdue ? `, ${p.overdue} overdue` : ""}`}
          >
            <Ring percent={p.percent} warn={p.blocked > 0 || p.overdue > 0} />
            <span className="max-w-[7rem] truncate font-medium">{p.product}</span>
            <span className="text-stone-500">{p.percent}%</span>
          </Link>
        ))}
        {pulse.items.length === 0 && <span className="text-xs text-stone-500">No launch pipelines running.</span>}
        <span className="ml-auto shrink-0 pl-2 text-xs text-stone-500">
          {pulse.inProgress} in progress
          {pulse.blocked > 0 && <span className="text-red-600"> · {pulse.blocked} blocked</span>}
        </span>
      </div>
    </div>
  );
}

function Ring({ percent, warn }: { percent: number; warn: boolean }) {
  const r = 8;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 20 20" className="h-5 w-5 -rotate-90" aria-hidden>
      <circle cx="10" cy="10" r={r} fill="none" strokeWidth="3" className="stroke-stone-200" />
      <circle
        cx="10"
        cy="10"
        r={r}
        fill="none"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={`${(percent / 100) * c} ${c}`}
        className={warn ? "stroke-amber-500" : "stroke-emerald-500"}
      />
    </svg>
  );
}

function WeekCard({ week }: { week: NonNullable<Awaited<ReturnType<typeof getLastWeek>>> }) {
  return (
    <section className="mb-5 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium">Last week</p>
          <p className="mt-0.5">
            The team finished {week.total} {week.total === 1 ? "task" : "tasks"}
            {week.mine > 0 && <> ({week.mine} yours)</>}
            {week.top.length > 0 && <>. Most done: {week.top.map((p) => `${p.name.split(" ")[0]} ${p.n}`).join(", ")}</>}.
          </p>
          {week.launched.length > 0 && (
            <p className="mt-1">
              Shipped:{" "}
              {week.launched.map((r, i) => (
                <span key={`${r.product}${r.version}`}>
                  {i > 0 && ", "}
                  {r.notesDocId ? (
                    <Link href={`/docs/${r.notesDocId}`} className="underline">
                      {r.product} {r.version}
                    </Link>
                  ) : (
                    `${r.product} ${r.version}`
                  )}
                </span>
              ))}
            </p>
          )}
        </div>
        <form action={dismissWeekCard}>
          <button className="-m-1 rounded p-1 text-sky-700 hover:bg-sky-100" aria-label="Dismiss last week's summary">
            ✕
          </button>
        </form>
      </div>
    </section>
  );
}

function Unblock({ items }: { items: Awaited<ReturnType<typeof getWaitingOnMe>> }) {
  return (
    <section className="card border-red-300 p-3">
      <SectionTitle aside={items.length}>
        <span className="text-red-700">Unblock first</span>
      </SectionTitle>
      <ul className="space-y-1.5">
        {items.slice(0, 5).map((t) => (
          <li key={t.id}>
            <Link href={`/tasks/${t.id}`} className="flex items-start gap-2 rounded-md px-1 py-1.5 text-sm hover:bg-stone-50">
              <span className="mt-0.5 shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[11px] text-red-700 ring-1 ring-red-200">
                {t.assigneeName?.split(" ")[0] ?? "Unassigned"}
                {t.waitingSince && ` · ${waitingAge(t.waitingSince)}`}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-stone-900">{t.waitingFor || t.title}</span>
                <span className="block truncate text-xs text-stone-500">
                  {t.projectKey}-{t.number} {t.waitingFor ? t.title : ""}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {items.length > 5 && <p className="mt-1.5 text-xs text-red-700">and {items.length - 5} more</p>}
    </section>
  );
}

function Today({ timed, allDay, hm }: { timed: CalItem[]; allDay: CalItem[]; hm: string }) {
  const past = timed.filter((i) => (i.end ?? i.start!) <= hm);
  const rest = timed.filter((i) => (i.end ?? i.start!) > hm);
  const nowIndex = rest.findIndex((i) => i.start! > hm);
  return (
    <section>
      <SectionTitle aside={<Link href="/calendar" className="hover:underline">Calendar</Link>}>Today</SectionTitle>
      <div className="card px-3 py-2">
        {allDay.length > 0 && (
          <div className="flex flex-wrap gap-1.5 border-b border-stone-100 pb-2">
            {allDay.map((i) => (
              <TimelineLink key={i.key} item={i} className="rounded bg-stone-100 px-2 py-0.5 text-xs text-stone-700">
                {i.title}
              </TimelineLink>
            ))}
          </div>
        )}
        {past.length > 0 && (
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center gap-1 py-1.5 text-xs text-stone-500">
              <Chevron />
              {past.length} earlier
            </summary>
            <ul>
              {past.map((i) => (
                <TimelineRow key={i.key} item={i} faded />
              ))}
            </ul>
          </details>
        )}
        <ul>
          {rest.map((i, n) => (
            <li key={i.key}>
              {n === nowIndex && <NowLine hm={hm} />}
              <TimelineRow item={i} current={i.start! <= hm} />
            </li>
          ))}
          {nowIndex === -1 && rest.length === 0 && past.length > 0 && (
            <li>
              <NowLine hm={hm} />
            </li>
          )}
        </ul>
        {timed.length === 0 && allDay.length === 0 && <p className="py-1 text-sm text-stone-500">Nothing scheduled. The day is yours.</p>}
      </div>
    </section>
  );
}

function NowLine({ hm }: { hm: string }) {
  return (
    <div className="flex items-center gap-2 py-1" aria-label={`Now, ${formatTime(hm)}`}>
      <span className="w-14 shrink-0 text-[11px] font-medium text-red-600">{formatTime(hm)}</span>
      <span className="h-px flex-1 bg-red-400" />
    </div>
  );
}

function TimelineRow({ item, faded, current }: { item: CalItem; faded?: boolean; current?: boolean }) {
  return (
    <div className={`flex items-center gap-2 py-1.5 text-sm ${faded ? "text-stone-400" : ""}`}>
      <span className={`w-14 shrink-0 text-xs ${current ? "font-medium text-red-600" : "text-stone-500"}`}>{formatTime(item.start!)}</span>
      <TimelineLink item={item} className="min-w-0 flex-1 truncate hover:underline">
        {item.title}
        {item.source === "todo" && <span className="ml-1.5 text-xs text-stone-400">to-do</span>}
      </TimelineLink>
      {item.end && <span className="shrink-0 text-xs text-stone-400">{formatTime(item.end)}</span>}
    </div>
  );
}

function TimelineLink({ item, className, children }: { item: CalItem; className: string; children: React.ReactNode }) {
  if (!item.href) return <span className={className}>{children}</span>;
  return item.external ? (
    <a href={item.href} target="_blank" rel="noreferrer" className={className}>
      {children}
    </a>
  ) : (
    <Link href={item.href} className={className}>
      {children}
    </Link>
  );
}

function WrapUp({ done, left, upcoming }: { done: { id: string; title: string }[]; left: number; upcoming: CalItem[] }) {
  return (
    <section>
      <SectionTitle>Wrap-up</SectionTitle>
      <div className="card space-y-3 p-3 text-sm">
        <div>
          <p className="font-medium text-stone-800">
            {done.length ? `You finished ${done.length} ${done.length === 1 ? "thing" : "things"} today` : "Nothing ticked off today"}
          </p>
          {done.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-stone-600">
              {done.slice(0, 5).map((d) => (
                <li key={d.id} className="truncate">
                  ✓ {d.title}
                </li>
              ))}
              {done.length > 5 && <li className="text-xs text-stone-500">and {done.length - 5} more</li>}
            </ul>
          )}
        </div>
        {left > 0 && (
          <form action={carryOverToTomorrow} className="flex items-center justify-between gap-2 border-t border-stone-100 pt-3">
            <span className="text-stone-700">{left} still due today</span>
            <button className="btn-secondary py-1 text-xs">Move to tomorrow</button>
          </form>
        )}
        {upcoming.length > 0 && (
          <ul className="border-t border-stone-100 pt-2">
            {upcoming.map((i) => (
              <TimelineRow key={i.key} item={i} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function NextUp({ items, gap }: { items: NextItem[]; gap: ReturnType<typeof freeMinutes> }) {
  const [top, ...more] = items;
  const gapText = !gap
    ? "rest of the day free"
    : gap.minutes === 0
      ? `busy until ${formatTime(gap.busyUntil!)}`
      : gap.minutes >= 90
        ? `${Math.floor(gap.minutes / 60)}h ${gap.minutes % 60}m free`
        : `${gap.minutes} min free`;
  return (
    <section>
      <SectionTitle aside={gapText}>Next up</SectionTitle>
      {top ? (
        <div className="card p-3">
          <Link href={top.href} className="block">
            <p className="font-medium leading-snug text-stone-900 hover:underline">
              {top.ref && <span className="mr-1.5 font-mono text-xs font-normal text-stone-400">{top.ref}</span>}
              {top.title}
            </p>
            <p className="mt-0.5 text-xs text-stone-500">
              {top.context}
              {top.gate && <span className="ml-1.5 rounded bg-violet-100 px-1.5 py-0.5 text-violet-800">{top.gate}</span>}
            </p>
          </Link>
          <form action={nextUpAction} className="mt-3 flex flex-wrap gap-2">
            <input type="hidden" name="id" value={top.id} />
            <input type="hidden" name="kind" value={top.kind} />
            {top.kind === "task" && top.status !== "in_progress" && (
              <button name="do" value="start" className="btn py-1.5 text-xs">
                Start
              </button>
            )}
            <button name="do" value="done" className={`${top.kind === "task" && top.status !== "in_progress" ? "btn-secondary" : "btn"} py-1.5 text-xs`}>
              Done
            </button>
            <button name="do" value="tomorrow" className="btn-secondary py-1.5 text-xs">
              Tomorrow
            </button>
          </form>
          {more.length > 0 && (
            <div className="mt-3 border-t border-stone-100 pt-2">
              <p className="text-[11px] uppercase tracking-wide text-stone-400">Then</p>
              <ul>
                {more.slice(0, 2).map((m) => (
                  <li key={m.id}>
                    <Link href={m.href} className="flex items-baseline gap-1.5 py-1 text-sm text-stone-700 hover:underline">
                      {m.ref && <span className="shrink-0 font-mono text-xs text-stone-400">{m.ref}</span>}
                      <span className="truncate">{m.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <p className="card p-3 text-sm text-stone-500">You&apos;re all caught up. Pick something from the backlog or take a breather.</p>
      )}
    </section>
  );
}

const DAY = (iso: string, opts: Intl.DateTimeFormatOptions) => fromISO(iso).toLocaleDateString(undefined, opts);

/** Week ahead: what's not started and what's in progress that's due by Sunday, with a count per day. */
function WeekAhead({ week, today }: { week: Awaited<ReturnType<typeof getWeekAhead>>; today: string }) {
  const notStarted = week.items.filter((i) => !i.started);
  const inProgress = week.items.filter((i) => i.started);
  const max = Math.max(1, ...week.days.map((d) => d.n));
  return (
    <section>
      <SectionTitle aside={`through ${DAY(week.end, { weekday: "short", day: "numeric", month: "short" })}`}>Week ahead</SectionTitle>
      <div className="card p-3">
        <p className="text-sm text-stone-700">
          {week.items.length === 0 ? (
            "Nothing else due this week."
          ) : (
            <>
              <span className="font-medium text-stone-900">{week.items.length} due</span> · {notStarted.length} not started · {inProgress.length} in progress
            </>
          )}
        </p>
        <div className="mt-2.5 flex items-end gap-1" aria-hidden>
          {week.days.map((d) => (
            <div key={d.iso} className="flex flex-1 flex-col items-center gap-1">
              <div className="flex h-8 w-full items-end justify-center">
                <div
                  className={`w-full max-w-6 rounded-sm ${d.n ? (d.iso === today ? "bg-amber-400" : "bg-sky-400") : "bg-stone-100"}`}
                  style={{ height: d.n ? `${Math.max(20, (d.n / max) * 100)}%` : "3px" }}
                  title={`${d.n} due`}
                />
              </div>
              <span className={`text-[10px] ${d.iso === today ? "font-medium text-stone-800" : "text-stone-500"}`}>
                {d.iso === today ? "Today" : DAY(d.iso, { weekday: "narrow" })}
              </span>
            </div>
          ))}
        </div>
        {inProgress.length > 0 && <WeekList title="In progress" items={inProgress} today={today} />}
        {notStarted.length > 0 && <WeekList title="Not started" items={notStarted} today={today} />}
        {week.undated > 0 && (
          <p className="mt-2 border-t border-stone-100 pt-2 text-xs text-stone-500">
            + {week.undated} not started with no due date
          </p>
        )}
      </div>
    </section>
  );
}

function WeekList({ title, items, today }: { title: string; items: WeekItem[]; today: string }) {
  return (
    <div className="mt-3 border-t border-stone-100 pt-2">
      <p className="text-[11px] uppercase tracking-wide text-stone-400">
        {title} · {items.length}
      </p>
      <ul>
        {items.slice(0, 5).map((i) => {
          const late = i.due! < today;
          return (
            <li key={`${i.kind}${i.id}`}>
              <Link href={i.href} className="flex items-baseline gap-1.5 py-1 text-sm text-stone-700 hover:underline">
                {i.ref ? <span className="shrink-0 font-mono text-xs text-stone-400">{i.ref}</span> : <span className="shrink-0 text-xs text-stone-400">to-do</span>}
                <span className="min-w-0 flex-1 truncate">{i.title}</span>
                <span className={`shrink-0 text-xs ${late ? "text-red-600" : "text-stone-500"}`}>
                  {late ? "overdue" : i.due === today ? "today" : DAY(i.due!, { weekday: "short" })}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {items.length > 5 && <p className="text-xs text-stone-500">and {items.length - 5} more</p>}
    </div>
  );
}

const NEEDS_ICON: Record<NeedsItem["kind"], string> = { comment: "💬", assigned: "📥", "follow-up": "📞", stale: "⏳" };

function NeedsYou({ items }: { items: NeedsItem[] }) {
  return (
    <section>
      <details className="group card" open={items.length > 0 && items.length <= 4}>
        <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2.5 text-sm">
          <Chevron />
          <span className="font-medium text-stone-700">Needs you</span>
          <span className="ml-auto text-xs text-stone-500">{items.length ? `${items.length} since your last visit` : "All clear"}</span>
        </summary>
        {items.length > 0 && (
          <ul className="divide-y divide-stone-100 border-t border-stone-100">
            {items.map((i) => (
              <li key={i.key}>
                <Link href={i.href} className="flex gap-2.5 px-3 py-2 text-sm hover:bg-stone-50">
                  <span aria-hidden className="shrink-0">
                    {NEEDS_ICON[i.kind]}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-stone-800">{i.title}</span>
                    <span className="block truncate text-xs text-stone-500">{i.detail}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </details>
    </section>
  );
}

function ChatCard({ chat }: { chat: { total: number; channelCount: number; items: ChatDigestItem[] } }) {
  const mentions = chat.items.filter((i) => i.mentionsMe).length;
  return (
    <section className="card p-3">
      <div className="flex items-baseline gap-2">
        <h2 className="text-sm font-medium text-stone-700">Chat</h2>
        <span className="text-xs text-stone-500">
          {chat.total
            ? `${chat.total >= 200 ? "200+" : chat.total} unread${chat.channelCount > 1 ? ` in ${chat.channelCount} channels` : ""}${mentions ? ` · ${mentions} for you` : ""}`
            : "All caught up"}
        </span>
        <Link href="/chat" className="ml-auto text-xs text-brand hover:underline">
          Open chat →
        </Link>
      </div>
      {chat.items.length > 0 && (
        <ul className="mt-2 divide-y divide-stone-100 border-t border-stone-100">
          {chat.items.map((m) => (
            <li key={m.id}>
              <Link
                href={m.parentId ? `/chat/${m.channelId}?thread=${m.parentId}#m-${m.id}` : `/chat/${m.channelId}#m-${m.id}`}
                className={`-mx-1 flex gap-2.5 rounded px-1 py-2 text-sm hover:bg-stone-50`}
              >
                <Avatar name={m.authorName ?? "?"} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-1.5 text-xs text-stone-500">
                    <span className="font-medium text-stone-800">{m.authorName ?? "Someone"}</span>
                    {m.mentionsMe && <span className="rounded bg-amber-100 px-1 text-[10px] font-medium text-amber-800">@you</span>}
                    <span className="truncate">
                      #{m.channelName}
                      {m.parentId ? " · thread" : ""}
                    </span>
                    <span className="ml-auto shrink-0">
                      <LocalTime at={m.createdAt} as="time" />
                    </span>
                  </span>
                  <span className="block truncate text-stone-700">{m.body.replace(/\s+/g, " ")}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
