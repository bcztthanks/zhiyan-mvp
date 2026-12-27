from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from . import config, db
from .routers import analysis, annotations, sessions, strategies
from .schemas import Health


@asynccontextmanager
async def lifespan(app):
    db.initialize()
    yield


app = FastAPI(title="智言", lifespan=lifespan)


@app.exception_handler(RequestValidationError)
async def invalid_request(request: Request, exc: RequestValidationError):
    error = exc.errors()[0]
    location = ".".join(map(str, error["loc"]))
    return JSONResponse({"detail": f"请求参数无效（{location}）：{error['msg']}"}, status_code=422)


@app.get("/api/health")
def health() -> Health:
    return Health(llm_provider=config.provider(), ffmpeg_available=bool(config.FFMPEG))


for router in (sessions.router, analysis.router, annotations.router, strategies.router):
    app.include_router(router, prefix="/api")
