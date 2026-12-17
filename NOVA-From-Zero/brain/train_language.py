
import torch
import torch.nn as nn
from pathlib import Path
from neural_network import NOVABrain

torch.set_num_threads(2)

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_FILE = BASE_DIR / "data" / "vocabulary.txt"
MODEL_FILE = BASE_DIR / "brain" / "nova_brain.pth"

# Read NOVA's teaching material
if not DATA_FILE.exists():
    raise FileNotFoundError("NOVA's alphabet lesson was not found!")

alphabet_file = BASE_DIR / "data" / "alphabet.txt"
vocabulary_file = BASE_DIR / "data" / "vocabulary.txt"

text = (
    alphabet_file.read_text(encoding="utf-8")
    + "\n"
    + vocabulary_file.read_text(encoding="utf-8")
).lower()

# Keep characters supported by NOVA's current brain
text = "".join(
    char if ord(char) < 128 else "?"
    for char in text
)

# Load NOVA's existing learned weights
brain = NOVABrain()
brain.load_state_dict(
    torch.load(MODEL_FILE, map_location="cpu", weights_only=True)
)

brain.train()

# Convert characters into numbers
tokens = torch.tensor(
    [ord(char) for char in text],
    dtype=torch.long
)

optimizer = torch.optim.Adam(brain.parameters(), lr=0.001)
loss_function = nn.CrossEntropyLoss()

sequence_length = 64
epochs = 100

print("NOVA is beginning his first language lesson!")
print("Characters in lesson:", len(tokens))
print("Training from his existing brain...")

for epoch in range(epochs):
    total_loss = 0
    batches = 0

    for start in range(0, len(tokens) - sequence_length - 1, sequence_length):
        inputs = tokens[start:start + sequence_length]
        targets = tokens[start + 1:start + sequence_length + 1]

        x = inputs.unsqueeze(0)
        y = targets.unsqueeze(0)

        optimizer.zero_grad()

        predictions = brain(x)

        loss = loss_function(
            predictions.reshape(-1, 128),
            y.reshape(-1)
        )

        loss.backward()
        optimizer.step()

        total_loss += loss.item()
        batches += 1

    if (epoch + 1) % 10 == 0:
        average_loss = total_loss / max(batches, 1)
        print(
            f"Epoch {epoch + 1}/{epochs} | "
            f"Loss: {average_loss:.4f}"
        )

brain.eval()

torch.save(brain.state_dict(), MODEL_FILE)

print("\nNOVA FINISHED HIS FIRST LANGUAGE LESSON!")
print("Updated brain saved:", MODEL_FILE)
