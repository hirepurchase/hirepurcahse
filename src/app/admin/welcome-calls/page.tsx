"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRightLeft, ChevronDown, History, PhoneCall, PhoneIncoming, RefreshCw, Search, ShieldAlert, Users } from "lucide-react";
import api from "@/lib/api";
import { useToast } from "@/hooks/useToast";
import { formatDate } from "@/lib/utils";
import { cn } from "@/lib/utils";
import ProtectedRoute from "@/components/shared/ProtectedRoute";
import { PERMISSIONS } from "@/lib/permissions";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthStore } from "@/store/authStore";
import CustomerContacts, { type CustomerContactsData } from "@/components/admin/CustomerContacts";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

interface Officer {
  id: string;
  name: string;
  phone: string | null;
  role: string;
  agentCount: number;
  /** False when they hold agents but no longer have the permission, or are deactivated. */
  eligible: boolean;
}
interface Agent {
  id: string;
  name: string;
  phone: string | null;
  area: string | null;
  district: string | null;
  role: string;
  isActive: boolean;
  pendingContracts: number;
}
interface Transfer { id: string; agent: string; from: string; to: string; by: string; reason: string | null; at: string }
interface DayOfficer {
  id: string;
  name: string;
  isCaller?: boolean;
  /** Today's supervisor for this caller (drawn at random each day). */
  supervisorId?: string | null;
  supervisor?: string | null;
  total: number;
  called: number;
  byKind: Record<string, number>;
}
interface BrokenPromise {
  customerUuid: string;
  name: string;
  phone: string | null;
  promisedAt: string;
  promiseDate: string;
  promisedAmount: number | null;
  promisedTo: string;
  promisedToId: string;
  promiseNotes: string | null;
  daysLate: number;
  paidSince: number;
  amountOverdue: number;
  daysOverdue: number;
  callsSince: number;
  lastCallSince: { outcome: string; at: string; by: string } | null;
  today: { officerId: string; officer: string; kind: string; called: boolean; outcome: string | null } | null;
  contacts: CustomerContactsData | null;
}
interface DayCall {
  customerUuid: string;
  customerId: string | null;
  name: string;
  phone: string | null;
  kind: string;
  reason: string | null;
  called: boolean;
  retry: boolean;
  lastCall: { outcome: string; notes: string | null; at: string; by: string; promiseToPayDate: string | null; promiseToPayAmount: number | null } | null;
  contacts?: CustomerContactsData | null;
}

const NONE = "none";
const ROLE_NAMES: Record<string, string> = {
  CUSTOMER_SERVICE: "Customer service",
  ADMIN: "Admin",
  SUPER_ADMIN: "Super admin",
  CLUSTER_AGENT: "Cluster leader",
  AGENT: "Agent",
};
const roleLabel = (role: string) => ROLE_NAMES[role] ?? role.replace(/_/g, " ").toLowerCase();
const KIND_LABEL: Record<string, string> = { RECOVERY: "Recovery", PROMISE: "Promise", FOLLOW_UP: "Follow-up", BROKEN_PROMISE: "Broken promise", REMINDER: "Reminder" };
const OUTCOME_LABEL: Record<string, string> = {
  REACHED: "Reached",
  NO_ANSWER: "No answer",
  WRONG_NUMBER: "Wrong number",
  UNREACHABLE: "Unreachable",
  PROMISE_TO_PAY: "Promised to pay",
  REFUSED: "Refused",
  CALLBACK_REQUESTED: "Asked for a call back",
};
const errorText = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;

