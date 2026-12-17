"""Explicit, read-only web search through Tavily Basic."""
import json
import os
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import uuid4


class SearchUnavailable(RuntimeError):
    pass


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def public_https_shape(url):
    try:
        p = urlsplit(url)
        return (p.scheme == "https" and bool(p.hostname) and "." in p.hostname
                and p.username is None and p.password is None and p.port in (None, 443)
                and not p.hostname.lower().rstrip(".").endswith((".local", ".localhost", ".internal", ".test")))
    except ValueError:
        return False


def search_basic(query):
    key = os.getenv("TAVILY_API_KEY", "").strip()
    if not key:
        raise SearchUnavailable("Tavily isn’t configured. Add TAVILY_API_KEY to your local .env file, then restart Uvicorn.")
    body = json.dumps({
        "query": query,
        "search_depth": "basic",
        "auto_parameters": False,
        "max_results": 5,
        "chunks_per_source": 1,
        "include_answer": False,
        "include_raw_content": False,
        "safe_search": True,
    }).encode("utf-8")
    request = Request("https://api.tavily.com/search", data=body, method="POST", headers={
        "Authorization": f"Bearer {key}", "Content-Type": "application/json", "Accept": "application/json",
    })
    try:
        with build_opener(_NoRedirect()).open(request, timeout=12) as response:
            data = json.loads(response.read(1_000_000))
    except HTTPError as exc:
        if exc.code in (401, 403):
            raise SearchUnavailable("Tavily rejected the API key or account access. Check the local configuration.") from None
        if exc.code in (429, 432, 433, 434):
            raise SearchUnavailable("Tavily’s rate or account limit was reached. No automatic retry or paid fallback was used.") from None
        raise SearchUnavailable("Tavily couldn’t complete the search.") from None
    except (URLError, TimeoutError, ValueError):
        raise SearchUnavailable("Couldn’t reach Tavily or read its search response.") from None
    if not isinstance(data,dict) or not isinstance(data.get("results"),list):
        raise SearchUnavailable("Tavily returned an unexpected response.")
    found = []
    seen = set()
    for item in data["results"]:
        if not isinstance(item, dict):
            continue
        url = item.get("url")
        if not isinstance(url, str) or url in seen or not public_https_shape(url):
            continue
        seen.add(url)
        found.append({
            "id":uuid4().hex,
            "title":str(item.get("title") or urlsplit(url).hostname)[:160],
            "excerpt":str(item.get("content") or "")[:600],
            "url":url,
        })
        if len(found) >= 5:
            break
    return found
