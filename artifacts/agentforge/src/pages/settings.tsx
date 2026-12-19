import { useEffect, useState } from "react";
import { Plus, Trash2, KeyRound, MessageSquare, Github, Sparkles, Gift, Copy, Check } from "lucide-react";
import { useGetMe } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { authMode } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";

type CredentialKind =
  | "slack_webhook"
  | "openai_api_key"
  | "github_token"
  | "generic_api_key";

interface Credential {
  id: string;
  name: string;
  kind: CredentialKind;
  meta: Record<string, unknown>;
  createdAt: string;
}

interface InviteCode {
  code: string;
  createdByUserId: string;
  note: string | null;
  maxUses: number;
  useCount: number;
  expiresAt: string | null;
  createdAt: string;
}

const KIND_META: Record<
  CredentialKind,
  { label: string; icon: React.ComponentType<{ className?: string }>; placeholder: string; helper: string }
> = {
  slack_webhook: {
    label: "Slack Incoming Webhook",
    icon: MessageSquare,
    placeholder: "https://hooks.slack.com/services/T.../B.../...",
    helper:
      "Create one at api.slack.com → Your Apps → Incoming Webhooks, then paste the full URL here.",
  },
  openai_api_key: {
    label: "OpenAI API Key",
    icon: Sparkles,
    placeholder: "sk-...",
    helper: "Used when you select your own key for an agent's model calls.",
  },
  github_token: {
    label: "GitHub Personal Access Token",
    icon: Github,
    placeholder: "ghp_...",
    helper: "Fine-grained or classic. Repo + read scopes are enough for most workflows.",
  },
  generic_api_key: {
    label: "Generic API Key",
    icon: KeyRound,
    placeholder: "any string",
    helper: "Catch-all for HTTP-node Authorization headers and bespoke integrations.",
  },
};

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

