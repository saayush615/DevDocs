export type DocumentStatus = "pending" | "chunking" | "embedded" | "failed";

export interface Document {
  id: string;
  userId: string;
  title: string;
  sourceType: string;
  status: DocumentStatus;
  chunkCount: number;
  createdAt: string; // ISO date string from JSON serialization
}

export interface DocumentChunk {
  chunk_index: number;
  content: string;
  page: number | null;
}

export interface DocumentDetail {
  id: string;
  title: string;
  sourceType: string;
  status: DocumentStatus;
  chunks: DocumentChunk[];
}
