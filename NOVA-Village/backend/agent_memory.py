"""Small, opt-in-to-use local histories keyed by a stable NOVA agent ID."""
from contextlib import contextmanager
from hashlib import sha256
from pathlib import Path
import re
import sqlite3

MEMORY_ROOT = Path(__file__).resolve().parents[2] / "NOVA-Ubuntu" / "agent-memory"
MAX_ENTRIES = 500
MAX_TEXT = 1800
MAX_RECENT = 100

_SENSITIVE = re.compile(r"""
    \b(?:tvly-(?:dev|prod|test)-[a-z0-9_-]+|hf_[a-z0-9]{8,}|sk-[a-z0-9_-]{8,}|
        gh[pousr]_[a-z0-9]{8,}|github_pat_[a-z0-9_]{8,}|AIza[a-z0-9_-]{20,}|
        xox[baprs]-[a-z0-9-]{8,}|AKIA[A-Z0-9]{16}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)
    |-----BEGIN [A-Z ]*PRIVATE KEY-----
    |\b(?:password|passwd|passphrase|api[ _-]*key|token|client[ _-]*secret|authorization|credentials?)\b
    |\b(?:set-cookie|cookie|bearer)\b
    |https?://[^/\s]+:[^@\s]+@
""", re.I | re.X)
_FIELD = re.compile(r"[a-z][a-z0-9_-]{0,39}\Z")


def _validate_id(agent_id):
    if not isinstance(agent_id, str) or not agent_id.strip() or len(agent_id) > 180:
        raise ValueError("A valid stable agent ID is required.")


def path_for(agent_id):
    _validate_id(agent_id)
    key = sha256(agent_id.encode("utf-8")).hexdigest()
    return MEMORY_ROOT / f"{key}.sqlite"


def safe_text(text):
    """Reject credential-bearing entries entirely; never log the rejected value."""
    if not isinstance(text, str):
        raise TypeError("Agent memory text must be a string.")
    text = text.replace("\x00", "").strip()
    if not text or _SENSITIVE.search(text):
        return None
    return text[:MAX_TEXT]


def village_chat_text(role, text):
    # Persist the existence of sensitive or raw-input requests without
    # exporting their payloads into shared cross-app memory.
    if safe_text(text) is None:
        return "[Sensitive chat text omitted.]"
    if role == "user" and re.search(
        r"\b(?:type|write|paste|append|dictate|enter)\b.{0,120}\b"
        r"(?:notepad|terminal|field|input|textbox|text box|desktop|nova[ -]?os)\b"
        r"|\b(?:desktop|nova[ -]?os)\b.{0,100}\b(?:type|paste|append|write|enter)\b",
        text, re.I | re.S,
    ):
        return "[Desktop input request; text omitted.]"
    return text


def _validate_field(field, name):
    if not isinstance(field, str) or not _FIELD.fullmatch(field):
        raise ValueError(f"Invalid memory {name}.")


@contextmanager
def _connection(path):
    db = sqlite3.connect(path, timeout=5, uri=isinstance(path, str) and path.startswith("file:"))
    try:
        with db:
            yield db
    finally:
        db.close()


def _setup(db):
    db.execute("""CREATE TABLE IF NOT EXISTS entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, role TEXT NOT NULL,
        text TEXT NOT NULL, event_key TEXT UNIQUE,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )""")
    db.execute("""CREATE TABLE IF NOT EXISTS migration_state (
        name TEXT PRIMARY KEY, last_row INTEGER NOT NULL
    )""")


def _prune(db):
    db.execute("""DELETE FROM entries WHERE id IN (
        SELECT id FROM entries ORDER BY id DESC LIMIT -1 OFFSET ?
    )""", (MAX_ENTRIES,))


def append(agent_id: str, source: str, role: str, text: str, *, event_key=None) -> None:
    path = path_for(agent_id)
    _validate_field(source, "source")
    _validate_field(role, "role")
    text = safe_text(text)
    if text is None:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with _connection(path) as db:
        _setup(db)
        db.execute("INSERT OR IGNORE INTO entries(source, role, text, event_key) VALUES (?, ?, ?, ?)",
                   (source, role, text, event_key))
        _prune(db)


def recent(agent_id: str, limit: int = 20, sources=None) -> list[dict]:
    path = path_for(agent_id)
    limit = min(MAX_RECENT, max(0, int(limit)))
    if not limit or not path.is_file():
        return []
    if isinstance(sources, str):
        sources = [sources]
    where, parameters = "", []
    if sources is not None:
        parameters = list(dict.fromkeys(sources))
        if not parameters:
            return []
        for source in parameters:
            _validate_field(source, "source")
        where = f"WHERE source IN ({','.join('?' for _ in parameters)})"
    with _connection(path) as db:
        _setup(db)
        db.row_factory = sqlite3.Row
        rows = db.execute(f"""SELECT id, source, role, text, created_at FROM entries
                              {where} ORDER BY id DESC LIMIT ?""",
                          [*parameters, limit]).fetchall()
        return [dict(row) for row in reversed(rows)]


def backfill_village(agent_id: str, legacy_database: Path) -> None:
    """Copy only recent individual-chat rows, recording progress per agent."""
    path = path_for(agent_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    with _connection(path) as target:
        _setup(target)
        # Serialize the migration with concurrent writers before reading its checkpoint.
        target.execute("BEGIN IMMEDIATE")
        state = target.execute(
            "SELECT last_row FROM migration_state WHERE name='village-chat'"
        ).fetchone()
        # Read-only URI ensures the legacy chat database is never altered here.
        uri = Path(legacy_database).resolve().as_uri() + "?mode=ro"
        with _connection(uri) as origin:
            rows = origin.execute("""SELECT rowid, id, role, content, created_at FROM agent_conversations
                WHERE agent_id=? AND rowid>? ORDER BY rowid DESC LIMIT ?""",
                (agent_id, state[0] if state else 0, MAX_ENTRIES)).fetchall()
        if not rows:
            return
        for _, key, role, content, created_at in reversed(rows):
            text = safe_text(village_chat_text(role, content))
            if text is not None and role in ("user", "assistant"):
                target.execute("""INSERT OR IGNORE INTO entries(source, role, text, event_key, created_at)
                                  VALUES ('village-chat', ?, ?, ?, ?)""",
                               (role, text, "village:" + key, created_at or "unknown"))
        target.execute("""INSERT INTO migration_state(name, last_row) VALUES ('village-chat', ?)
                          ON CONFLICT(name) DO UPDATE SET last_row=excluded.last_row""", (rows[0][0],))
        _prune(target)
