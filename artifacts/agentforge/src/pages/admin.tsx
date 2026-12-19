import { useEffect, useMemo, useState } from "react";
import { useGetMe } from "@workspace/api-client-react";
import {
  Shield,
  Users as UsersIcon,
  Gift,
  Activity,
  BarChart3,
  Search,
  Trash2,
  Ban,
  CheckCircle2,
  Crown,
  Plus,
  Copy,
  Check,
  RefreshCw,
  ScrollText,
} from "lucide-react";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Redirect } from "wouter";
import { StatusPill, triggerText } from "@/components/run/StatusPill";
import { useServerStatus } from "@/lib/server-status";

interface AdminUser {
  id: string;
  email: string | null;
  name: string | null;
  tier: "free" | "pro";
  role: "user" | "admin";
  proExpiresAt: string | null;
  bannedAt: string | null;
  features: Record<string, boolean>;
  createdAt: string;
  agentCount: number;
  workflowCount: number;
  runCount: number;
  lastRunAt: string | null;
}

interface AdminInvite {
  code: string;
  createdByUserId: string;
  createdByEmail: string | null;
  note: string | null;
  maxUses: number;
  useCount: number;
  expiresAt: string | null;
  createdAt: string;
}

interface AdminStats {
  users: number;
  proUsers: number;
  activeProUsers: number;
  bannedUsers: number;
  agents: number;
  workflows: number;
  runs: number;
  runs24h: number;
  signups7d: number;
  invites: number;
}

interface AdminRun {
  id: string;
  userId: string;
  userEmail: string | null;
  workflowId: string;
  status: string;
  triggeredBy: string;
  createdAt: string;
  finishedAt: string | null;
  costUsd: string | null;
}

interface AdminAuditEntry {
  id: number;
  userId: string;
  userEmail: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  ip: string | null;
  createdAt: string;
}

const KNOWN_FEATURE_FLAGS: Array<{ key: string; label: string; description: string }> = [
  { key: "betaTemplates", label: "Beta templates", description: "Early access to experimental templates." },
  { key: "advancedAnalytics", label: "Advanced analytics", description: "Cohort & funnel charts on dashboard." },
  { key: "customModels", label: "Custom models", description: "Bring-your-own model selection in agents." },
  { key: "highRateLimits", label: "Higher rate limits", description: "10× the default per-minute caps." },
];

async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
    ...init,
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const body = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    throw new Error(
      (body && typeof body === "object" && "error" in body
        ? String((body as { error: unknown }).error)
        : null) ?? `HTTP ${res.status}`,
    );
  }
  return body as T;
}

function StatCard({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <Card className="p-4">
      <div className="text-xs text-muted-foreground uppercase tracking-wide">{label}</div>
      <div className="text-3xl font-bold mt-1 tabular-nums">{value}</div>
      {hint && <div className="text-[11px] text-muted-foreground mt-1">{hint}</div>}
    </Card>
  );
}

