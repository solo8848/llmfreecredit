#!/usr/bin/env python3
"""Try several free-tier, OpenAI-compatible providers in order.

Free tiers rate-limit (HTTP 429) and occasionally return 5xx. Instead of
failing, fall through to the next provider *you* have a key for. Keys come
from environment variables only — never hard-code or commit them.

Setup:
  1. Claim free tiers and get your own keys:
     https://llmfreecredit.com/?utm_source=github&utm_medium=readme
     (the fallback config generator there builds this chain for you:
      https://llmfreecredit.com/tools/fallback-config/?utm_source=github&utm_medium=readme)
  2. Replace each placeholder base_url / model below with the values from
     that provider's official docs, or override them via env vars.
  3. Export your keys, e.g.:
       export PROVIDER_A_API_KEY=...   # your own key
       export PROVIDER_B_API_KEY=...
  4. Run:  python3 examples/429-fallback.py "Say hello in one sentence"

Providers without a key set are skipped. A provider is only abandoned on
429 (rate limited), 5xx (provider error) or a network error; other 4xx
responses (bad key, bad model id, malformed request) raise immediately,
because the next provider would not fix a configuration mistake — fix the
placeholder values instead. No third-party packages required.
"""

import json
import os
import sys
import urllib.error
import urllib.request

# Placeholders on purpose: fill in each provider's OpenAI-compatible base
# URL and model id from its official docs (or set the *_BASE_URL / *_MODEL
# env vars). Order = preference; put your most generous free tier first.
PROVIDERS = [
    {
        "name": "provider-a",
        "base_url": os.environ.get("PROVIDER_A_BASE_URL", "https://provider-a.example.com/v1"),
        "api_key": os.environ.get("PROVIDER_A_API_KEY", ""),
        "model": os.environ.get("PROVIDER_A_MODEL", "model-id-from-provider-docs"),
    },
    {
        "name": "provider-b",
        "base_url": os.environ.get("PROVIDER_B_BASE_URL", "https://provider-b.example.com/v1"),
        "api_key": os.environ.get("PROVIDER_B_API_KEY", ""),
        "model": os.environ.get("PROVIDER_B_MODEL", "model-id-from-provider-docs"),
    },
    {
        "name": "provider-c",
        "base_url": os.environ.get("PROVIDER_C_BASE_URL", "https://provider-c.example.com/v1"),
        "api_key": os.environ.get("PROVIDER_C_API_KEY", ""),
        "model": os.environ.get("PROVIDER_C_MODEL", "model-id-from-provider-docs"),
    },
]

RETRYABLE_STATUS = {429, 500, 502, 503, 504}


def chat(prompt: str, providers=PROVIDERS, timeout: float = 60.0) -> str:
    """Return the first successful reply, falling through on 429/5xx."""
    usable = [p for p in providers if p["api_key"]]
    if not usable:
        raise RuntimeError(
            "No API keys set. Export at least one of "
            "PROVIDER_A_API_KEY / PROVIDER_B_API_KEY / PROVIDER_C_API_KEY "
            "(your own keys from providers you claimed)."
        )

    last_error = None
    for provider in usable:
        payload = json.dumps({
            "model": provider["model"],
            "messages": [{"role": "user", "content": prompt}],
        }).encode()
        request = urllib.request.Request(
            provider["base_url"].rstrip("/") + "/chat/completions",
            data=payload,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {provider['api_key']}",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                body = json.load(response)
            return body["choices"][0]["message"]["content"]
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", "replace")[:300]
            if exc.code not in RETRYABLE_STATUS:
                raise RuntimeError(
                    f"{provider['name']} returned HTTP {exc.code} (not retryable): {detail}"
                ) from exc
            print(f"{provider['name']}: HTTP {exc.code}, trying next provider…",
                  file=sys.stderr)
            last_error = exc
        except urllib.error.URLError as exc:
            print(f"{provider['name']}: network error ({exc.reason}), "
                  "trying next provider…", file=sys.stderr)
            last_error = exc

    raise RuntimeError(
        f"All {len(usable)} provider(s) failed with 429/5xx or network "
        f"errors. Last error: {last_error}"
    )


if __name__ == "__main__":
    prompt = " ".join(sys.argv[1:]) or "Say hello in one sentence."
    try:
        print(chat(prompt))
    except RuntimeError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        sys.exit(1)
