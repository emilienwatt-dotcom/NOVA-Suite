import torch
import torch.nn as nn
from pathlib import Path
from neural_network import NOVABrain

torch.set_num_threads(2)

MODEL_PATH = Path(__file__).resolve().parent / "nova_brain.pth"

brain = NOVABrain()

if not MODEL_PATH.exists():
    raise FileNotFoundError("NOVA's trained brain was not found!")

brain.load_state_dict(
    torch.load(MODEL_PATH, map_location="cpu", weights_only=True)
)

brain.train()

examples = [
    ("hello", "Hello!"),
    ("hi", "Hello!"),
    ("hey", "Hello!"),
    ("how are you", "I am doing well!"),
    ("how are you doing", "I am learning!"),
    ("are you okay", "I am okay!")
]

optimizer = torch.optim.Adam(brain.parameters(), lr=0.003)
loss_function = nn.CrossEntropyLoss(ignore_index=-100)

print("Continuing NOVA's previous training!")
print("Training examples:", len(examples))

for epoch in range(500):
    total_loss = 0

    for prompt, answer in examples:
        input_text = prompt + answer[:-1]

        x = torch.tensor(
            [[ord(c) for c in input_text]],
            dtype=torch.long
        )

        targets = [-100] * (len(prompt) - 1)
        targets += [ord(c) for c in answer]

        y = torch.tensor([targets], dtype=torch.long)

        optimizer.zero_grad()
        predictions = brain(x)

        loss = loss_function(
            predictions.reshape(-1, 128),
            y.reshape(-1)
        )

        loss.backward()
        optimizer.step()

        total_loss += loss.item()

    if (epoch + 1) % 100 == 0:
        print(
            f"Epoch {epoch + 1}/500 | "
            f"Loss: {total_loss / len(examples):.4f}"
        )

brain.eval()
torch.save(brain.state_dict(), MODEL_PATH)

print("\nNOVA HAS FINISHED ITS SECOND LESSON!")
print("Previous knowledge retained in training examples.")
print("Updated brain saved:", MODEL_PATH)
