"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { getDocument } from "@/lib/api";
import type { DocumentChunk, DocumentDetail } from "@/lib/types";
import Spinner from "@/app/ui/Spinner";

interface DocumentReaderProps {
  documentId: string;
  onClose: () => void;
}

function groupByPage(chunks: DocumentChunk[]) {
  const groups: { page: number | null; chunks: DocumentChunk[] }[] = [];
  for (const chunk of chunks) {
    const last = groups[groups.length - 1];
    if (last && last.page === chunk.page) last.chunks.push(chunk);
    else groups.push({ page: chunk.page, chunks: [chunk] });
  }
  return groups;
}

function MarkdownChunk({ content }: { content: string }) {
  return (
    <div className="prose prose-invert prose-sm max-w-none">
      <ReactMarkdown
        components={{
          code: ({ className, children, ...props }) => {
            const isBlock = className?.includes("language-");
            if (isBlock) {
              return (
                <code
                  className="block overflow-x-auto rounded-lg bg-zinc-800 p-4 text-xs"
                  {...props}
                >
                  {children}
                </code>
              );
            }
            return (
              <code
                className="rounded bg-zinc-800 px-1.5 py-0.5 text-xs text-fuchsia-400"
                {...props}
              >
                {children}
              </code>
            );
          },
          a: ({ children, ...props }) => (
            <a
              className="text-fuchsia-400 underline hover:text-fuchsia-300"
              target="_blank"
              rel="noopener noreferrer"
              {...props}
            >
              {children}
            </a>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

function ChunkBlock({ chunk, sourceType }: { chunk: DocumentChunk; sourceType: string }) {
  if (sourceType === "markdown") return <MarkdownChunk content={chunk.content} />;
  return (
    <pre className="font-sans text-sm leading-relaxed whitespace-pre-wrap text-zinc-200">
      {chunk.content}
    </pre>
  );
}

function ChunkBody({ doc }: { doc: DocumentDetail }) {
  if (doc.status === "pending" || doc.status === "chunking") {
    return <p className="text-sm leading-relaxed text-zinc-400">Still processing</p>;
  }
  if (doc.status === "failed") {
    return <p className="text-sm leading-relaxed text-zinc-400">This file could not be read</p>;
  }
  if (doc.chunks.length === 0) {
    return <p className="text-sm leading-relaxed text-zinc-400">No readable text in this file</p>;
  }

  if (doc.sourceType === "pdf") {
    return (
      <div className="space-y-6">
        {groupByPage(doc.chunks).map((group, index) => (
          <section key={`${group.page ?? "none"}-${index}`}>
            {group.page != null && (
              <h3 className="mb-3 text-xs font-medium tracking-wide text-zinc-500 uppercase">
                Page {group.page}
              </h3>
            )}
            <div className="divide-y divide-white/10">
              {group.chunks.map((chunk) => (
                <div key={chunk.chunk_index} className="py-4 first:pt-0 last:pb-0">
                  <ChunkBlock chunk={chunk} sourceType="text" />
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    );
  }

  return (
    <div className="divide-y divide-white/10">
      {doc.chunks.map((chunk) => (
        <div key={chunk.chunk_index} className="py-4 first:pt-0 last:pb-0">
          <ChunkBlock chunk={chunk} sourceType={doc.sourceType} />
        </div>
      ))}
    </div>
  );
}

export default function DocumentReader({ documentId, onClose }: DocumentReaderProps) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [doc, setDoc] = useState<DocumentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setDoc(await getDocument(documentId));
    } catch (err) {
      setDoc(null);
      setError(err instanceof Error ? err.message : "Failed to load document");
    } finally {
      setLoading(false);
    }
  }, [documentId]);

  useEffect(() => {
    let cancelled = false;
    getDocument(documentId)
      .then((data) => {
        if (cancelled) return;
        setDoc(data);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setDoc(null);
        setError(err instanceof Error ? err.message : "Failed to load document");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [documentId]);

  useEffect(() => {
    closeRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex max-h-[80vh] w-full max-w-2xl flex-col rounded-xl border border-white/10 bg-zinc-900 shadow-xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
          <h2 id={titleId} className="min-w-0 truncate text-sm font-medium text-zinc-100">
            {doc?.title ?? "Document"}
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {loading && (
            <div className="flex items-center justify-center py-12">
              <Spinner size="md" />
            </div>
          )}
          {!loading && error && (
            <div className="py-8 text-center">
              <p className="text-sm text-red-400">{error}</p>
              <button
                type="button"
                onClick={() => void load()}
                className="mt-2 text-sm text-zinc-400 underline hover:text-zinc-200"
              >
                Try again
              </button>
            </div>
          )}
          {!loading && !error && doc && <ChunkBody doc={doc} />}
        </div>
      </div>
    </div>
  );
}
