"""HTTP entry point: controlled IDs and a closed proof language, never arbitrary programs."""

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.responses import PlainTextResponse
from backend.catalog import Catalog, load_catalog
from backend.frontend_build import FrontendBuildError, ensure_frontend

from backend.lean_interface import ROOT, LeanBackendError, LeanInterface
from backend.level_loader import load_levels
from backend.logic_adapter import LogicAdapter, UnknownModuleError
from backend.models import Atlas, CheckRequest, CheckResult, Colors, Level, InstallMethodRequest, ControlledCodeRequest
from backend.tree_adapter import check_tree, InvalidTreeAction
from backend.models import ReferenceTreeRequest
from backend.code_adapter import check_code, validated_reference, InvalidProofCode, ReferenceTreeRequired


@asynccontextmanager
async def lifespan(app: FastAPI):
    ensure_frontend(ROOT / "frontend", startup=True)
    app.state.adapter = LogicAdapter(load_levels(ROOT / "levels"), LeanInterface())
    app.state.colors = Colors.model_validate_json((ROOT / "config" / "colors.json").read_text())
    app.state.catalog = load_catalog(ROOT / "config" / "chapters.json", set(app.state.adapter.levels))
    app.state.atlas = Atlas.model_validate_json((ROOT / "config" / "atlas.json").read_text())
    for level in app.state.adapter.levels.values():
        if level.tree and level.tree.goalVisualTypeKey and level.tree.goalVisualTypeKey not in app.state.colors.typeColors:
            raise ValueError("Unknown tree goal color reference")
        for tutorial in (level.tutorial, level.introduction):
            if tutorial:
                for card in tutorial.cards:
                    if card.category == "type" and card.visualTypeKey not in app.state.colors.typeColors:
                        raise ValueError("Unknown tutorial type color reference")
                    if card.category == "proof" and "proof" not in app.state.colors.categoryColors:
                        raise ValueError("Missing tutorial proof color")
    for group in app.state.atlas.groups:
        for item in [group, *group.entries]:
            if item.visualTypeKey not in app.state.colors.typeColors:
                raise ValueError(f"Unknown atlas color key: {item.visualTypeKey}")
    yield


app = FastAPI(title="Lean Logic Adapter", lifespan=lifespan, docs_url=None, redoc_url=None)


@app.middleware("http")
async def disable_frontend_cache(request: Request, call_next):
    response = await call_next(request)
    if request.url.path == "/" or request.url.path.startswith(("/assets/", "/styles/")):
        response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
    return response


app.mount("/assets", StaticFiles(directory=ROOT / "frontend" / "dist", check_dir=False), name="assets")
app.mount("/styles", StaticFiles(directory=ROOT / "frontend" / "styles"), name="styles")


@app.get("/", include_in_schema=False)
def index():
    try:
        ensure_frontend(ROOT / "frontend")
    except FrontendBuildError as exc:
        return JSONResponse(status_code=503, content={"error": {
            "code": "FRONTEND_BUILD_FAILED", "message": str(exc),
        }})
    return FileResponse(ROOT / "frontend" / "index.html")


@app.get("/api/levels/{level_id}", response_model=Level)
def get_level(level_id: str, request: Request):
    level = request.app.state.adapter.levels.get(level_id)
    if level is None:
        raise UnknownModuleError("未找到指定关卡。")
    if level.code and level.code.referenceLevelId:
        source = request.app.state.adapter.levels[level.code.referenceLevelId]
        code = level.code.model_copy(update={
            "allowedMethods": source.tree.methods,
            "testReferenceSteps": level.code.testReferenceSteps if request.app.state.catalog.unlockAll else [],
        })
        return level.model_copy(update={"code": code})
    return level


@app.get("/api/colors", response_model=Colors)
def get_colors(request: Request):
    return request.app.state.colors


@app.get("/api/atlas", response_model=Atlas)
def get_atlas(request: Request):
    return request.app.state.atlas


@app.get("/api/levels/{level_id}/content", response_class=PlainTextResponse)
def get_content(level_id: str, request: Request):
    level = request.app.state.adapter.levels.get(level_id)
    if level is None or level.kind != "markdown" or not level.markdownFile:
        raise UnknownModuleError("未找到 Markdown 关卡正文。")
    base = (ROOT / "levels").resolve()
    path = (base / level.markdownFile).resolve()
    if not path.is_relative_to(base) or not path.is_file():
        raise UnknownModuleError("未找到 Markdown 关卡正文。")
    return PlainTextResponse(path.read_text(encoding="utf-8"), media_type="text/markdown")


