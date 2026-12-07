"use client";

import { useCallback, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { createMcpToken, listFlags, listMcpTokens, revokeMcpToken } from "@/lib/api";
import {
  mcpTokenCreateSchema,
  type CreatedMcpToken,
  type Flag,
  type McpToken,
  type McpTokenCreateValues,
} from "@/lib/types";
import Button from "@/app/ui/Button";
import Input from "@/app/ui/Input";
import Badge from "@/app/ui/Badge";
import Spinner from "@/app/ui/Spinner";

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function cursorConfig(token: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        devdocs: {
          url: "http://localhost:3001/mcp",
          headers: { Authorization: `Bearer ${token}` },
        },
      },
    },
    null,
    2
  );
}

export default function ConnectPage() {
  const [tokens, setTokens] = useState<McpToken[]>([]);
  const [flags, setFlags] = useState<Flag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedMcpToken | null>(null);
  const [copied, setCopied] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<McpTokenCreateValues>({
    resolver: zodResolver(mcpTokenCreateSchema),
    defaultValues: { name: "" },
  });

  const refresh = useCallback(async () => {
    try {
      const [nextTokens, nextFlags] = await Promise.all([listMcpTokens(), listFlags()]);
      setTokens(nextTokens);
      setFlags(nextFlags);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Connect");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    Promise.all([listMcpTokens(), listFlags()])
      .then(([nextTokens, nextFlags]) => {
        if (ignore) return;
        setTokens(nextTokens);
        setFlags(nextFlags);
        setError(null);
      })
      .catch((err: unknown) => {
        if (ignore) return;
        setError(err instanceof Error ? err.message : "Failed to load Connect");
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, []);

  async function onCreate(values: McpTokenCreateValues) {
    setError(null);
    setCopied(false);
    try {
      const token = await createMcpToken(values.name);
      setCreated(token);
      reset();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create a token");
    }
  }

  async function onCopy() {
    if (!created) return;
    await navigator.clipboard.writeText(cursorConfig(created.token));
    setCopied(true);
  }

  async function onRevoke(id: string) {
    setRevokingId(id);
    setError(null);
    try {
      await revokeMcpToken(id);
      if (created?.id === id) setCreated(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not revoke the token");
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <div className="mb-8">
        <h2 className="text-lg font-semibold text-zinc-100">Connect</h2>
        <p className="mt-1 text-sm text-zinc-500">
          Give Cursor or another MCP client a personal token. It can search and query only your
          documents.
        </p>
      </div>

      <form onSubmit={handleSubmit(onCreate)} noValidate className="mb-8">
        <Input
          label="Token name"
          placeholder="Cursor on my laptop"
          autoComplete="off"
          error={errors.name?.message}
          {...register("name")}
        />
        <Button type="submit" loading={isSubmitting}>
          Create token
        </Button>
      </form>

      {created && (
        <section className="mb-8 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
          <h3 className="text-sm font-medium text-zinc-100">Copy this token now</h3>
          <p className="mt-1 text-sm text-zinc-400">
            It is shown once. Refreshing the page hides the secret. Add it to Cursor as a remote MCP
            server.
          </p>
          <pre className="mt-3 overflow-x-auto rounded-lg bg-zinc-950 p-3 text-xs leading-relaxed break-all whitespace-pre-wrap text-zinc-200">
            {cursorConfig(created.token)}
          </pre>
          <Button
            type="button"
            variant="ghost"
            className="mt-3 min-h-11"
            onClick={() => void onCopy()}
          >
            {copied ? "Copied" : "Copy config"}
          </Button>
        </section>
      )}

      {error && <p className="mb-4 text-sm text-red-400">{error}</p>}

      <section className="mb-10">
        <h3 className="mb-3 text-sm font-medium text-zinc-300">Tokens</h3>
        {loading ? (
          <div className="flex justify-center py-8">
            <Spinner size="md" />
          </div>
        ) : tokens.length === 0 ? (
          <p className="text-sm text-zinc-500">No tokens yet.</p>
        ) : (
          <ul className="space-y-2">
            {tokens.map((token) => {
              const revoked = Boolean(token.revokedAt);
              return (
                <li
                  key={token.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-white/10 px-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm text-zinc-100">{token.name}</p>
                    <p className="mt-1 text-xs text-zinc-500">
                      {token.tokenPrefix}… · expires {formatWhen(token.expiresAt)}
                    </p>
                  </div>
                  {revoked ? (
                    <Badge variant="red">Revoked</Badge>
                  ) : (
                    <Button
                      type="button"
                      variant="danger"
                      className="min-h-11 shrink-0"
                      loading={revokingId === token.id}
                      onClick={() => void onRevoke(token.id)}
                    >
                      Revoke
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section>
        <h3 className="mb-3 text-sm font-medium text-zinc-300">Flags</h3>
        {loading ? null : flags.length === 0 ? (
          <p className="text-sm text-zinc-500">
            Flags an agent records with create_flag show up here.
          </p>
        ) : (
          <ul className="space-y-2">
            {flags.map((flag) => (
              <li key={flag.id} className="rounded-lg border border-white/10 px-3 py-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm text-zinc-100">{flag.reason}</p>
                  <span className="shrink-0 text-xs text-zinc-500">
                    {formatWhen(flag.createdAt)}
                  </span>
                </div>
                {flag.documentTitle && (
                  <p className="mt-1 text-xs text-zinc-400">Document: {flag.documentTitle}</p>
                )}
                {flag.note && <p className="mt-2 text-sm text-zinc-400">{flag.note}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
