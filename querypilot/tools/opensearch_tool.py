"""
tools/opensearch_tool.py
------------------------
Wraps the existing RAG pipeline's OpenSearch index for the Knowledge Brain agent.

Reuses the same index (rag-vector-index) and the same embedding model
(Titan V2) as the ingestion pipeline, so documents ingested there are
immediately queryable here.

Flow:
    query text → Bedrock Titan embedding → OpenSearch kNN search → top-k chunks
"""

import json
import logging

import boto3
from opensearchpy import OpenSearch, RequestsHttpConnection, AWSV4SignerAuth

from config.settings import settings

logger = logging.getLogger(__name__)


class OpenSearchRetriever:
    """
    Semantic retrieval against the shared OpenSearch vector index.

    Usage:
        retriever = OpenSearchRetriever()
        chunks = retriever.search("What is OTB's SLA policy?", top_k=5)
    """

    def __init__(self):
        cfg = settings.opensearch
        self.index_name = cfg["index_name"]
        self.embedding_model_id = cfg["embedding_model_id"]
        self.default_top_k = cfg["top_k"]
        self.region = settings.llm["region"]

        self.bedrock = boto3.client("bedrock-runtime", region_name=self.region)
        self.client = self._build_client(cfg)
        logger.info(f"OpenSearchRetriever ready — index={self.index_name}")

    def _build_client(self, cfg: dict) -> OpenSearch:
        host = cfg["host"].replace("https://", "").replace("http://", "")
        if cfg.get("use_aws_auth"):
            credentials = boto3.Session().get_credentials()
            auth = AWSV4SignerAuth(credentials, self.region, "es")
        else:
            auth = None

        return OpenSearch(
            hosts=[{"host": host, "port": 443}],
            http_auth=auth,
            use_ssl=True,
            verify_certs=True,
            connection_class=RequestsHttpConnection,
            timeout=30,
        )

    def _embed(self, text: str) -> list[float]:
        """Embed query text with Bedrock Titan V2."""
        payload = {"inputText": text}
        response = self.bedrock.invoke_model(
            modelId=self.embedding_model_id,
            contentType="application/json",
            accept="application/json",
            body=json.dumps(payload),
        )
        result = json.loads(response["body"].read())
        return result["embedding"]

    def search(self, query: str, top_k: int = None) -> list[dict]:
        """
        kNN search for the most relevant chunks.

        Returns list of dicts: {content, score, file_name, source_key}
        """
        k = top_k or self.default_top_k
        query_vector = self._embed(query)

        body = {
            "size": k,
            "query": {"knn": {"embedding": {"vector": query_vector, "k": k}}},
            "_source": {"excludes": ["embedding"]},
        }

        response = self.client.search(index=self.index_name, body=body)
        hits = response["hits"]["hits"]

        results = []
        for hit in hits:
            src = hit["_source"]
            results.append({
                "content": src.get("content", ""),
                "score": hit["_score"],
                "file_name": src.get("file_name", ""),
                "source_key": src.get("source_key", ""),
            })

        logger.info(f"OpenSearch returned {len(results)} chunks for query")
        return results


# Module-level singleton (lazy — created on first use)
_retriever = None

def get_retriever() -> OpenSearchRetriever:
    global _retriever
    if _retriever is None:
        _retriever = OpenSearchRetriever()
    return _retriever
