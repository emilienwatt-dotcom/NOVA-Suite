
import sqlite3
import uuid
from pathlib import Path

# Database location
BASE_DIR = Path(__file__).resolve().parent.parent
DATABASE = BASE_DIR / "data" / "village.db"

# Make sure the data folder exists
DATABASE.parent.mkdir(parents=True, exist_ok=True)


# Database connection
def connect():
    return sqlite3.connect(DATABASE)


# Create database tables
def setup_database():
    with connect() as db:
        db.execute("""
            CREATE TABLE IF NOT EXISTS agents (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                model TEXT NOT NULL,
                provider TEXT NOT NULL,
                personality TEXT NOT NULL,
                role TEXT NOT NULL,
                instructions TEXT DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)


# Create a new agent
def create_agent(
    name,
    model,
    provider,
    personality,
    role,
    instructions=""
):
    required = {
        "name": name,
        "model": model,
        "provider": provider,
        "personality": personality,
        "role": role
    }

    for field, value in required.items():
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"{field.capitalize()} is required.")

    agent_id = str(uuid.uuid4())

    with connect() as db:
        db.execute("""
            INSERT INTO agents (
                id,
                name,
                model,
                provider,
                personality,
                role,
                instructions
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
        """, (
            agent_id,
            name.strip(),
            model.strip(),
            provider.strip(),
            personality.strip(),
            role.strip(),
            instructions.strip() if isinstance(instructions, str) else ""
        ))

    return agent_id


# Get all agents
def get_agents():
    with connect() as db:
        db.row_factory = sqlite3.Row

        rows = db.execute("""
            SELECT *
            FROM agents
            ORDER BY created_at ASC
        """).fetchall()

        return [dict(row) for row in rows]


# Get one agent
def get_agent(agent_id):
    with connect() as db:
        db.row_factory = sqlite3.Row

        row = db.execute("""
            SELECT *
            FROM agents
            WHERE id = ?
        """, (agent_id,)).fetchone()

        return dict(row) if row else None


# Update an agent
def update_agent(agent_id, **changes):
    allowed = {
        "name",
        "model",
        "provider",
        "personality",
        "role",
        "instructions"
    }

    clean_changes = {}

    for key, value in changes.items():
        if key not in allowed:
            continue

        if not isinstance(value, str):
            continue

        value = value.strip()

        if key != "instructions" and not value:
            raise ValueError(f"{key.capitalize()} cannot be empty.")

        clean_changes[key] = value

    if not clean_changes:
        return False

    columns = ", ".join(
        f"{column} = ?" for column in clean_changes
    )

    values = list(clean_changes.values())
    values.append(agent_id)

    with connect() as db:
        cursor = db.execute(
            f"UPDATE agents SET {columns} WHERE id = ?",
            values
        )

        return cursor.rowcount > 0


# Delete an agent
def delete_agent(agent_id):
    with connect() as db:
        cursor = db.execute("""
            DELETE FROM agents
            WHERE id = ?
        """, (agent_id,))

        return cursor.rowcount > 0


# Test database
if __name__ == "__main__":
    setup_database()

    print("NOVA AI VILLAGE")
    print("========================")
    print("Agent database ready!")

    agents = get_agents()

    print(f"Saved agents: {len(agents)}")

    for agent in agents:
        print(
            f"- {agent['name']} "
            f"({agent['provider']} / {agent['model']})"
        )
