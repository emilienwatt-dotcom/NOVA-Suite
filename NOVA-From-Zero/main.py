
from flask import Flask, render_template, jsonify, request
from werkzeug.utils import secure_filename
from brain.neural_network import NOVABrain
from brain.academy import train_library, test_library, test_text
from conversation.engine import dialogue_prompt, train_conversations
from patterns import patterns_bp
from tutors import create_blueprint as create_tutor_blueprint
from pathlib import Path
import sqlite3
import json
import os
import torch
import psutil
import threading

app = Flask(__name__)
app.register_blueprint(patterns_bp)

BASE_DIR = Path(__file__).resolve().parent
DATABASE = BASE_DIR / "data" / "nova.db"
BRAIN_FILE = BASE_DIR / "brain" / "nova_brain.pth"
LEARNING_DIR = BASE_DIR / "learning_materials"
CONVERSATION_DIR = BASE_DIR / "conversation"
TEST_FILE = BASE_DIR / "data" / "alphabet_test.txt"

LEARNING_DIR.mkdir(parents=True, exist_ok=True)
CONVERSATION_DIR.mkdir(parents=True, exist_ok=True)

LEARNING_DIR.mkdir(parents=True, exist_ok=True)

app.config["MAX_CONTENT_LENGTH"] = 5 * 1024 * 1024

ALLOWED_EXTENSIONS = {".txt"}

brain_lock = threading.Lock()

# A fresh source checkout does not include anyone's trained checkpoint.
brain = NOVABrain()
if BRAIN_FILE.is_file():
    brain.load_state_dict(torch.load(BRAIN_FILE, map_location="cpu", weights_only=True))
brain.eval()

process = psutil.Process(os.getpid())

# NOVA LEARNING HISTORY DATABASE
def initialize_learning_history():
    DATABASE.parent.mkdir(parents=True, exist_ok=True)

    with sqlite3.connect(DATABASE) as connection:
        connection.execute("""
            CREATE TABLE IF NOT EXISTS learning_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                filename TEXT NOT NULL,
                characters INTEGER NOT NULL,
                epochs INTEGER NOT NULL,
                batches INTEGER NOT NULL,
                loss REAL NOT NULL,
                trained_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """)

        connection.execute("""
            CREATE TABLE IF NOT EXISTS latest_training_report (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                payload TEXT NOT NULL
            )
        """)

    print("NOVA Learning History database is ready!")


initialize_learning_history()



# SAVE A COMPLETED CONVERSATION TRAINING SESSION
def record_learning_session(filename, result):
    with sqlite3.connect(DATABASE) as connection:
        connection.execute("""
            INSERT INTO learning_history
            (filename, characters, epochs, batches, loss)
            VALUES (?, ?, ?, ?, ?)
        """, (
            filename,
            result["characters"],
            result["epochs"],
            result["batches"],
            result["loss"]
        ))


# GET NOVA'S LEARNING HISTORY
@app.route("/api/learning-history", methods=["GET"])
def get_learning_history():
    with sqlite3.connect(DATABASE) as connection:
        connection.row_factory = sqlite3.Row

        total_sessions = connection.execute("""
            SELECT COUNT(*) FROM learning_history
        """).fetchone()[0]

        files = connection.execute("""
            SELECT
                filename,
                COUNT(*) AS training_count,
                MAX(trained_at) AS last_trained,
                MIN(loss) AS best_loss,
                MAX(loss) AS latest_loss
            FROM learning_history
            GROUP BY filename
            ORDER BY last_trained DESC
        """).fetchall()

        sessions = connection.execute("""
            SELECT *
            FROM learning_history
            ORDER BY id DESC
            LIMIT 20
        """).fetchall()

    return jsonify({
        "total_sessions": total_sessions,
        "files": [dict(row) for row in files],
        "sessions": [dict(row) for row in sessions]
    })


# CHECK ALLOWED FILE TYPES
def allowed_file(filename):
    return Path(filename).suffix.lower() in ALLOWED_EXTENSIONS


@app.route("/")
def home():
    return render_template("index.html")


@app.route("/api/status")
def status():
    parameters = sum(p.numel() for p in brain.parameters())

    memory_count = 0
    training_count = 0

    if DATABASE.exists():
        with sqlite3.connect(DATABASE) as connection:
            memory_count = connection.execute(
                "SELECT COUNT(*) FROM memories"
            ).fetchone()[0]

            training_count = connection.execute(
                "SELECT COUNT(*) FROM training_log"
            ).fetchone()[0]

    return jsonify({
        "parameters": parameters,
        "ram_mb": round(process.memory_info().rss / 1024 / 1024, 2),
        "memories": memory_count,
        "training_steps": training_count,
        "status": "Online"
    })