export default function WelcomeCallsPage() {
  const { hasPermission } = usePermissions();
  // Recovery-call supervisors see today's calls; moving agents' welcome calls stays with those who manage assignments.
  const canManage = hasPermission(PERMISSIONS.MANAGE_CSO_ASSIGNMENTS);
  const [chosen, setTab] = useState<"agents" | "calls" | "promises" | null>(null);
  const tab = chosen === "agents" && !canManage ? "calls" : chosen ?? (canManage ? "agents" : "calls");
  return (
    <ProtectedRoute permissions={[PERMISSIONS.MANAGE_CSO_ASSIGNMENTS, PERMISSIONS.SUPERVISE_RECOVERY_CALLS]}>
      <div className="space-y-4 pb-10">
        <div className="flex items-center gap-3 workspace-heading workspace-heading--service">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 shadow-sm">
            <PhoneIncoming className="h-5 w-5 text-white" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-gray-900 sm:text-2xl">{canManage ? "Welcome calls" : "Recovery calls"}</h1>
            <p className="text-sm text-gray-500">
              {canManage ? "Who calls each agent’s new customers, and today’s shared recovery calls." : "Today’s recovery calls: who has them, what was logged, and moving calls between callers."}
            </p>
          </div>
        </div>
        <div className="flex gap-1 rounded-xl bg-gray-100 p-1">
          {([
            ...(canManage ? [["agents", "Agents"] as const] : []),
            ["calls", "Today’s calls"] as const,
            ["promises", "Broken promises"] as const,
          ]).map(([value, label]) => (
            <button
              key={value}
              onClick={() => setTab(value)}
              className={cn(
                "flex-1 rounded-lg px-3 py-2 text-sm font-medium",
                tab === value ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === "agents" ? <AgentsTab /> : tab === "calls" ? <TodaysCallsTab /> : <BrokenPromisesTab />}
      </div>
    </ProtectedRoute>
  );
}

// ─── Agents: who makes each agent's welcome calls, and moving them ──────────

function AgentsTab() {
  const { toast } = useToast();
  const [officers, setOfficers] = useState<Officer[]>([]);
  const [unassigned, setUnassigned] = useState(0);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [agents, setAgents] = useState<Record<string, Agent[]>>({});
  const [loadingAgents, setLoadingAgents] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [moveAll, setMoveAll] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [toId, setToId] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<Transfer[]>([]);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get("/welcome-calls/officers");
      setOfficers(data.officers ?? []);
      setUnassigned(data.unassignedCount ?? 0);
    } catch (err) {
      toast({ title: "Could not load", description: errorText(err, "Failed to load the welcome-call people"), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const openOfficer = async (id: string) => {
    setSelected(new Set());
    if (open === id) {
      setOpen(null);
      return;
    }
    setOpen(id);
    if (agents[id]) return;
    setLoadingAgents(id);
    try {
      const { data } = await api.get(`/welcome-calls/officers/${id}/agents`);
      setAgents((m) => ({ ...m, [id]: data.agents ?? [] }));
    } catch (err) {
      toast({ title: "Could not load", description: errorText(err, "Failed to load agents"), variant: "destructive" });
    } finally {
      setLoadingAgents(null);
    }
  };

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const source = open;
  const sourceAgents = source ? agents[source] ?? [] : [];
  const allSelected = sourceAgents.length > 0 && sourceAgents.every((a) => selected.has(a.id));
  const sourceName = source === NONE ? "Not assigned" : officers.find((o) => o.id === source)?.name ?? "";
  const moving = moveAll ? sourceAgents.length : selected.size;
  const recipients = useMemo(() => officers.filter((o) => o.eligible && o.id !== source), [officers, source]);

  const startMove = (all: boolean) => {
    setMoveAll(all);
    setToId("");
    setReason("");
    setDialog(true);
  };

  const move = async () => {
    if (!source) return;
    setBusy(true);
    try {
      const { data } = await api.post("/welcome-calls/transfer", {
        fromOfficerId: source === NONE ? null : source,
        ...(moveAll ? { all: true } : { agentIds: [...selected] }),
        toOfficerId: toId,
        reason: reason.trim() || undefined,
      });
      toast({ title: "Agents moved", description: data.message });
      setDialog(false);
      setSelected(new Set());
      setAgents({});
      setOpen(null);
      await load();
    } catch (err) {
      toast({ title: "Not moved", description: errorText(err, "Failed to move agents"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const openHistory = async () => {
    setHistoryOpen(true);
    try {
      const { data } = await api.get("/welcome-calls/history");
      setHistory(data.transfers ?? []);
    } catch {
      setHistory([]);
    }
  };

  if (loading) return <p role="status" className="py-10 text-center text-sm text-gray-400 workspace-status">Loading…</p>;

  const rows: Array<Officer | { id: typeof NONE; name: string; agentCount: number; role: string; phone: null; eligible: true }> = [
    ...officers,
    ...(unassigned > 0 ? [{ id: NONE, name: "Not assigned", agentCount: unassigned, role: "", phone: null, eligible: true as const }] : []),
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-gray-600">
          Give people the <strong>Welcome / activation calls</strong> permission on the Users page, then move agents to them here.
        </p>
        <Button variant="outline" size="sm" onClick={openHistory}>
          <History className="mr-2 h-4 w-4" /> History
        </Button>
      </div>

      {selected.size > 0 && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 p-3">
          <p className="text-sm text-indigo-900">
            <strong>{selected.size}</strong> agent{selected.size === 1 ? "" : "s"} selected from {sourceName}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setSelected(new Set())}>Clear</Button>
            <Button size="sm" onClick={() => startMove(false)}>
              <ArrowRightLeft className="mr-1.5 h-4 w-4" /> Move
            </Button>
          </div>
        </div>
      )}

      <ul className="space-y-2">
        {rows.map((o) => (
          <li key={o.id} className="overflow-hidden rounded-xl border border-gray-200 bg-white">
            <button className="flex w-full items-center gap-3 p-4 text-left" onClick={() => openOfficer(o.id)} aria-expanded={open === o.id}>
              <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full", o.id === NONE ? "bg-amber-50 text-amber-700" : "bg-indigo-50 text-indigo-700")}>
                <Users className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-gray-900">{o.name}</p>
                <p className="text-xs text-gray-500">
                  {o.id === NONE ? "Agents nobody makes welcome calls for" : roleLabel(o.role)}
                  {!o.eligible && <span className="ml-1 font-semibold text-red-700">· no longer has the permission</span>}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-lg font-bold text-indigo-700">{o.agentCount}</p>
                <p className="text-[11px] text-gray-400">agent{o.agentCount === 1 ? "" : "s"}</p>
              </div>
              <ChevronDown className={cn("h-4 w-4 shrink-0 text-gray-400 transition-transform", open === o.id && "rotate-180")} />
            </button>

            {open === o.id && (
              <div className="border-t border-gray-100 p-3">
                {loadingAgents === o.id ? (
                  <p role="status" className="py-4 text-center text-xs text-gray-400 workspace-status">Loading agents…</p>
                ) : sourceAgents.length === 0 ? (
                  <p className="py-4 text-center text-xs text-gray-400 workspace-empty-message">No agents</p>
                ) : (
                  <>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-sm text-gray-700">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-gray-300"
                          checked={allSelected}
                          onChange={() => setSelected(allSelected ? new Set() : new Set(sourceAgents.map((a) => a.id)))}
                        />
                        Select all ({sourceAgents.length})
                      </label>
                      <Button variant="outline" size="sm" onClick={() => startMove(true)}>
                        <ArrowRightLeft className="mr-1.5 h-4 w-4" /> Move all {sourceAgents.length}
                      </Button>
                    </div>
                    <div className="space-y-1.5">
                      {sourceAgents.map((a) => (
                        <label key={a.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-gray-100 px-3 py-2 hover:bg-gray-50">
                          <input type="checkbox" className="h-4 w-4 shrink-0 rounded border-gray-300" checked={selected.has(a.id)} onChange={() => toggle(a.id)} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm text-gray-900">
                              {a.name}
                              {!a.isActive && <span className="ml-1 text-xs text-gray-400">(deactivated)</span>}
                            </span>
                            <span className="block truncate text-xs text-gray-500">
                              {[roleLabel(a.role), [a.area, a.district].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}
                            </span>
                          </span>
                          {a.pendingContracts > 0 && (
                            <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                              {a.pendingContracts} awaiting call
                            </span>
                          )}
                        </label>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>

      <Dialog open={dialog} onOpenChange={setDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Move {moving} agent{moving === 1 ? "" : "s"} from {sourceName}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Move to</Label>
              <SearchableSelect
                className="mt-1.5"
                options={recipients.map((r) => ({ value: r.id, label: r.name, sublabel: `${roleLabel(r.role)} · ${r.agentCount} agent${r.agentCount === 1 ? "" : "s"}` }))}
                value={toId}
                onChange={setToId}
                placeholder="Choose who will make the welcome calls"
                searchPlaceholder="Search people…"
                emptyText="Nobody else has the welcome-calls permission yet"
              />
            </div>
            <div>
              <Label htmlFor="move-reason">Reason (optional)</Label>
              <Textarea id="move-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1.5" placeholder="e.g. Moving welcome calls off customer service" />
            </div>
            <p className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600">
              The new person calls these agents’ new customers and approves their contracts from now on, including contracts already waiting. The move is recorded.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(false)}>Cancel</Button>
            <Button onClick={move} disabled={busy || !toId}>{busy ? "Moving…" : "Move"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader><DialogTitle>Moves</DialogTitle></DialogHeader>
          {history.length === 0 ? (
            <p className="py-10 text-center text-sm text-gray-500 workspace-empty-message">No agents have been moved yet.</p>
          ) : (
            <div className="space-y-2">
              {history.map((t) => (
                <div key={t.id} className="rounded-lg border border-gray-100 p-3">
                  <p className="text-sm text-gray-900">{t.agent}</p>
                  <p className="mt-0.5 text-xs text-gray-600">
                    {t.from} → <strong>{t.to}</strong>
                  </p>
                  <p className="mt-0.5 text-xs text-gray-400">
                    {formatDate(t.at)} by {t.by}
                    {t.reason ? ` · ${t.reason}` : ""}
                  </p>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─── Today's shared recovery and reminder calls ─────────────────────────────

function TodaysCallsTab() {
  const { toast } = useToast();
  const [day, setDay] = useState<string | null>(null);
  const [officers, setOfficers] = useState<DayOfficer[] | null>(null);
  const [working, setWorking] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const me = useAuthStore((st) => st.user?.id ?? null);

  const apply = (data: { day: string | null; officers: DayOfficer[] }) => {
    setDay(data.day);
    setOfficers(data.officers ?? []);
    setWorking(new Set((data.officers ?? []).map((o) => o.id)));
  };

  useEffect(() => {
    let live = true;
    api
      .get("/welcome-calls/allocations/today")
      .then(({ data }) => live && apply(data))
      .catch((err) => live && toast({ title: "Could not load", description: errorText(err, "Failed to load today’s calls"), variant: "destructive" }));
    return () => {
      live = false;
    };
  }, [toast]);

  const reshare = async () => {
    setBusy(true);
    try {
      const { data } = await api.post("/welcome-calls/allocations/reshare", { officerIds: [...working] });
      apply(data.summary);
      toast({ title: "Calls reshared", description: `${data.moved} call${data.moved === 1 ? "" : "s"} moved to the officers who are in.` });
    } catch (err) {
      toast({ title: "Not reshared", description: errorText(err, "Failed to reshare calls"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  if (!officers) return <p role="status" className="py-10 text-center text-sm text-gray-400 workspace-status">Loading…</p>;
  const total = officers.reduce((s, o) => s + o.total, 0);
  const called = officers.reduce((s, o) => s + o.called, 0);
  const absent = officers.filter((o) => !working.has(o.id));
  // The callers you supervise today come first.
  const ordered = [...officers].sort((a, b) => Number(b.supervisorId === me) - Number(a.supervisorId === me));
  const mineCount = officers.filter((o) => o.supervisorId === me).length;

  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600">
        Every morning at 08:20 the customers who need a call — behind on payments, promised to pay, or with a weekly or monthly payment due today or tomorrow — are shared out at random and evenly among customer service and anyone given recovery calls.
        Promises and follow-ups go back to the officer who arranged them; promises not kept come back as follow-ups. Each caller also gets a supervisor for the day, drawn at random.
        Open a caller to see their calls and what was logged, or to move calls to someone else.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-gray-200 bg-white px-4 py-3">
          <p className="text-xs text-gray-500">Calls {day ? `for ${formatDate(day)}` : ""}</p>
          <p className="mt-1 text-lg font-bold text-gray-900">{total}</p>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white px-4 py-3">
          <p className="text-xs text-gray-500">Called so far</p>
          <p className="mt-1 text-lg font-bold text-emerald-700">{called}</p>
        </div>
      </div>

      {mineCount > 0 && (
        <p className="rounded-lg bg-indigo-50 px-3 py-2 text-sm text-indigo-900">
          You supervise {mineCount} caller{mineCount === 1 ? "" : "s"} today — they’re at the top. Follow up their calls, and send broken promises back from the Broken promises tab.
        </p>
      )}
      {officers.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-300 py-10 text-center text-sm text-gray-500">No one is set to make recovery calls.</p>
      ) : (
        <ul className="space-y-2">
          {ordered.map((o) => (
            <li key={o.id} className={cn("rounded-xl border bg-white p-4", o.supervisorId === me ? "border-indigo-300" : "border-gray-200")}>
              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  aria-label={`${o.name} is working today`}
                  className="h-4 w-4 rounded border-gray-300"
                  checked={working.has(o.id)}
                  onChange={() =>
                    setWorking((s) => {
                      const next = new Set(s);
                      if (next.has(o.id)) next.delete(o.id);
                      else next.add(o.id);
                      return next;
                    })
                  }
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-gray-900">{o.name}</p>
                  <p className="text-xs text-gray-500">
                    {Object.entries(o.byKind).map(([k, n]) => `${n} ${KIND_LABEL[k] ?? k}`.toLowerCase()).join(" · ") || "No calls"}
                  </p>
                  {o.supervisor && (
                    <p className="text-[11px] text-gray-400">
                      Supervised today by {o.supervisorId === me ? <span className="font-semibold text-indigo-700">you</span> : o.supervisor}
                    </p>
                  )}
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-bold text-gray-900">
                    {o.called}/{o.total}
                  </p>
                  <p className="text-[11px] text-gray-400">called</p>
                </div>
                <button
                  type="button"
                  aria-expanded={openId === o.id}
                  aria-label={`${openId === o.id ? "Hide" : "Show"} ${o.name}’s calls`}
                  onClick={() => setOpenId(openId === o.id ? null : o.id)}
                  className="shrink-0 rounded-lg p-1.5 text-gray-500 hover:bg-gray-100"
                >
                  <ChevronDown className={cn("h-4 w-4 transition-transform", openId === o.id && "rotate-180")} />
                </button>
              </div>
              {o.total > 0 && (
                <div className="mt-2 h-1.5 w-full rounded-full bg-gray-100">
                  <div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${Math.min(100, (o.called / o.total) * 100)}%` }} />
                </div>
              )}
              {openId === o.id && (
                <CallerCalls
                  officer={o}
                  callers={officers.filter((c) => c.isCaller !== false && c.id !== o.id)}
                  onMoved={(data) => {
                    setDay(data.day);
                    setOfficers(data.officers ?? []);
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}

      {officers.length > 0 && (
        <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <p className="flex items-start gap-2 text-sm text-amber-900">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            {absent.length
              ? `Untick anyone who is out, then reshare: ${absent.map((o) => o.name).join(", ")}’s calls not yet made will go to the officers who are in.`
              : "Someone out today? Untick them and reshare — their calls not yet made go to the officers who are in."}
          </p>
          <Button size="sm" variant="outline" disabled={busy || absent.length === 0 || working.size === 0} onClick={reshare}>
            <RefreshCw className={cn("mr-1.5 h-4 w-4", busy && "animate-spin")} /> Reshare among those who are in
          </Button>
        </div>
      )}
      <p className="flex items-center gap-1.5 text-xs text-gray-400">
        <PhoneCall className="h-3.5 w-3.5" /> Officers see their own share in their Call Queue.
      </p>
    </div>
  );
}

// ─── One caller's calls: what was logged, and moving calls to another caller ─

const SHOW_STEP = 100;
type CallFilter = "open" | "retry" | "called" | "all";

function CallerCalls({ officer, callers, onMoved }: { officer: DayOfficer; callers: DayOfficer[]; onMoved: (data: { day: string | null; officers: DayOfficer[] }) => void }) {
  const { toast } = useToast();
  const [calls, setCalls] = useState<DayCall[] | null>(null);
  const [filter, setFilter] = useState<CallFilter>("open");
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(SHOW_STEP);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [toId, setToId] = useState("");
  const [count, setCount] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setCalls(null);
    api
      .get(`/welcome-calls/allocations/officer/${officer.id}`)
      .then(({ data }) => setCalls(data.calls ?? []))
      .catch((err) => {
        setCalls([]);
        toast({ title: "Could not load", description: errorText(err, "Failed to load the calls"), variant: "destructive" });
      });
  }, [officer.id, toast]);
  useEffect(() => load(), [load]);

  const all = calls ?? [];
  const counts = {
    open: all.filter((c) => !c.called).length,
    retry: all.filter((c) => c.retry).length,
    called: all.filter((c) => c.called && !c.retry).length,
    all: all.length,
  };
  const q = search.trim().toLowerCase();
  const list = all
    .filter((c) => (filter === "all" ? true : filter === "open" ? !c.called : filter === "retry" ? c.retry : c.called && !c.retry))
    .filter((c) => !q || c.name.toLowerCase().includes(q) || (c.phone ?? "").includes(q));
  // A call that was answered stays with whoever made it.
  const movable = (c: DayCall) => !c.called || c.retry;
  const toName = callers.find((c) => c.id === toId)?.name ?? "";

  const move = async (body: { customerUuids?: string[]; count?: number }) => {
    setBusy(true);
    try {
      const { data } = await api.post("/welcome-calls/allocations/move", { fromOfficerId: officer.id, toOfficerId: toId, ...body });
      toast({ title: "Calls moved", description: `${data.moved} call${data.moved === 1 ? "" : "s"} moved to ${toName}.` });
      setSelected(new Set());
      setCount("");
      onMoved(data.summary);
      load();
    } catch (err) {
      toast({ title: "Not moved", description: errorText(err, "Failed to move the calls"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const countNumber = Math.floor(Number(count));
  return (
    <div className="mt-3 space-y-3 border-t border-gray-100 pt-3">
      {callers.length > 0 ? (
        <div className="space-y-2 rounded-lg bg-gray-50 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Label htmlFor={`move-to-${officer.id}`} className="text-xs text-gray-600">Move to</Label>
            <select
              id={`move-to-${officer.id}`}
              value={toId}
              onChange={(e) => setToId(e.target.value)}
              className="h-8 rounded-md border border-gray-300 bg-white px-2 text-sm"
            >
              <option value="">Choose a caller…</option>
              {callers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.total - c.called} to call)
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" disabled={busy || !toId || selected.size === 0} onClick={() => move({ customerUuids: [...selected] })}>
              <ArrowRightLeft className="mr-1.5 h-4 w-4" /> Move {selected.size || ""} chosen
            </Button>
            <span className="text-xs text-gray-400">or</span>
            <input
              type="number"
              min={1}
              inputMode="numeric"
              aria-label="How many calls to move"
              placeholder="How many"
              value={count}
              onChange={(e) => setCount(e.target.value)}
              className="h-8 w-24 rounded-md border border-gray-300 bg-white px-2 text-sm"
            />
            <Button size="sm" variant="outline" disabled={busy || !toId || !(countNumber >= 1)} onClick={() => move({ count: countNumber })}>
              Move that many not yet made
            </Button>
          </div>
          <p className="text-xs text-gray-500">
            A number takes calls from all through the list, so both keep a mix of urgent and routine ones, and leaves promises and follow-ups with whoever arranged them. Answered calls never move.
          </p>
        </div>
      ) : (
        <p className="rounded-lg bg-gray-50 p-3 text-xs text-gray-500">No other caller to move calls to. Give someone recovery calls on the Users page first.</p>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {([
          ["open", "Not called"],
          ["retry", "Didn’t get through"],
          ["called", "Called"],
          ["all", "All"],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => {
              setFilter(value);
              setShown(SHOW_STEP);
            }}
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs font-medium",
              filter === value ? "border-indigo-600 bg-indigo-600 text-white" : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50",
            )}
          >
            {label} {calls ? counts[value] : ""}
          </button>
        ))}
        <div className="relative ml-auto">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            aria-label="Search by name or phone"
            placeholder="Name or phone"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setShown(SHOW_STEP);
            }}
            className="h-8 w-40 rounded-md border border-gray-300 bg-white pl-7 pr-2 text-sm"
          />
        </div>
      </div>

      {!calls ? (
        <p role="status" className="py-4 text-center text-sm text-gray-400">Loading…</p>
      ) : list.length === 0 ? (
        <p className="py-4 text-center text-sm text-gray-400">No calls here.</p>
      ) : (
        <>
          {list.some(movable) && (
            <label className="flex items-center gap-2 text-xs text-gray-600">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-gray-300"
                checked={list.slice(0, shown).filter(movable).every((c) => selected.has(c.customerUuid))}
                onChange={(e) =>
                  setSelected((s) => {
                    const next = new Set(s);
                    for (const c of list.slice(0, shown).filter(movable)) {
                      if (e.target.checked) next.add(c.customerUuid);
                      else next.delete(c.customerUuid);
                    }
                    return next;
                  })
                }
              />
              Choose all shown
            </label>
          )}
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-100">
            {list.slice(0, shown).map((c) => (
              <li key={c.customerUuid} className="flex items-start gap-2 px-3 py-2">
                <input
                  type="checkbox"
                  aria-label={`Choose ${c.name}`}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300"
                  disabled={!movable(c)}
                  checked={selected.has(c.customerUuid)}
                  onChange={() =>
                    setSelected((s) => {
                      const next = new Set(s);
                      if (next.has(c.customerUuid)) next.delete(c.customerUuid);
                      else next.add(c.customerUuid);
                      return next;
                    })
                  }
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-gray-900">
                    {c.name} <span className="font-normal text-gray-500">{c.phone ?? ""}</span>
                  </p>
                  <p className="text-xs text-gray-500">
                    {KIND_LABEL[c.kind] ?? c.kind}
                    {c.reason ? ` · ${c.reason}` : ""}
                  </p>
                  {c.lastCall ? (
                    <p className={cn("mt-0.5 text-xs", c.retry ? "text-amber-700" : "text-emerald-700")}>
                      {OUTCOME_LABEL[c.lastCall.outcome] ?? c.lastCall.outcome} · {c.lastCall.by} at{" "}
                      {new Date(c.lastCall.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      {c.lastCall.promiseToPayDate
                        ? ` · promised ${c.lastCall.promiseToPayAmount ? `GHS ${c.lastCall.promiseToPayAmount.toFixed(2)} ` : ""}by ${formatDate(c.lastCall.promiseToPayDate)}`
                        : ""}
                      {c.lastCall.notes ? <span className="block text-gray-600">“{c.lastCall.notes}”</span> : null}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-xs text-gray-400">Not called yet</p>
                  )}
                  <CustomerContacts contacts={c.contacts} className="mt-1" />
                </div>
              </li>
            ))}
          </ul>
          {list.length > shown && (
            <Button size="sm" variant="ghost" onClick={() => setShown(shown + SHOW_STEP)}>
              Show more ({list.length - shown} left)
            </Button>
          )}
        </>
      )}
    </div>
  );
}

// ─── Broken promises: promised to pay, not kept, still behind ───────────────

function BrokenPromisesTab() {
  const { toast } = useToast();
  const [grace, setGrace] = useState(2);
  const [data, setData] = useState<{ promises: BrokenPromise[]; myCallerIds: string[] } | null>(null);
  const [callers, setCallers] = useState<DayOfficer[]>([]);
  const [mineOnly, setMineOnly] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [toId, setToId] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setData(null);
    setSelected(new Set());
    Promise.all([api.get("/welcome-calls/broken-promises", { params: { graceDays: grace } }), api.get("/welcome-calls/allocations/today")])
      .then(([bp, today]) => {
        setData({ promises: bp.data.promises ?? [], myCallerIds: bp.data.myCallerIds ?? [] });
        setCallers((today.data.officers ?? []).filter((o: DayOfficer) => o.isCaller !== false));
      })
      .catch((err) => {
        setData({ promises: [], myCallerIds: [] });
        toast({ title: "Could not load", description: errorText(err, "Failed to load broken promises"), variant: "destructive" });
      });
  }, [grace, toast]);
  useEffect(() => load(), [load]);

  if (!data) return <p role="status" className="py-10 text-center text-sm text-gray-400 workspace-status">Loading…</p>;
  const mine = new Set(data.myCallerIds);
  // Yours: promises taken by, or customers now with, a caller you supervise today.
  const isMine = (b: BrokenPromise) => mine.has(b.promisedToId) || (!!b.today && mine.has(b.today.officerId));
  const hasMine = mine.size > 0;
  const list = hasMine && mineOnly ? data.promises.filter(isMine) : data.promises;
  // A customer already reached today stays with whoever reached them.
  const sendable = (b: BrokenPromise) => !b.today?.called || b.today.outcome === "NO_ANSWER" || b.today.outcome === "UNREACHABLE";
  const toName = callers.find((c) => c.id === toId)?.name ?? "";

  const send = async () => {
    setBusy(true);
    try {
      const { data: r } = await api.post("/welcome-calls/broken-promises/assign", { customerUuids: [...selected], toOfficerId: toId, graceDays: grace });
      const skipped = (r.skipped ?? []).length;
      toast({
        title: "Sent for follow-up",
        description: `${r.assigned} customer${r.assigned === 1 ? "" : "s"} put at the top of ${toName}’s calls today.${skipped ? ` ${skipped} skipped (already reached today, or paid).` : ""}`,
      });
      load();
    } catch (err) {
      toast({ title: "Not sent", description: errorText(err, "Failed to send the follow-ups"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600">
        Customers whose latest promise to pay fell due at least {grace} day{grace === 1 ? "" : "s"} ago, who have paid less than they promised since, and are still behind.
        Each morning they go out with the shared calls as follow-ups; send any of them to a caller now and they go to the top of that caller’s list today.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor="bp-grace" className="text-xs text-gray-600">Days after the promised date</Label>
        <select id="bp-grace" value={grace} onChange={(e) => setGrace(Number(e.target.value))} className="h-8 rounded-md border border-gray-300 bg-white px-2 text-sm">
          {[1, 2, 3, 5, 7].map((d) => (
            <option key={d} value={d}>
              {d} day{d === 1 ? "" : "s"}
            </option>
          ))}
        </select>
        {hasMine && (
          <div className="ml-auto flex gap-1 rounded-lg bg-gray-100 p-0.5">
            {([
              [true, "Your callers"],
              [false, "Everyone"],
            ] as const).map(([v, label]) => (
              <button
                key={label}
                type="button"
                onClick={() => setMineOnly(v)}
                className={cn("rounded-md px-2.5 py-1 text-xs font-medium", mineOnly === v ? "bg-white text-gray-900 shadow-sm" : "text-gray-500")}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-gray-50 p-3">
        <Label htmlFor="bp-to" className="text-xs text-gray-600">Send to</Label>
        <select id="bp-to" value={toId} onChange={(e) => setToId(e.target.value)} className="h-8 rounded-md border border-gray-300 bg-white px-2 text-sm">
          <option value="">Choose a caller…</option>
          {callers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.total - c.called} to call)
            </option>
          ))}
        </select>
        <Button size="sm" disabled={busy || !toId || selected.size === 0} onClick={send}>
          <PhoneCall className="mr-1.5 h-4 w-4" /> Send {selected.size || ""} for a follow-up call
        </Button>
      </div>

      {list.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-300 py-10 text-center text-sm text-gray-500">
          {hasMine && mineOnly ? "No broken promises among your callers’ customers." : "No broken promises."}
        </p>
      ) : (
        <>
          <label className="flex items-center gap-2 text-xs text-gray-600">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-gray-300"
              checked={list.filter(sendable).length > 0 && list.filter(sendable).every((b) => selected.has(b.customerUuid))}
              onChange={(e) =>
                setSelected(() => (e.target.checked ? new Set(list.filter(sendable).map((b) => b.customerUuid)) : new Set()))
              }
            />
            Choose all {list.filter(sendable).length}
          </label>
          <ul className="space-y-2">
            {list.map((b) => (
              <li key={b.customerUuid} className="flex items-start gap-3 rounded-xl border border-gray-200 bg-white p-3">
                <input
                  type="checkbox"
                  aria-label={`Choose ${b.name}`}
                  className="mt-1 h-4 w-4 rounded border-gray-300"
                  disabled={!sendable(b)}
                  checked={selected.has(b.customerUuid)}
                  onChange={() =>
                    setSelected((st) => {
                      const next = new Set(st);
                      if (next.has(b.customerUuid)) next.delete(b.customerUuid);
                      else next.add(b.customerUuid);
                      return next;
                    })
                  }
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-semibold text-gray-900">
                      {b.name} <span className="font-normal text-gray-500">{b.phone ?? ""}</span>
                    </p>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                      {b.daysLate} day{b.daysLate === 1 ? "" : "s"} late
                    </span>
                  </div>
                  <p className="text-xs text-gray-700">
                    Promised {b.promisedAmount ? `GHS ${b.promisedAmount.toFixed(2)}` : "to pay"} by {formatDate(b.promiseDate)} · told {b.promisedTo} on {formatDate(b.promisedAt)}
                  </p>
                  <p className="text-xs text-gray-500">
                    {b.paidSince > 0 ? `GHS ${b.paidSince.toFixed(2)} paid since` : "Nothing paid since"} · GHS {b.amountOverdue.toFixed(2)} overdue ({b.daysOverdue} days)
                  </p>
                  {b.promiseNotes && <p className="text-xs text-gray-600">“{b.promiseNotes}”</p>}
                  <p className={cn("text-xs", b.lastCallSince ? "text-gray-600" : "text-red-700")}>
                    {b.lastCallSince
                      ? `${b.callsSince} call${b.callsSince === 1 ? "" : "s"} since · last: ${OUTCOME_LABEL[b.lastCallSince.outcome] ?? b.lastCallSince.outcome} by ${b.lastCallSince.by}, ${formatDate(b.lastCallSince.at)}`
                      : "No call since the promise"}
                  </p>
                  <p className="text-xs text-gray-500">
                    {b.today
                      ? `Today with ${b.today.officer} (${KIND_LABEL[b.today.kind] ?? b.today.kind}${b.today.called ? ` · called: ${OUTCOME_LABEL[b.today.outcome ?? ""] ?? b.today.outcome}` : " · not called yet"})`
                      : "Not on today’s calls"}
                  </p>
                  <CustomerContacts contacts={b.contacts} className="pt-0.5" />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
