import json
import os
import sqlite3
import urllib.request
import urllib.error


def _load_env_file():
    """Load ENV_FILE or local .env into os.environ without overwriting existing OS env vars."""
    env_file = os.environ.get('ENV_FILE', '').strip()
    candidates = []
    if env_file:
        candidates.append(env_file if os.path.isabs(env_file) else os.path.abspath(os.path.join(os.path.dirname(__file__), env_file)))
    else:
        candidates.append(os.path.abspath(os.path.join(os.path.dirname(__file__), '.env')))

    for path in candidates:
        if not os.path.exists(path):
            continue
        with open(path, 'r', encoding='utf-8') as f:
            for line in f:
                raw = line.strip()
                if not raw or raw.startswith('#') or '=' not in raw:
                    continue
                k, v = raw.split('=', 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if k and k not in os.environ:
                    os.environ[k] = v
        break


_load_env_file()

_raw_db_path = os.environ.get('DB_PATH', '').strip()
if _raw_db_path:
    DB_PATH = _raw_db_path if os.path.isabs(_raw_db_path) else os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'server', _raw_db_path))
else:
    DB_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'server', 'data', 'restaurant.db'))


class TursoRow:
    """Drop-in replacement for sqlite3.Row supporting dict(r), tuple(r), r['col'], and r[idx]."""

    def __init__(self, cols, values):
        self._cols = cols
        self._values = values
        self._map = dict(zip(cols, values))

    def keys(self):
        return self._cols

    def __iter__(self):
        return iter(self._values)

    def __len__(self):
        return len(self._values)

    def __getitem__(self, key):
        if isinstance(key, (int, slice)):
            return self._values[key]
        return self._map[key]


def _encode_arg(val):
    if val is None:
        return {"type": "null"}
    if isinstance(val, bool):
        return {"type": "integer", "value": "1" if val else "0"}
    if isinstance(val, int):
        return {"type": "integer", "value": str(val)}
    if isinstance(val, float):
        return {"type": "float", "value": float(val)}
    return {"type": "text", "value": str(val)}


def _decode_cell(cell):
    ctype = cell.get("type")
    if ctype == "null" or ctype is None:
        return None
    if ctype == "integer":
        return int(cell["value"])
    if ctype == "float":
        return float(cell["value"])
    return cell.get("value")


class TursoCursor:
    def __init__(self, base_url, auth_token):
        self._url = f"{base_url.rstrip('/')}/v2/pipeline"
        self._token = auth_token
        self._rows = []

    def execute(self, sql, params=()):
        stmt = {"sql": sql}
        if params:
            stmt["args"] = [_encode_arg(p) for p in params]

        payload = json.dumps({
            "requests": [
                {"type": "execute", "stmt": stmt},
                {"type": "close"}
            ]
        }).encode("utf-8")

        req = urllib.request.Request(
            self._url,
            data=payload,
            headers={
                "Authorization": f"Bearer {self._token}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            body = json.loads(resp.read().decode("utf-8"))

        first = (body.get("results") or [{}])[0]
        if first.get("type") == "error":
            err = first.get("error", {}).get("message", "Turso query failed")
            raise RuntimeError(f"Turso error: {err}")

        result = first.get("response", {}).get("result", {})
        cols = [c.get("name") for c in result.get("cols", [])]
        raw_rows = result.get("rows", [])
        self._rows = [
            TursoRow(cols, [_decode_cell(cell) for cell in raw_row])
            for raw_row in raw_rows
        ]
        return self

    def fetchone(self):
        return self._rows[0] if self._rows else None

    def fetchall(self):
        return list(self._rows)


class TursoConnection:
    def __init__(self, raw_url, auth_token):
        if raw_url.startswith("libsql://"):
            raw_url = "https://" + raw_url[len("libsql://"):]
        self._base_url = raw_url
        self._token = auth_token

    def cursor(self):
        return TursoCursor(self._base_url, self._token)

    def close(self):
        pass


def get_db_connection():
    turso_url = os.environ.get("TURSO_DATABASE_URL", "").strip()
    turso_token = os.environ.get("TURSO_AUTH_TOKEN", "").strip()

    if turso_url and turso_token:
        return TursoConnection(turso_url, turso_token)

    # Local dev fallback: URI with mode=ro alongside Node SQLite WAL
    conn = sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True, timeout=5.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn
