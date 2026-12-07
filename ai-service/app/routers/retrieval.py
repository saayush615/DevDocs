"""Read-only retrieval for the Node MCP server.

Auth: Bearer service token, same as /query. user_id is required on every call
and is applied inside the Qdrant filter.
"""

from fastapi import APIRouter, Depends

from app.auth import verify_token
from app.models import (
    DocumentChunk,
    DocumentChunksRequest,
    DocumentChunksResponse,
    SearchHit,
    SearchRequest,
    SearchResponse,
)
from app.services.vector_store import list_document_chunks, search_chunks

router = APIRouter(tags=["retrieval"])


@router.post("/search", response_model=SearchResponse)
async def search_documents(
    request: SearchRequest,
    _: str = Depends(verify_token),
) -> SearchResponse:
    hits = search_chunks(question=request.query, user_id=request.user_id, top_k=request.top_k)
    return SearchResponse(
        hits=[
            SearchHit(
                document_id=str(hit["document_id"]),
                chunk_index=int(hit["chunk_index"]),
                content_preview=str(hit["content_preview"]),
                page=hit.get("page") if isinstance(hit.get("page"), int) else None,
                score=float(hit["score"]),
            )
            for hit in hits
        ]
    )


@router.post("/documents/chunks", response_model=DocumentChunksResponse)
async def document_chunks(
    request: DocumentChunksRequest,
    _: str = Depends(verify_token),
) -> DocumentChunksResponse:
    chunks = list_document_chunks(document_id=request.document_id, user_id=request.user_id)
    return DocumentChunksResponse(
        chunks=[
            DocumentChunk(
                chunk_index=int(chunk["chunk_index"]),
                content=str(chunk["content"]),
                page=chunk["page"] if isinstance(chunk["page"], int) else None,
            )
            for chunk in chunks
        ]
    )