# LIST AVAILABLE TEACHING DOCUMENTS
@app.route("/api/lessons", methods=["GET"])
def list_lessons():
    lessons = []

    for file in sorted(LEARNING_DIR.glob("*.txt")):
        lessons.append({
            "name": file.name,
            "size": file.stat().st_size
        })

    return jsonify({"lessons": lessons})


# UPLOAD A NEW TEACHING DOCUMENT
@app.route("/api/lessons/upload", methods=["POST"])
def upload_lesson():
    if "file" not in request.files:
        return jsonify({"error": "No file was selected."}), 400

    uploaded_file = request.files["file"]

    if not uploaded_file.filename:
        return jsonify({"error": "Please select a file."}), 400

    filename = secure_filename(uploaded_file.filename)

    if not filename or not allowed_file(filename):
        return jsonify({
            "error": "Only .txt files are supported right now."
        }), 400

    destination = LEARNING_DIR / filename

    if destination.exists():
        return jsonify({
            "error": "A lesson with that filename already exists."
        }), 409

    content = uploaded_file.read()

    if not content:
        return jsonify({"error": "The file is empty."}), 400

    try:
        content.decode("utf-8")
    except UnicodeDecodeError:
        return jsonify({
            "error": "Please upload a UTF-8 text file."
        }), 400

    destination.write_bytes(content)

    return jsonify({
        "success": True,
        "message": "Teaching document uploaded!",
        "filename": filename
    })


# Called with brain_lock held so nothing can change the weights between scores.
def train_with_report(label, train, *args, **kwargs):
    benchmark = None
    before = None
    report = {"available": False, "training": label}
    try:
        benchmark = TEST_FILE.read_text(encoding="utf-8")
        before = test_text(brain, benchmark, TEST_FILE.name, include_samples=True)
    except Exception:
        app.logger.exception("NOVA training baseline unavailable")

    result = train(*args, **kwargs)

    if before is not None:
        try:
            after = test_text(brain, benchmark, TEST_FILE.name, include_samples=True)
            report = {
                "available": True,
                "training": label,
                "before": before,
                "after": after,
                "delta_points": round((after["correct"] - before["correct"]) * 100 / before["total"], 2),
            }
        except Exception:
            app.logger.exception("NOVA post-training comparison unavailable")

    try:
        with sqlite3.connect(DATABASE) as connection:
            connection.execute(
                "INSERT OR REPLACE INTO latest_training_report (id, payload) VALUES (1, ?)",
                (json.dumps(report),),
            )
    except sqlite3.Error:
        app.logger.exception("Could not save NOVA training comparison")
        report["saved"] = False

    return result, report


@app.get("/api/training-report")
def get_training_report():
    with sqlite3.connect(DATABASE) as connection:
        row = connection.execute("SELECT payload FROM latest_training_report WHERE id = 1").fetchone()
    return jsonify({"report": json.loads(row[0]) if row else None})


# TRAIN NOVA ON THE ACADEMY LIBRARY
@app.route("/api/lessons/learn", methods=["POST"])
def learn_lessons():
    if not brain_lock.acquire(blocking=False):
        return jsonify({
            "success": False,
            "error": "NOVA is already busy. Please wait."
        }), 409

    try:
        result, report = train_with_report(
            "Teaching library", train_library,
            brain,
            LEARNING_DIR,
            BRAIN_FILE
        )

        return jsonify({
            "success": True,
            "message": "NOVA has completed his training!",
            "training_report": report,
            "results": result
        })

    except Exception as error:
        print("NOVA training error:", error)

        return jsonify({
            "success": False,
            "error": str(error)
        }), 500

    finally:
        brain_lock.release()

# LIST NOVA'S CONVERSATION FILES
@app.route("/api/conversations", methods=["GET"])
def list_conversations():
    conversations = []

    for file in sorted(CONVERSATION_DIR.glob("*.txt")):
        conversations.append({
            "name": file.name,
            "size": file.stat().st_size
        })

    return jsonify({
        "conversations": conversations,
        "count": len(conversations)
    })

# UPLOAD A CONVERSATION LESSON
@app.route("/api/conversations/upload", methods=["POST"])
def upload_conversation():
    if "file" not in request.files:
        return jsonify({"error": "No file was selected."}), 400

    uploaded_file = request.files["file"]

    if not uploaded_file.filename:
        return jsonify({"error": "Please select a file."}), 400

    filename = secure_filename(uploaded_file.filename)

    if not filename or not allowed_file(filename):
        return jsonify({"error": "Only .txt files are supported."}), 400

    destination = CONVERSATION_DIR / filename

    if destination.exists():
        return jsonify({
            "error": "A conversation file with that name already exists."
        }), 409

    content = uploaded_file.read()

    if not content:
        return jsonify({"error": "The file is empty."}), 400

    try:
        content.decode("utf-8")
    except UnicodeDecodeError:
        return jsonify({
            "error": "Please upload a UTF-8 text file."
        }), 400

    destination.write_bytes(content)

    return jsonify({
        "success": True,
        "message": "Conversation lesson uploaded!",
        "filename": filename
    })



