"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { moveTask } from "@/actions/tasks";
import type { TaskCard } from "@/lib/tasks-query";
import { WaitingChip } from "./waiting-chip";
import { PRIORITIES } from "@/lib/constants";
import { positionBetween } from "@/lib/position";
import { Avatar } from "./avatar";
import { BlockedChip, DueDate, Hours, PriorityText, SubtaskCount } from "./task-bits";
import { isClosed } from "@/lib/constants";

type Status = { value: string; label: string; dot: string };
/** One board per value of `field`, in the order given; tasks with no value go in a last board. */
export type BoardGroups = { field: string; values: string[] };
export type BoardOrder = "priority" | "manual";

// higher = more urgent (PRIORITIES runs from "none" up to "urgent")
const priorityRank = new Map(PRIORITIES.map((p, i) => [p.value as string, i]));
const NONE = "";

export function Kanban({
  tasks,
  statuses,
  groups,
  order = "manual",
  showVersion = true,
  noneLabel,
}: {
  tasks: TaskCard[];
  statuses: Status[];
  groups?: BoardGroups;
  order?: BoardOrder;
  showVersion?: boolean;
  // heading of the board for tasks with no value (default "No <field>")
  noneLabel?: string;
}) {
  // Local copy so cards move instantly; re-synced whenever the server sends new data.
  const [source, setSource] = useState(tasks);
  const [items, setItems] = useState(tasks);
  if (source !== tasks) {
    setSource(tasks);
    setItems(tasks);
  }
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // "@stage" groups by the task's release stage (gate); anything else is a project field
  const groupOf = (t: TaskCard) =>
    !groups ? NONE : groups.field === "@stage" ? t.stage || NONE : (t.properties[groups.field] ?? NONE);
  // priority order: Urgent (P0) first, then by position; manual order: by position only
  const cmp = (a: TaskCard, b: TaskCard) =>
    (order === "priority" ? (priorityRank.get(b.priority) ?? 0) - (priorityRank.get(a.priority) ?? 0) : 0) ||
    a.position - b.position;
  const columnOf = (group: string, status: string) =>
    items.filter((t) => t.status === status && groupOf(t) === group).sort(cmp);

  function drop(group: string, status: string, beforeId: string | null) {
    const id = dragId;
    setDragId(null);
    setOver(null);
    if (!id) return;
    const moving = items.find((t) => t.id === id);
    if (!moving) return;
    // manual order: place where dropped; priority order: the card finds its own spot, last among equals
    const list = columnOf(group, status).filter((t) => t.id !== id);
    let position: number;
    if (order === "manual") {
      const idx = beforeId ? list.findIndex((t) => t.id === beforeId) : list.length;
      position = positionBetween(list[idx - 1]?.position, list[idx]?.position);
    } else {
      const last = Math.max(0, ...list.map((t) => t.position));
      position = positionBetween(last, undefined);
    }
    const groupChange = groups && group !== groupOf(moving) ? { field: groups.field, value: group } : undefined;
    // going stale needs a reason
    let staleReason: string | undefined;
    if (status === "stale" && moving.status !== "stale") {
      staleReason = window.prompt(`Why is ${moving.projectKey}-${moving.number} no longer relevant?`)?.trim();
      if (!staleReason) return;
    }
    setItems((all) =>
      all.map((t) =>
        t.id === id
          ? {
              ...t,
              status,
              position,
              stage: groupChange?.field === "@stage" ? group : t.stage,
              properties:
                groupChange && groupChange.field !== "@stage" ? withValue(t.properties, groupChange.field, group) : t.properties,
            }
          : t,
      ),
    );
    startTransition(async () => {
      const r = await moveTask(id, status, position, groupChange, staleReason);
      if (r?.error) {
        // not allowed (e.g. completing a task with open sub-tasks): put the card back
        setItems((all) => all.map((t) => (t.id === id ? moving : t)));
        window.alert(r.error);
      }
    });
  }

  const board = (group: string) => (
    <div className="flex gap-4 overflow-x-auto pb-4">
      {statuses.map((s) => {
        const key = `${group}\u0000${s.value}`;
        const column = columnOf(group, s.value);
        return (
          <section
            key={s.value}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(key);
            }}
            onDragLeave={() => setOver((c) => (c === key ? null : c))}
            onDrop={(e) => {
              e.preventDefault();
              drop(group, s.value, null);
            }}
            className={`flex w-72 shrink-0 flex-col rounded-lg p-2 ${over === key ? "bg-stone-200/80" : "bg-stone-100"}`}
          >
            <header className="mb-2 flex items-center gap-2 px-1 text-sm font-medium text-stone-700">
              <span className={`h-2 w-2 rounded-full ${s.dot}`} />
              {s.label}
              <span className="text-stone-400">{column.length}</span>
            </header>
            <div className="flex min-h-16 flex-col gap-2">
              {column.map((t) => (
                <article
                  key={t.id}
                  draggable
                  onDragStart={() => setDragId(t.id)}
                  onDragEnd={() => setDragId(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    drop(group, s.value, t.id);
                  }}
                  className={`card cursor-grab p-3 shadow-sm active:cursor-grabbing ${dragId === t.id ? "opacity-40" : ""}`}
                >
                  <Link href={`/tasks/${t.id}`} className={`block text-sm leading-snug hover:underline ${t.status === "stale" ? "text-stone-400 line-through" : ""}`}>
                    {t.title}
                  </Link>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span
                      className="font-mono text-[11px] text-stone-400"
                      title={t.aliases.length ? `Formerly ${t.aliases.join(", ")}` : undefined}
                    >
                      {t.projectKey}-{t.number}
                    </span>
                    <PriorityText priority={t.priority} />
                    {t.properties.Effort && (
                      <span className="text-[11px] text-stone-500" title="Effort">
                        {t.properties.Effort.split(" ")[0]}
                      </span>
                    )}
                    {showVersion && t.version && (
                      <span className="rounded bg-stone-100 px-1 text-[11px] text-stone-500" title="Version">
                        v{t.version}
                      </span>
                    )}
                    <SubtaskCount total={t.subtaskCount} open={t.subtaskOpen} />
                    <Hours value={t.estimateHours} />
                    <DueDate date={t.dueDate} done={isClosed(t.status)} />
                    <BlockedChip status={t.status} count={t.blockingCount} reason={t.blockedReason} />
                    {!isClosed(t.status) && <WaitingChip name={t.waitingOnName} reason={t.waitingFor} since={t.waitingSince} />}
                    <span className="ml-auto">
                      <Avatar name={t.assigneeName} />
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );

  if (!groups) return board(NONE);

  // the field's choices in order, then any other values found on tasks, then tasks with none
  const extra = [...new Set(items.map(groupOf))].filter((v) => v !== NONE && !groups.values.includes(v)).sort();
  const all = [...groups.values, ...extra, NONE];
  return (
    <div className="space-y-3">
      {all.map((g) => {
        const count = items.filter((t) => groupOf(t) === g).length;
        if (g === NONE && count === 0) return null;
        const open = items.filter((t) => groupOf(t) === g && !isClosed(t.status)).length;
        return (
          <details
            key={g || "none"}
            open={count > 0}
            className="rounded-lg border border-stone-200"
            onDragOver={(e) => {
              // dragging over a closed board opens it so the card can be dropped
              const el = e.currentTarget;
              if (!el.open && dragId) el.open = true;
            }}
          >
            <summary className="cursor-pointer select-none px-3 py-2 text-sm font-medium text-stone-800">
              {g || noneLabel || `No ${groups.field}`}
              <span className="ml-2 font-normal text-stone-400">
                {open} open{count !== open ? ` · ${count - open} done` : ""}
              </span>
            </summary>
            <div className="px-2 pt-1">{board(g)}</div>
          </details>
        );
      })}
    </div>
  );
}

function withValue(props: Record<string, string>, field: string, value: string) {
  const next = { ...props };
  if (value) next[field] = value;
  else delete next[field];
  return next;
}
