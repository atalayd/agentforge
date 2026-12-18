import { useEffect, useState } from "react";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

export type CodeFormat = "json" | "yaml";

export function serializeValue(value: unknown, format: CodeFormat): string {
  if (format === "yaml") return stringifyYaml(value);
  return JSON.stringify(value, null, 2);
}

export function parseValue<T = unknown>(text: string, format: CodeFormat): T {
  if (format === "yaml") {
    const parsed = parseYaml(text);
    if (parsed === null || parsed === undefined) {
      throw new Error("YAML parsed to an empty value.");
    }
    return parsed as T;
  }
  return JSON.parse(text) as T;
}

export interface CodeEditorProps<T> {
  value: T;
  onApply: (next: T) => void;
  validate?: (next: unknown) => string | null;
  testIdPrefix?: string;
  className?: string;
  description?: string;
}

/**
 * Editable code view that lets users edit a value as either JSON or YAML and
 * apply changes back to the underlying state. Switching formats re-serializes
 * the current draft (or the value if the draft hasn't been touched) so users
 * never lose work.
 */
export function CodeEditor<T>({
  value,
  onApply,
  validate,
  testIdPrefix = "code-editor",
  className,
  description,
}: CodeEditorProps<T>) {
  const [format, setFormat] = useState<CodeFormat>("json");
  const [draft, setDraft] = useState<string>(() => serializeValue(value, "json"));
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  // When the underlying value changes from outside (e.g. parent reloaded data)
  // and the user hasn't edited, refresh the draft.
  useEffect(() => {
    if (!dirty) {
      setDraft(serializeValue(value, format));
      setError(null);
    }
  }, [value, format, dirty]);

  const switchFormat = (next: CodeFormat) => {
    if (next === format) return;
    // Try to preserve in-progress edits across formats by parsing then re-emitting.
    try {
      const parsed = parseValue(draft, format);
      setDraft(serializeValue(parsed, next));
      setError(null);
    } catch {
      // If the current draft is not parseable in the current format, fall back
      // to the canonical value in the new format.
      setDraft(serializeValue(value, next));
      setError(null);
    }
    setFormat(next);
  };

  const handleApply = () => {
    try {
      const parsed = parseValue<T>(draft, format);
      const validationError = validate?.(parsed) ?? null;
      if (validationError) {
        setError(validationError);
        return;
      }
      setError(null);
      setDirty(false);
      onApply(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Invalid ${format.toUpperCase()}.`);
    }
  };

  const handleReset = () => {
    setDraft(serializeValue(value, format));
    setError(null);
    setDirty(false);
  };

  return (
    <div className={`flex flex-col bg-zinc-950 overflow-hidden ${className ?? ""}`}>
      <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <Tabs value={format} onValueChange={(v) => switchFormat(v as CodeFormat)}>
            <TabsList data-testid={`${testIdPrefix}-format-tabs`}>
              <TabsTrigger value="json" data-testid={`${testIdPrefix}-format-json`}>
                JSON
              </TabsTrigger>
              <TabsTrigger value="yaml" data-testid={`${testIdPrefix}-format-yaml`}>
                YAML
              </TabsTrigger>
            </TabsList>
          </Tabs>
          {description && (
            <div className="text-xs text-zinc-400 hidden md:block">{description}</div>
          )}
        </div>
        <div className="flex items-center gap-2">
          {error && (
            <span
              data-testid={`${testIdPrefix}-error`}
              className="text-xs text-red-400 max-w-[280px] truncate"
              title={error}
            >
              {error}
            </span>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={handleReset}
            data-testid={`${testIdPrefix}-reset`}
          >
            Reset
          </Button>
          <Button
            size="sm"
            onClick={handleApply}
            data-testid={`${testIdPrefix}-apply`}
          >
            <Save className="h-3.5 w-3.5 mr-1.5" />
            Apply
          </Button>
        </div>
      </div>
      <Textarea
        data-testid={`${testIdPrefix}-textarea`}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setDirty(true);
        }}
        spellCheck={false}
        className="flex-1 font-mono text-sm bg-zinc-950 text-zinc-300 border-0 rounded-none focus-visible:ring-0 resize-none p-6 min-h-[400px]"
      />
    </div>
  );
}