function InvitesSection() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: me } = useGetMe();
  const [invites, setInvites] = useState<InviteCode[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [maxUses, setMaxUses] = useState("1");

  const refresh = async () => {
    try {
      setInvites(await api<InviteCode[]>("/me/invites"));
    } catch (err) {
      toast({
        title: "Couldn't load invites",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const onGenerate = async () => {
    setGenerating(true);
    try {
      const parsedMax = Math.max(1, Math.min(100, Math.floor(Number(maxUses) || 1)));
      const created = await api<InviteCode>("/me/invites", {
        method: "POST",
        body: JSON.stringify({
          note: note.trim() || undefined,
          maxUses: parsedMax,
        }),
      });
      // Generating the first invite auto-upgrades the inviter to pro on the
      // server (handled in /me when they redeem their own; here we eagerly
      // refresh /me so the badge appears immediately).
      await queryClient.invalidateQueries({ queryKey: ["/me"] });
      setNote("");
      setMaxUses("1");
      toast({
        title: "Invite code created",
        description: `Share code ${created.code} with a friend.`,
      });
      await refresh();
    } catch (err) {
      toast({
        title: "Couldn't create invite",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setGenerating(false);
    }
  };

  const onRevoke = async (code: string) => {
    try {
      await api(`/me/invites/${code}`, { method: "DELETE" });
      toast({ title: "Invite revoked" });
      await refresh();
    } catch (err) {
      toast({
        title: "Revoke failed",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    }
  };

  const inviteUrl = (code: string) =>
    `${window.location.origin}${import.meta.env.BASE_URL}?invite=${code}`;

  const onCopy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(inviteUrl(code));
      setCopiedCode(code);
      setTimeout(() => setCopiedCode((c) => (c === code ? null : c)), 1500);
    } catch {
      toast({ title: "Copy failed. Select the URL and copy it by hand.", variant: "destructive" });
    }
  };

  return (
    <Card className="p-6 mb-6" data-testid="invites-section">
      <div className="flex items-start justify-between gap-4 mb-4">
        <div>
          <div className="flex items-center gap-2">
            <Gift className="h-5 w-5 text-primary" />
            <h2 className="font-semibold text-base">Invite friends &amp; family</h2>
            {me?.tier === "pro" && (
              <Badge className="text-[10px] uppercase tracking-wide" variant="default">
                Pro
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Generate a code and share the link. Anyone who signs up with it gets
            Pro access for free.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[1fr_120px_auto] gap-2 mb-4">
        <Input
          data-testid="invite-note-input"
          placeholder="Note (e.g. 'For Mom')"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={200}
        />
        <Input
          data-testid="invite-maxuses-input"
          type="number"
          min={1}
          max={100}
          value={maxUses}
          onChange={(e) => setMaxUses(e.target.value)}
          placeholder="Uses"
        />
        <Button
          onClick={onGenerate}
          disabled={generating}
          data-testid="invite-generate-button"
        >
          <Plus className="h-4 w-4 mr-1" />
          {generating ? "Creating..." : "Generate"}
        </Button>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading...</p>
      ) : invites.length === 0 ? (
        <p className="text-xs text-muted-foreground italic">
          No invite codes yet. Generate one above to share AgentForge.
        </p>
      ) : (
        <div className="space-y-2" data-testid="invite-list">
          {invites.map((inv) => {
            const exhausted = inv.useCount >= inv.maxUses;
            return (
              <div
                key={inv.code}
                className="flex items-center gap-3 p-3 rounded-md border bg-muted/30"
                data-testid={`invite-${inv.code}`}
              >
                <code className="font-mono text-sm font-bold tracking-wider px-2 py-1 rounded bg-background border">
                  {inv.code}
                </code>
                <div className="flex-1 min-w-0">
                  <div className="text-xs text-muted-foreground truncate">
                    {inv.note || "—"}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {inv.useCount} / {inv.maxUses} used
                    {exhausted && " · exhausted"}
                    {" · "}
                    Created {format(new Date(inv.createdAt), "MMM d")}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onCopy(inv.code)}
                  data-testid={`copy-invite-${inv.code}`}
                  title={inviteUrl(inv.code)}
                >
                  {copiedCode === inv.code ? (
                    <>
                      <Check className="h-4 w-4 mr-1 text-emerald-500" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4 mr-1" /> Copy link
                    </>
                  )}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => onRevoke(inv.code)}
                  data-testid={`revoke-invite-${inv.code}`}
                >
                  <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

export default function SettingsPage() {
  const { toast } = useToast();
  const [creds, setCreds] = useState<Credential[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<CredentialKind>("slack_webhook");
  const [secret, setSecret] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const refresh = async () => {
    try {
      setCreds(await api<Credential[]>("/credentials"));
    } catch (err) {
      toast({
        title: "Couldn't load credentials",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const onCreate = async () => {
    if (!name.trim() || !secret.trim()) {
      toast({ title: "Name and secret are both required", variant: "destructive" });
      return;
    }
    setSubmitting(true);
    try {
      await api("/credentials", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), kind, secret: secret.trim() }),
      });
      toast({ title: "Credential saved", description: "It is encrypted and will not be shown again." });
      setOpen(false);
      setName("");
      setSecret("");
      await refresh();
    } catch (err) {
      toast({
        title: "Save failed",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const onDelete = async (id: string) => {
    try {
      await api(`/credentials/${id}`, { method: "DELETE" });
      toast({ title: "Credential deleted" });
      await refresh();
    } catch (err) {
      toast({
        title: "Delete failed",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    }
  };

  const KindIcon = KIND_META[kind].icon;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex-1 overflow-auto p-4 md:p-8">
        <div className="max-w-6xl mx-auto">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
            <div className="min-w-0">
              <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Settings</h1>
              <p className="text-muted-foreground mt-1">
                Keys and webhook URLs for your tools. They are stored encrypted and never sent back to the browser.
              </p>
            </div>
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <Button data-testid="add-credential-button">
                  <Plus className="h-4 w-4 mr-1" /> Add credential
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>New credential</DialogTitle>
                  <DialogDescription>
                    It is encrypted with AES-256-GCM before it is saved. After that, the app never shows it again.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-3 py-2">
                  <div className="space-y-1.5">
                    <Label>Type</Label>
                    <Select value={kind} onValueChange={(v) => setKind(v as CredentialKind)}>
                      <SelectTrigger data-testid="credential-kind-select">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.keys(KIND_META) as CredentialKind[]).map((k) => (
                          <SelectItem key={k} value={k}>
                            {KIND_META[k].label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Display name</Label>
                    <Input
                      data-testid="credential-name-input"
                      placeholder="e.g. Marketing team Slack"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Secret</Label>
                    <Input
                      data-testid="credential-secret-input"
                      type="password"
                      placeholder={KIND_META[kind].placeholder}
                      value={secret}
                      onChange={(e) => setSecret(e.target.value)}
                      autoComplete="off"
                    />
                    <p className="text-[11px] text-muted-foreground">{KIND_META[kind].helper}</p>
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="ghost" onClick={() => setOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    onClick={onCreate}
                    disabled={submitting}
                    data-testid="credential-save-button"
                  >
                    <KindIcon className="h-4 w-4 mr-1" />
                    {submitting ? "Saving..." : "Save"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
          {/* Invite codes only make sense with real sign-in; a local install has one user. */}
          {authMode === "clerk" && <InvitesSection />}
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading...</p>
          ) : creds.length === 0 ? (
            <Card className="p-12 text-center">
              <KeyRound className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
              <h2 className="font-semibold">No credentials yet</h2>
              <p className="text-sm text-muted-foreground mt-1 mb-4">
                Save a Slack webhook URL for the Slack tool, or an API key for
                the HTTP tool.
              </p>
              <Button onClick={() => setOpen(true)}>
                <Plus className="h-4 w-4 mr-1" /> Add your first credential
              </Button>
            </Card>
          ) : (
            <div className="space-y-2" data-testid="credential-list">
              {creds.map((c) => {
                const Icon = KIND_META[c.kind]?.icon ?? KeyRound;
                return (
                  <Card
                    key={c.id}
                    className="p-4 flex items-center gap-4"
                    data-testid={`credential-${c.id}`}
                  >
                    <div className="h-10 w-10 rounded-md bg-muted flex items-center justify-center shrink-0">
                      <Icon className="h-5 w-5 text-muted-foreground" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-medium truncate">{c.name}</span>
                        <Badge variant="outline" className="text-xs">
                          {KIND_META[c.kind]?.label ?? c.kind}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Added {format(new Date(c.createdAt), "MMM d, yyyy")}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => onDelete(c.id)}
                      data-testid={`delete-credential-${c.id}`}
                    >
                      <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
                    </Button>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
