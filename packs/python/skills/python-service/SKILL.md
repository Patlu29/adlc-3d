---
name: python-service
description: How to build a Python web service in an adlc project, covering the FastAPI project layout, Pydantic v2 models and validation, settings from the environment, errors, data access with SQLAlchemy 2, pytest tests mapped to acceptance criteria, typing with mypy, linting with ruff, dependency audit and common mistakes. Use when building or changing Python service code.
---

# Python services

These are the defaults for a Python service in an adlc project. `docs/architecture.md` wins where it says otherwise, and `docs/stack.json` gives the commands.

## Layout

```text
<workspace>/
  pyproject.toml            dependencies and tool settings (owned by the architect)
  app/
    main.py                 creates the FastAPI app and includes the routers
    settings.py             settings from the environment (pydantic-settings)
    routers/<area>.py       one router per area; thin: validate, call a service, return
    schemas/<area>.py       Pydantic request and response models
    services/<area>.py      business logic, no FastAPI imports, easy to unit test
    db.py                   engine and session factory, when there is a database
  tests/
    conftest.py             fixtures: the app, a test client, a clean database
    test_<area>.py          one test per acceptance criterion
```

## Endpoints

- Declare request and response models on every route (`response_model=` or a return type), so FastAPI validates both directions and the OpenAPI schema matches `docs/api.md`
- Use the status code the contract names (`status_code=201` for creation), and `HTTPException` with a short, stable `detail` for errors; never return stack traces
- Routers are thin. Put rules in `services/`, so they are tested without HTTP
- Keep handlers `async def` only when everything they await is async; a blocking call (most database drivers, `requests`) in an async handler stalls the server. Use `def` handlers for blocking work

## Models and validation

- Pydantic v2: `model_config = ConfigDict(extra="forbid")` on request models, so unknown fields are rejected rather than ignored
- Constrain inputs where the requirement does: `Field(min_length=1, max_length=200)`, `conint(ge=1)`, `EmailStr`, enums for fixed choices
- Separate request, response and database models; never return a database object directly

## Settings and secrets

- `pydantic-settings` reads configuration from environment variables; list each variable in `.env.example` (no values) and in `docs/deployment.md`
- No secret in code, tests, fixtures or default values. Tests set what they need through fixtures

## Data access

- SQLAlchemy 2 style: typed `Mapped[...]` columns, `select()` statements, a session per request through a dependency
- Parameters always bound, never formatted into SQL text
- Migrations with Alembic when the architecture has a database; never edit a migration that has run

## Python rules

These add to the core `code-rules` skill for Python files.

- Type every function signature; run `mypy` in strict mode where the project allows it. No `Any` in exported signatures, and no `cast()` used in place of validation
- No bare `except:` and no `except Exception: pass`. Catch the exceptions you can act on
- Every coroutine is awaited; background tasks are kept in a set and cancelled on shutdown. Cancel work that is no longer needed
- No `print()` for diagnostics: use `logging`, without secrets or personal data
- Never `eval`, `exec`, `pickle.loads` or `yaml.load` on untrusted data (use `yaml.safe_load`); never `subprocess` with `shell=True` and data in the command
- `assert` only in tests: Python drops asserts with `-O`

## Tests

- pytest with the framework's test client (`fastapi.testclient.TestClient`, or `httpx.AsyncClient` for async apps)
- Name each test after its story and criterion: `def test_us3_ac2_rejects_an_empty_title(client): ...`
- Cover the failure paths the criteria imply (validation errors, not found, not allowed), not only the happy path
- A clean database per test (transaction rolled back, or a temporary SQLite file); tests never depend on order
- Tests live in `tests/test_<area>.py`. Deterministic: no real network, a fixed clock and seed. `pytest.skip` and `xfail` give a reason; no focused runs left in

## Quality checks

Run the workspace's commands from `docs/stack.json`. With the defaults they are `ruff check`, `ruff format --check`, `mypy` and `pytest`, through `uv run`. Fix findings rather than silencing them; a `# noqa` or `# type: ignore` needs the rule and a reason on the same line.

## Self-review search

The plugin's review hook runs the same checks after each edit to a `.py` file. Run this before you report and check every hit in a file you changed:

```bash
grep -rnE "^\s*print\(|^\s*except\s*:|except\s+Exception.*:\s*pass|(^|[^.\w])(eval|exec)\(|#\s*noqa(\s|$)|#\s*type:\s*ignore(\s|$)|^\s*assert\s" --include='*.py' . 2>/dev/null
```

`assert` hits in test files are fine. A `# noqa` or `# type: ignore` needs the rule code in brackets or after a colon, and a reason.

## Security

- Validate every input with a model; reject, do not coerce, unexpected shapes
- Authentication and authorisation as dependencies on the routes that need them, checked in tests for both allowed and refused callers
- CORS lists exact origins, never `*` with credentials
- Run the profile's `audit` command (`pip-audit`) and report findings by severity

## Common mistakes

| Mistake | Fix |
|---|---|
| A blocking call inside `async def` | Make the handler `def`, or use an async client |
| Returning the ORM object | Return a response model |
| Business rules inside the router | Move them to `services/` and unit test them |
| `except Exception: pass` | Catch the specific error and return the contract's error |
| `print` for diagnostics | The `logging` module, without personal data or secrets |
| Tests that share a database | A clean database per test |
