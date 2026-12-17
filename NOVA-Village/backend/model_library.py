
import json
from urllib.request import urlopen
from urllib.error import URLError


OLLAMA_URL = "http://127.0.0.1:11434/api/tags"


def get_ollama_models():
    try:
        with urlopen(OLLAMA_URL, timeout=5) as response:
            data = json.loads(response.read().decode("utf-8"))

        models = []

        for model in data.get("models", []):
            models.append({
                "name": model.get("name"),
                "size": model.get("size"),
                "modified_at": model.get("modified_at"),
                "family": model.get("details", {}).get("family"),
                "parameter_size": model.get("details", {}).get("parameter_size"),
                "format": model.get("details", {}).get("format")
            })

        return {
            "status": "success",
            "provider": "Ollama",
            "total": len(models),
            "models": models
        }

    except (URLError, TimeoutError, OSError) as error:
        return {
            "status": "error",
            "message": f"Could not connect to Ollama: {error}",
            "models": []
        }