function StatsTab({ invitesShown }: { invitesShown: boolean }) {
  const { toast } = useToast();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = async () => {
    try {
      setStats(await api<AdminStats>("/admin/stats"));
    } catch (err) {
      toast({ title: "Couldn't load stats", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void refresh(); }, []);
  if (loading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (!stats) return null;
  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold">System overview</h2>
        <Button variant="ghost" size="sm" onClick={refresh} data-testid="refresh-stats">
          <RefreshCw className="h-4 w-4 mr-1" /> Refresh
        </Button>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3" data-testid="stats-grid">
        <StatCard label="Total users" value={stats.users} hint={`${stats.signups7d} new in 7d`} />
        <StatCard label="Pro users" value={stats.activeProUsers} hint={`${stats.proUsers} permanent`} />
        <StatCard label="Banned" value={stats.bannedUsers} />
        {invitesShown && <StatCard label="Invite codes" value={stats.invites} />}
        <StatCard label="Agents" value={stats.agents} />
        <StatCard label="Workflows" value={stats.workflows} />
        <StatCard label="Runs (all time)" value={stats.runs} />
        <StatCard label="Runs 24h" value={stats.runs24h} />
      </div>
    </div>
  );
}

function UserEditDialog({
  user,
  open,
  onOpenChange,
  onSaved,
}: {
  user: AdminUser | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [tier, setTier] = useState<"free" | "pro">("free");
  const [role, setRole] = useState<"user" | "admin">("user");
  const [expiryDays, setExpiryDays] = useState("");
  const [features, setFeatures] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setTier(user.tier);
      setRole(user.role);
      setFeatures(user.features ?? {});
      setExpiryDays("");
    }
  }, [user]);

  if (!user) return null;

  const onSave = async () => {
    setSaving(true);
    try {
      const body: Record<string, unknown> = { tier, role, features };
      if (expiryDays.trim()) {
        const days = Number(expiryDays);
        if (Number.isFinite(days) && days > 0) {
          body.proExpiresAt = new Date(Date.now() + days * 86400000).toISOString();
        } else if (expiryDays === "0") {
          body.proExpiresAt = null;
        }
      }
      await api(`/admin/users/${user.id}`, { method: "PATCH", body: JSON.stringify(body) });
      toast({ title: "User updated", description: user.email ?? user.id });
      onSaved();
      onOpenChange(false);
    } catch (err) {
      toast({ title: "Update failed", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit {user.email ?? user.id}</DialogTitle>
          <DialogDescription>
            Changes apply immediately. The user's next request will reflect new tier, role, and feature flags.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Tier</Label>
              <Select value={tier} onValueChange={(v) => setTier(v as "free" | "pro")}>
                <SelectTrigger data-testid="edit-user-tier"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="free">Free</SelectItem>
                  <SelectItem value="pro">Pro</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Role</Label>
              <Select value={role} onValueChange={(v) => setRole(v as "user" | "admin")}>
                <SelectTrigger data-testid="edit-user-role"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="user">User</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Time-limited Pro (days from now)</Label>
            <Input
              data-testid="edit-user-expiry"
              type="number"
              min={0}
              placeholder={user.proExpiresAt ? `Currently expires ${format(new Date(user.proExpiresAt), "MMM d")}` : "Days, e.g. 30. Blank keeps it, 0 clears it"}
              value={expiryDays}
              onChange={(e) => setExpiryDays(e.target.value)}
            />
            <p className="text-[11px] text-muted-foreground">
              Adds a Pro window that overrides their stored tier until expiry. Use 0 to remove.
            </p>
          </div>
          <div className="space-y-2">
            <Label>Feature flags</Label>
            <div className="space-y-2 border rounded-md p-3 bg-muted/30">
              {KNOWN_FEATURE_FLAGS.map((f) => (
                <label
                  key={f.key}
                  className="flex items-start gap-3 cursor-pointer"
                  data-testid={`feature-${f.key}`}
                >
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={!!features[f.key]}
                    onChange={(e) =>
                      setFeatures((s) => ({ ...s, [f.key]: e.target.checked }))
                    }
                  />
                  <div>
                    <div className="text-sm font-medium">{f.label}</div>
                    <div className="text-[11px] text-muted-foreground">{f.description}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={onSave} disabled={saving} data-testid="save-user-button">
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function UsersTab() {
  const { toast } = useToast();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [editOpen, setEditOpen] = useState(false);

  const refresh = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      params.set("limit", "100");
      setUsers(await api<AdminUser[]>(`/admin/users?${params}`));
    } catch (err) {
      toast({ title: "Couldn't load users", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void refresh(); }, []);

  const onToggleBan = async (u: AdminUser) => {
    try {
      await api(`/admin/users/${u.id}`, { method: "PATCH", body: JSON.stringify({ banned: !u.bannedAt }) });
      toast({ title: u.bannedAt ? "User unbanned" : "User banned" });
      await refresh();
    } catch (err) {
      toast({ title: "Action failed", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    }
  };

  const onGrantPro = async (u: AdminUser) => {
    try {
      await api(`/admin/users/${u.id}`, { method: "PATCH", body: JSON.stringify({ tier: "pro" }) });
      toast({ title: "Granted Pro tier" });
      await refresh();
    } catch (err) {
      toast({ title: "Action failed", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    }
  };

  const onDelete = async (u: AdminUser) => {
    if (!confirm(`Delete user ${u.email ?? u.id} and ALL their data? This cannot be undone.`)) return;
    try {
      await api(`/admin/users/${u.id}`, { method: "DELETE" });
      toast({ title: "User deleted" });
      await refresh();
    } catch (err) {
      toast({ title: "Delete failed", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    }
  };

  return (
    <div>
      <div className="flex items-center gap-2 mb-4">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            data-testid="user-search-input"
            placeholder="Search by email, name, or user ID…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && refresh()}
            className="pl-8"
          />
        </div>
        <Button onClick={refresh} data-testid="user-search-button">Search</Button>
      </div>
      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <Card className="overflow-hidden">
          <table className="w-full text-sm" data-testid="user-table">
            <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="text-left px-3 py-2">User</th>
                <th className="text-left px-3 py-2">Tier</th>
                <th className="text-left px-3 py-2">Role</th>
                <th className="text-right px-3 py-2">Wf / Agents / Runs</th>
                <th className="text-left px-3 py-2">Joined</th>
                <th className="text-right px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const proActive = u.proExpiresAt && new Date(u.proExpiresAt).getTime() > Date.now();
                return (
                  <tr key={u.id} className="border-t" data-testid={`user-row-${u.id}`}>
                    <td className="px-3 py-2">
                      <div className="font-medium truncate max-w-[260px]">
                        {u.name ?? u.email ?? u.id}
                        {u.bannedAt && <Badge variant="destructive" className="ml-2 text-[10px]">Banned</Badge>}
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate max-w-[260px]">{u.email}</div>
                    </td>
                    <td className="px-3 py-2">
                      {u.tier === "pro" || proActive ? (
                        <Badge className="bg-primary/15 text-primary border-0">
                          <Crown className="h-3 w-3 mr-1" />
                          {proActive ? `Pro · until ${format(new Date(u.proExpiresAt!), "MMM d")}` : "Pro"}
                        </Badge>
                      ) : (
                        <Badge variant="outline">Free</Badge>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {u.role === "admin" ? (
                        <Badge className="bg-orange-500/15 text-orange-600 border-0"><Shield className="h-3 w-3 mr-1" />Admin</Badge>
                      ) : (
                        <span className="text-muted-foreground">user</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-xs">
                      {u.workflowCount} / {u.agentCount} / {u.runCount}
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">
                      {format(new Date(u.createdAt), "MMM d, yyyy")}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {u.tier !== "pro" && !proActive && (
                          <Button variant="ghost" size="sm" onClick={() => onGrantPro(u)} title="Grant Pro" data-testid={`grant-pro-${u.id}`}>
                            <Crown className="h-4 w-4" />
                          </Button>
                        )}
                        <Button variant="ghost" size="sm" onClick={() => { setEditing(u); setEditOpen(true); }} data-testid={`edit-user-${u.id}`}>
                          Edit
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => onToggleBan(u)} title={u.bannedAt ? "Unban" : "Ban"} data-testid={`ban-user-${u.id}`}>
                          {u.bannedAt ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <Ban className="h-4 w-4 text-destructive" />}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => onDelete(u)} data-testid={`delete-user-${u.id}`}>
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {users.length === 0 && (
                <tr><td colSpan={6} className="px-3 py-6 text-center text-sm text-muted-foreground">No users found.</td></tr>
              )}
            </tbody>
          </table>
        </Card>
      )}
      <UserEditDialog user={editing} open={editOpen} onOpenChange={setEditOpen} onSaved={refresh} />
    </div>
  );
}

function InvitesTab() {
  const { toast } = useToast();
  const [invites, setInvites] = useState<AdminInvite[]>([]);
  const [loading, setLoading] = useState(true);
  const [onlyActive, setOnlyActive] = useState(false);
  const [note, setNote] = useState("");
  const [maxUses, setMaxUses] = useState("1");
  const [expiresInDays, setExpiresInDays] = useState("");
  const [prefix, setPrefix] = useState("");
  const [batch, setBatch] = useState("1");
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const refresh = async () => {
    setLoading(true);
    try {
      setInvites(await api<AdminInvite[]>(`/admin/invites?${onlyActive ? "active=1" : ""}`));
    } catch (err) {
      toast({ title: "Couldn't load invites", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void refresh(); }, [onlyActive]);

  const onCreate = async () => {
    setCreating(true);
    try {
      const body: Record<string, unknown> = {
        note: note.trim() || undefined,
        maxUses: Math.max(1, Math.min(10000, Math.floor(Number(maxUses) || 1))),
        count: Math.max(1, Math.min(50, Math.floor(Number(batch) || 1))),
      };
      if (prefix.trim()) body.prefix = prefix.trim();
      if (expiresInDays.trim()) body.expiresInDays = Number(expiresInDays);
      const created = await api<AdminInvite[]>("/admin/invites", { method: "POST", body: JSON.stringify(body) });
      toast({ title: `${created.length} promo code(s) created` });
      setNote(""); setMaxUses("1"); setExpiresInDays(""); setPrefix(""); setBatch("1");
      await refresh();
    } catch (err) {
      toast({ title: "Couldn't create", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      setCreating(false);
    }
  };

  const onRevoke = async (code: string) => {
    try {
      await api(`/admin/invites/${code}`, { method: "DELETE" });
      toast({ title: "Code revoked" });
      await refresh();
    } catch (err) {
      toast({ title: "Revoke failed", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    }
  };

  const inviteUrl = (code: string) =>
    `${window.location.origin}${import.meta.env.BASE_URL}?invite=${code}`;

  const onCopy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(inviteUrl(code));
      setCopied(code);
      setTimeout(() => setCopied((c) => (c === code ? null : c)), 1500);
    } catch {
      toast({ title: "Copy failed", variant: "destructive" });
    }
  };

  return (
    <div className="space-y-6">
      <Card className="p-5">
        <h2 className="font-semibold mb-1">Issue promo codes</h2>
        <p className="text-xs text-muted-foreground mb-4">
          Create codes that give an account Pro access when redeemed.
        </p>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
          <div className="md:col-span-2 space-y-1">
            <Label className="text-xs">Note</Label>
            <Input data-testid="promo-note" placeholder="e.g. 'Spring 2026 launch'" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Prefix</Label>
            <Input data-testid="promo-prefix" placeholder="LAUNCH" value={prefix} onChange={(e) => setPrefix(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Max uses each</Label>
            <Input data-testid="promo-maxuses" type="number" min={1} value={maxUses} onChange={(e) => setMaxUses(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Expires (days)</Label>
            <Input data-testid="promo-expires" type="number" min={1} placeholder="never" value={expiresInDays} onChange={(e) => setExpiresInDays(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Batch size</Label>
            <Input data-testid="promo-batch" type="number" min={1} max={50} value={batch} onChange={(e) => setBatch(e.target.value)} />
          </div>
          <div className="md:col-span-4 flex items-end">
            <Button onClick={onCreate} disabled={creating} data-testid="promo-create-button">
              <Plus className="h-4 w-4 mr-1" />
              {creating ? "Creating…" : "Generate"}
            </Button>
          </div>
        </div>
      </Card>

      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold">All invite codes</h2>
          <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
            <input type="checkbox" checked={onlyActive} onChange={(e) => setOnlyActive(e.target.checked)} />
            Active only
          </label>
        </div>
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <Card className="overflow-hidden">
            <table className="w-full text-sm" data-testid="invite-table">
              <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="text-left px-3 py-2">Code</th>
                  <th className="text-left px-3 py-2">Created by</th>
                  <th className="text-left px-3 py-2">Note</th>
                  <th className="text-right px-3 py-2">Uses</th>
                  <th className="text-left px-3 py-2">Expires</th>
                  <th className="text-right px-3 py-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {invites.map((inv) => {
                  const exhausted = inv.useCount >= inv.maxUses;
                  const expired = inv.expiresAt && new Date(inv.expiresAt).getTime() < Date.now();
                  return (
                    <tr key={inv.code} className="border-t" data-testid={`invite-row-${inv.code}`}>
                      <td className="px-3 py-2 font-mono text-sm font-bold tracking-wider">{inv.code}</td>
                      <td className="px-3 py-2 text-xs text-muted-foreground truncate max-w-[200px]">{inv.createdByEmail ?? inv.createdByUserId}</td>
                      <td className="px-3 py-2 text-xs">{inv.note ?? "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {inv.useCount} / {inv.maxUses}
                        {exhausted && <Badge variant="outline" className="ml-2 text-[10px]">exhausted</Badge>}
                      </td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">
                        {inv.expiresAt ? format(new Date(inv.expiresAt), "MMM d, yyyy") : "—"}
                        {expired && <Badge variant="outline" className="ml-2 text-[10px]">expired</Badge>}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button variant="ghost" size="sm" onClick={() => onCopy(inv.code)} data-testid={`copy-promo-${inv.code}`}>
                          {copied === inv.code ? <><Check className="h-4 w-4 mr-1 text-emerald-500" />Copied</> : <><Copy className="h-4 w-4 mr-1" />Copy URL</>}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => onRevoke(inv.code)} data-testid={`revoke-promo-${inv.code}`}>
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
                {invites.length === 0 && (
                  <tr><td colSpan={6} className="px-3 py-6 text-center text-sm text-muted-foreground">No invite codes yet.</td></tr>
                )}
              </tbody>
            </table>
          </Card>
        )}
      </div>
    </div>
  );
}

function ActivityTab() {
  const { toast } = useToast();
  const [runs, setRuns] = useState<AdminRun[]>([]);
  const [audit, setAudit] = useState<AdminAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const refresh = async () => {
    setLoading(true);
    try {
      const [r, a] = await Promise.all([
        api<AdminRun[]>("/admin/runs?limit=100"),
        api<AdminAuditEntry[]>("/admin/audit?limit=100"),
      ]);
      setRuns(r); setAudit(a);
    } catch (err) {
      toast({ title: "Couldn't load activity", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void refresh(); }, []);

  if (loading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-semibold mb-3 flex items-center gap-2"><Activity className="h-4 w-4" /> Recent runs (all users)</h2>
        <Card className="overflow-hidden">
          <table className="w-full text-sm" data-testid="admin-runs-table">
            <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="text-left px-3 py-2">User</th>
                <th className="text-left px-3 py-2">Status</th>
                <th className="text-left px-3 py-2">Triggered</th>
                <th className="text-left px-3 py-2">Cost</th>
                <th className="text-left px-3 py-2">When</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="px-3 py-2 text-xs truncate max-w-[200px]">{r.userEmail ?? r.userId}</td>
                  <td className="px-3 py-2"><StatusPill status={r.status} /></td>
                  <td className="px-3 py-2 text-xs">{triggerText(r.triggeredBy, false)}</td>
                  <td className="px-3 py-2 text-xs tabular-nums">{r.costUsd ? `$${Number(r.costUsd).toFixed(4)}` : "—"}</td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{format(new Date(r.createdAt), "MMM d, HH:mm")}</td>
                </tr>
              ))}
              {runs.length === 0 && <tr><td colSpan={5} className="px-3 py-6 text-center text-sm text-muted-foreground">No runs yet.</td></tr>}
            </tbody>
          </table>
        </Card>
      </div>
      <div>
        <h2 className="font-semibold mb-3 flex items-center gap-2"><ScrollText className="h-4 w-4" /> Audit log (all users)</h2>
        <Card className="overflow-hidden">
          <table className="w-full text-sm" data-testid="admin-audit-table">
            <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="text-left px-3 py-2">User</th>
                <th className="text-left px-3 py-2">Action</th>
                <th className="text-left px-3 py-2">Resource</th>
                <th className="text-left px-3 py-2">IP</th>
                <th className="text-left px-3 py-2">When</th>
              </tr>
            </thead>
            <tbody>
              {audit.map((a) => (
                <tr key={a.id} className="border-t">
                  <td className="px-3 py-2 text-xs truncate max-w-[200px]">{a.userEmail ?? a.userId}</td>
                  <td className="px-3 py-2 text-xs font-mono">{a.action}</td>
                  <td className="px-3 py-2 text-xs">{a.resourceType}{a.resourceId ? ` · ${a.resourceId.slice(0, 8)}` : ""}</td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{a.ip ?? "—"}</td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{format(new Date(a.createdAt), "MMM d, HH:mm")}</td>
                </tr>
              ))}
              {audit.length === 0 && <tr><td colSpan={5} className="px-3 py-6 text-center text-sm text-muted-foreground">No activity yet.</td></tr>}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}

export default function AdminPage() {
  const { data: me, isLoading } = useGetMe();
  const tab = useMemo(() => "stats", []);
  // Invite codes only make sense with real sign-in; a local install has one user.
  const invitesShown = useServerStatus().data?.auth === "clerk";

  if (isLoading) {
    return <div className="p-8 text-sm text-muted-foreground">Loading…</div>;
  }
  if (!me?.isAdmin) {
    // Not an admin — bounce silently. This is also enforced server-side
    // for every /admin/* endpoint via requireAdmin.
    return <Redirect to="/dashboard" />;
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex-1 overflow-auto p-4 md:p-8">
        <div className="max-w-6xl mx-auto">
          <div className="mb-6">
            <div className="flex items-center gap-2">
              <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Admin</h1>
              <Badge className="bg-orange-500/15 text-orange-600 border-0 text-[10px] uppercase tracking-wide">
                {me.email ?? "admin"}
              </Badge>
            </div>
            <p className="text-muted-foreground mt-1">
              {invitesShown ? "Accounts, promo codes and activity across every user." : "Accounts and activity across every user."}
            </p>
          </div>
          <Tabs defaultValue={tab} className="w-full">
            <TabsList className="mb-4 max-w-full overflow-x-auto justify-start">
              <TabsTrigger value="stats" data-testid="tab-stats"><BarChart3 className="h-4 w-4 mr-1" /> Stats</TabsTrigger>
              <TabsTrigger value="users" data-testid="tab-users"><UsersIcon className="h-4 w-4 mr-1" /> Users</TabsTrigger>
              {invitesShown && (
                <TabsTrigger value="invites" data-testid="tab-invites"><Gift className="h-4 w-4 mr-1" /> Promo codes</TabsTrigger>
              )}
              <TabsTrigger value="activity" data-testid="tab-activity"><Activity className="h-4 w-4 mr-1" /> Activity</TabsTrigger>
            </TabsList>
            <TabsContent value="stats"><StatsTab invitesShown={invitesShown} /></TabsContent>
            <TabsContent value="users"><UsersTab /></TabsContent>
            {invitesShown && <TabsContent value="invites"><InvitesTab /></TabsContent>}
            <TabsContent value="activity"><ActivityTab /></TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