# TRAIN ONE SELECTED CONVERSATION
@app.route("/api/conversations/train-one", methods=["POST"])
def train_one_conversation():
    if not brain_lock.acquire(blocking=False):
        return jsonify({
            "success": False,
            "error": "NOVA is already busy. Please wait."
        }), 409

    try:
        data = request.get_json(silent=True) or {}
        filename = data.get("filename", "")

        if not isinstance(filename, str) or not filename:
            return jsonify({
                "success": False,
                "error": "Please select a conversation file."
            }), 400

        result, report = train_with_report(
            filename, train_conversations,
            brain,
            CONVERSATION_DIR / "dialogues.txt",
            LEARNING_DIR,
            BRAIN_FILE,
            selected_file=filename
        )
        record_learning_session(filename, result)

        return jsonify({
            "success": True,
            "message": "Conversation training complete!",
            "training_report": report,
            "results": result
        })

    except Exception as error:
        print("NOVA individual conversation training error:", error)

        return jsonify({
            "success": False,
            "error": str(error)
        }), 500

    finally:
        brain_lock.release()

# TRAIN NOVA ON CONVERSATIONS
@app.route("/api/conversations/train", methods=["POST"])
def train_conversation_model():
    if not brain_lock.acquire(blocking=False):
        return jsonify({
            "success": False,
            "error": "NOVA is already busy. Please wait."
        }), 409

    try:
        result, report = train_with_report(
            "All conversations", train_conversations,
            brain,
            CONVERSATION_DIR / "dialogues.txt",
            LEARNING_DIR,
            BRAIN_FILE
        )

        return jsonify({
            "success": True,
            "message": "NOVA has completed conversation training!",
            "training_report": report,
            "results": result
        })

    except Exception as error:
        print("NOVA conversation training error:", error)

        return jsonify({
            "success": False,
            "error": str(error)
        }), 500

    finally:
        brain_lock.release()


# TEST NOVA ON UNSEEN TEXT
@app.route("/api/lessons/test", methods=["POST"])
def test_lessons():
    if not brain_lock.acquire(blocking=False):
        return jsonify({
            "success": False,
            "error": "NOVA is busy. Please wait."
        }), 409

    try:
        result = test_library(
            brain,
            TEST_FILE
        )

        return jsonify({
            "success": True,
            "message": "NOVA's test is complete!",
            "results": result
        })

    except Exception as error:
        print("NOVA testing error:", error)

        return jsonify({
            "success": False,
            "error": str(error)
        }), 500

    finally:
        brain_lock.release()


# CHAT WITH NOVA
@app.route("/api/chat", methods=["POST"])
def chat():
    data = request.get_json(silent=True) or {}
    message = data.get("message", "").strip()

    if not message:
        return jsonify({"error": "Please enter a message."}), 400

    return jsonify({"reply": generate_nova_reply(message), "trained": True})


def generate_nova_reply(message):
    # Inference only: this function does not train or save the model.
    message = dialogue_prompt(message) or message[:100].lower()

    numbers = [
        ord(char) if ord(char) < 128 else 63
        for char in message
    ]

    input_ids = torch.tensor([numbers], dtype=torch.long)
    generated = []

    with brain_lock:
        with torch.no_grad():
            for _ in range(20):
                output = brain(input_ids)
                next_id = output[0, -1].argmax().item()

                if not 32 <= next_id <= 126:
                    break

                generated.append(next_id)

                if next_id == ord("!"):
                    break

                next_tensor = torch.tensor([[next_id]], dtype=torch.long)
                input_ids = torch.cat([input_ids, next_tensor], dim=1)

    reply = "".join(chr(char) for char in generated).strip()
    return reply if any(char.isalpha() for char in reply) else ""


app.register_blueprint(create_tutor_blueprint(
    CONVERSATION_DIR, BASE_DIR.with_name("NOVA-Village") / "data" / "village.db", generate_nova_reply
))


if __name__ == "__main__":
    print("Starting NOVA Control Centre...")
    print("Loading trained neural network...")
    print("NOVA's learned brain is online!")
    print("NOVA Learning Library is ready!")
    print("NOVA Testing System is ready!")

    app.run(host="127.0.0.1", port=5000, debug=False)
