
import torch
from pathlib import Path
from neural_network import NOVABrain

torch.set_num_threads(2)

BASE_DIR = Path(__file__).resolve().parent.parent
MODEL_FILE = BASE_DIR / "brain" / "nova_brain.pth"
TEST_FILE = BASE_DIR / "data" / "alphabet_test.txt"

brain = NOVABrain()
brain.load_state_dict(
    torch.load(MODEL_FILE, map_location="cpu", weights_only=True)
)
brain.eval()

text = TEST_FILE.read_text(encoding="utf-8").lower()
text = "".join(
    char if ord(char) < 128 else "?"
    for char in text
)

tokens = torch.tensor([ord(c) for c in text], dtype=torch.long)

correct = 0
total = 0

# Predict the next character using all preceding test context.
with torch.no_grad():
    for i in range(len(tokens) - 1):
        start = max(0, i - 63)
        context = tokens[start:i + 1]

        x = context.unsqueeze(0)
        predictions = brain(x)

        predicted = predictions[0, -1].argmax().item()
        expected = tokens[i + 1].item()

        if predicted == expected:
            correct += 1

        total += 1

accuracy = 100 * correct / total if total else 0

print("\n========== NOVA LANGUAGE TEST ==========")
print("Characters tested:", total)
print("Correct predictions:", correct)
print("Incorrect predictions:", total - correct)
print(f"Next-character accuracy: {accuracy:.2f}%")
print("========================================")