def proof_not_configured():
    return JSONResponse(status_code=501, content={"error": {
        "code": "PROOF_ENGINE_NOT_CONFIGURED", "message": "证明执行器尚未配置，本次未执行检查。",
    }})


@app.post("/api/levels/{level_id}/tree/apply")
def install_method(level_id: str, body: InstallMethodRequest, request: Request):
    level = request.app.state.adapter.levels.get(level_id)
    if level is None or level.kind != "tree" or level.tree is None:
        raise UnknownModuleError("树形题目尚未配置。")
    if level.tree.engine == "lean":
        return check_tree(level, [*body.steps, body], request.app.state.adapter.lean)
    if body.targetId != level.tree.rootGoal.id or not any(m.id == body.methodId for m in level.tree.methods):
        raise UnknownModuleError("未找到指定目标或可用方法。")
    return proof_not_configured()


@app.get("/api/levels/{level_id}/tree/state")
def initial_tree_state(level_id: str, request: Request):
    level = request.app.state.adapter.levels.get(level_id)
    if level is None or level.kind != "tree" or level.tree is None:
        raise UnknownModuleError("未找到树形题目。")
    if level.tree.engine != "lean":
        return proof_not_configured()
    return check_tree(level, [], request.app.state.adapter.lean)


@app.exception_handler(InvalidTreeAction)
async def handle_tree_error(_request: Request, exc: InvalidTreeAction):
    return JSONResponse(status_code=422, content={"error": {"code": "INVALID_TREE_ACTION", "message": str(exc)}})


@app.post("/api/levels/{level_id}/code/check")
def check_controlled_code(level_id: str, body: ControlledCodeRequest, request: Request):
    level = request.app.state.adapter.levels.get(level_id)
    if level is None or level.kind != "code" or level.code is None:
        raise UnknownModuleError("代码题目尚未配置。")
    if level.code.engine == "lean" and level.code.goal:
        return check_code(level, body.source, [], request.app.state.adapter.lean)
    if level.code.engine == "lean" and level.code.referenceLevelId:
        source = request.app.state.adapter.levels[level.code.referenceLevelId]
        return check_code(source, body.source, body.referenceSteps, request.app.state.adapter.lean)
    return proof_not_configured()


@app.post("/api/levels/{level_id}/code/reference")
def get_reference_tree(level_id: str, body: ReferenceTreeRequest, request: Request):
    level = request.app.state.adapter.levels.get(level_id)
    if level is None or level.code is None or not level.code.referenceLevelId:
        raise UnknownModuleError("未找到关联的证明树。")
    source = request.app.state.adapter.levels[level.code.referenceLevelId]
    lean = request.app.state.adapter.lean
    return {"level": source, "state": validated_reference(source, body.steps, lean),
            "initial": check_tree(source, [], lean)}


@app.exception_handler(InvalidProofCode)
async def handle_code_error(_request: Request, exc: InvalidProofCode):
    return JSONResponse(status_code=422, content={"error": {"code": "INVALID_PROOF_CODE", "message": str(exc)}})


@app.exception_handler(ReferenceTreeRequired)
async def handle_reference_error(_request: Request, exc: ReferenceTreeRequired):
    return JSONResponse(status_code=409, content={"error": {"code": "REFERENCE_TREE_REQUIRED", "message": str(exc)}})


@app.get("/api/chapters", response_model=Catalog)
def get_chapters(request: Request):
    return request.app.state.catalog


@app.get("/api/levels/{level_id}/introduction", response_class=PlainTextResponse)
def get_introduction(level_id: str, request: Request):
    if level_id not in request.app.state.adapter.levels:
        raise UnknownModuleError("未找到指定关卡。")
    # Only configured IDs reach this path, never a browser-supplied filename.
    path = ROOT / "levels" / "introductions" / f"{level_id}.md"
    if not path.is_file():
        raise UnknownModuleError("未找到关卡介绍文件。")
    return PlainTextResponse(path.read_text(encoding="utf-8"), media_type="text/markdown")


@app.exception_handler(LeanBackendError)
async def handle_lean_error(_request: Request, exc: LeanBackendError):
    status = 504 if exc.code == "LEAN_TIMEOUT" else 503 if exc.code == "LEAN_UNAVAILABLE" else 502
    return JSONResponse(status_code=status, content={"error": {"code": exc.code, "message": str(exc)}})


@app.exception_handler(UnknownModuleError)
async def handle_unknown_module(_request: Request, exc: UnknownModuleError):
    return JSONResponse(status_code=404, content={"error": {"code": "UNKNOWN_MODULE", "message": str(exc)}})


@app.post("/api/check", response_model=CheckResult)
def check(request_body: CheckRequest, request: Request) -> CheckResult:
    return request.app.state.adapter.check(request_body)

