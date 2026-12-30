import asyncio
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.exceptions import RequestValidationError

from . import auth, workspace, assistant, feed, oracle, push, resources, extras, accounts, calendar_view, schedule_edits
from .db import migrate, ROOT
from .ai_probe import check_primary_route
from .room_ai import check_room_style
from .ai_config import check_quota_owner
from . import auto_attendance, room, profiles, rankings, substitutions, weather
from . import advice, alerts, personal_rail, rail_watch


@asynccontextmanager
async def lifespan(app):
    auth.origin()
    migrate()
    check_quota_owner()
    personal_rail.check()
    check_room_style()
    warmup = asyncio.create_task(weather.cache.get()) if os.getenv("RAILWAY_SERVICE_ID") else None
    trains = asyncio.create_task(rail_watch.scheduler())
    timetable = asyncio.create_task(substitutions.scheduler())
    attendance = asyncio.create_task(auto_attendance.scheduler())
    push.prepare()
    job = asyncio.create_task(oracle.scheduler())
    mailing = asyncio.create_task(push.scheduler())
    probe = asyncio.create_task(check_primary_route())
    try:
        yield
    finally:
        if warmup:
            warmup.cancel()
            await asyncio.gather(warmup, return_exceptions=True)
        trains.cancel()
        timetable.cancel()
        attendance.cancel()
        probe.cancel()
        job.cancel()
        mailing.cancel()
        await asyncio.gather(job, mailing, probe, attendance, timetable, trains, return_exceptions=True)


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(auth.router)
app.include_router(weather.router)
app.include_router(room.router)
app.include_router(profiles.router)
app.include_router(rankings.router)
app.include_router(accounts.router)
app.include_router(workspace.router)
app.include_router(calendar_view.router)
app.include_router(schedule_edits.router)
app.include_router(assistant.router)
app.include_router(advice.router)
app.include_router(feed.router)
app.include_router(oracle.router)
app.include_router(alerts.router)
app.include_router(push.router)
app.include_router(resources.router)
app.include_router(extras.router)



@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    # Validation errors can contain submitted credentials. Only return field names.
    return JSONResponse(
        {
            "detail": "Проверь поля формы: "
            + ", ".join(".".join(map(str, e["loc"][1:])) for e in exc.errors())
        },
        422,
    )


@app.middleware("http")
async def boundary(request: Request, call_next):
    api = request.url.path.startswith("/api/")
    if api and request.method not in {"GET", "HEAD", "OPTIONS"}:
        if request.headers.get("origin") != auth.origin():
            return JSONResponse({"detail": "Недопустимый источник запроса"}, 403)
        if request.headers.get("content-type", "").split(";")[0] != "application/json":
            return JSONResponse({"detail": "Требуется JSON"}, 415)
        limit = 4_220_000 if request.url.path == "/api/room" else 750_000
        size = 0
        async for chunk in request.stream():
            size += len(chunk)
            if size > limit:
                return JSONResponse({"detail": "Слишком большой запрос"}, 413)
            if not hasattr(request.state, "payload"):
                request.state.payload = bytearray()
            request.state.payload.extend(chunk)
        request._body = bytes(getattr(request.state, "payload", b""))
    result = await call_next(request)
    result.headers["X-Content-Type-Options"] = "nosniff"
    result.headers["Referrer-Policy"] = "no-referrer"
    result.headers["X-Frame-Options"] = "DENY"
    if api or request.url.path.startswith("/account"):
        result.headers["Cache-Control"] = "no-store"
    elif request.url.path.startswith("/assets/") and result.status_code in (200, 304):
        # Vite fingerprints this directory. The HTML, worker and API remain uncached.
        result.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    if request.url.path.startswith("/account"):
        result.headers["Content-Security-Policy"] = (
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
        )
    return result


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/")
@app.get("/index.html")
@app.get("/preview/")
@app.get("/preview/app.html")
@app.get("/preview/index.html")
@app.get("/account")
def account():
    return RedirectResponse("/account/")


def mount_static():
    app.mount(
        "/",
        GZipMiddleware(
            StaticFiles(directory=ROOT / "dist", html=True, check_dir=False),
            minimum_size=768, compresslevel=5,
        ),
        name="application",
    )


mount_static()
