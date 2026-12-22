import httpx

from switchboard.clients import ollama


def test_embed_parses_embeddings_array() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path.endswith("/api/embed")
        return httpx.Response(
            200,
            json={"embeddings": [[0.1, 0.2], [0.3, 0.4]]},
        )

    client = httpx.Client(transport=httpx.MockTransport(handler))
    vectors = ollama.embed(
        client,
        base_url="http://ollama.test",
        model="nomic-embed-text",
        texts=["a", "b"],
    )
    assert vectors == [[0.1, 0.2], [0.3, 0.4]]


def test_embed_supports_singular_embedding_field() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"embedding": [1.0, 2.0]})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    vectors = ollama.embed(
        client,
        base_url="http://ollama.test",
        model="nomic-embed-text",
        texts=["solo"],
    )
    assert vectors == [[1.0, 2.0]]
