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


MAX_MONTHLY_TOKENS = 100_000_000


def ai_unlimited():
    """Temporary group-wide override. Preserve saved quotas for later use."""
    return os.getenv("SHAY_UNLIMITED", "").strip() == "1"


def maximum_owner(user):
    from .auth import role

    name = os.getenv("SHAY_MAX_QUOTA_OWNER", "").strip()
    return bool(name and role(user) == "Owner" and user["username"].lower() == name.lower())


def monthly_tokens(user):
    if ai_unlimited():
        return None
    if maximum_owner(user):
        return MAX_MONTHLY_TOKENS
    limit = int(os.getenv("SHAY_MONTHLY_TOKENS", "200000"))
    return limit if user["token_limit"] is None else min(limit, user["token_limit"])


def check_quota_owner():
    """Confirm the intended override matches one existing owner, without logging identifiers."""
    import logging
    from .db import transaction

    if ai_unlimited():
        logging.getLogger("uvicorn.error").info("NYX AI: user quotas disabled for all accounts")
        return
    name = os.getenv("SHAY_MAX_QUOTA_OWNER", "").strip()
    if not name:
        return
    with transaction() as db:
        user = db.execute(
            "SELECT username,owner,admin,token_limit FROM users WHERE username=?", (name,)
        ).fetchone()
    log = logging.getLogger("uvicorn.error")
    if user and maximum_owner(user):
        log.info("NYX owner quota active: %d monthly tokens", monthly_tokens(user))
    else:
        log.warning("NYX owner quota inactive: no matching owner")
