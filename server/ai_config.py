"""Model identifiers safe to expose to chat users. Credentials stay on the server."""

import os

PROVIDERS = {
    "openai": "https://api.openai.com/v1",
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai",
    "openrouter": "https://openrouter.ai/api/v1",
}


def default_provider():
    return os.getenv("SHAY_PROVIDER", "openai").strip().lower()


def available_models():
    choices = []
    for provider in sorted(PROVIDERS, key=lambda p: p != default_provider()):
        prefix = "SHAY_" + provider.upper()
        if not os.getenv(prefix + "_KEY", "").strip():
            continue
        models = os.getenv(prefix + "_MODELS", "").split(",")
        for model in dict.fromkeys(m.strip() for m in models if m.strip()):
            choices.append({"provider": provider, "model": model})
    return choices
