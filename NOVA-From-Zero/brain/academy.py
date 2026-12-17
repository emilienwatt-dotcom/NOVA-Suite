
import torch
import torch.nn as nn
from pathlib import Path
import copy

torch.set_num_threads(2)

SEQUENCE_LENGTH = 64
EPOCHS = 10
MAX_TRAINING_CHARACTERS = 20000


def clean_text(text):
    text = text.lower()

    return "".join(
        char if 0 <= ord(char) < 128 else "?"
        for char in text
    )


def train_library(brain, learning_dir, model_file):
    learning_dir = Path(learning_dir)
    model_file = Path(model_file)

    lesson_files = sorted(
        file for file in learning_dir.glob("*.txt")
        if not file.stem.lower().endswith("_test")
    )

    if not lesson_files:
        raise ValueError("No teaching documents were found.")

    documents = []

    for file in lesson_files:
        text = clean_text(file.read_text(encoding="utf-8"))

        if text.strip():
            documents.append((file.name, text))

    if not documents:
        raise ValueError("The teaching documents are empty.")

    total_characters = sum(
        len(text) for _, text in documents
    )

    if total_characters > MAX_TRAINING_CHARACTERS:
        raise ValueError(
            "The combined lessons exceed the 20,000-character limit."
        )

    original_weights = copy.deepcopy(brain.state_dict())

    optimizer = torch.optim.Adam(
        brain.parameters(),
        lr=0.001
    )

    loss_function = nn.CrossEntropyLoss()

    brain.train()

    final_loss = 0.0
    total_batches = 0

    try:
        print("\nNOVA ACADEMY: TRAINING STARTED")

        for name, _ in documents:
            print("Teaching document:", name)

        print("Total characters:", total_characters)

        for epoch in range(EPOCHS):
            epoch_loss = 0.0
            batches = 0

            for _, text in documents:
                tokens = torch.tensor(
                    [ord(char) for char in text],
                    dtype=torch.long
                )

                for start in range(
                    0,
                    len(tokens) - 1,
                    SEQUENCE_LENGTH
                ):
                    end = min(
                        start + SEQUENCE_LENGTH,
                        len(tokens) - 1
                    )

                    if end - start < 2:
                        continue

                    inputs = tokens[start:end]
                    targets = tokens[start + 1:end + 1]

                    x = inputs.unsqueeze(0)
                    y = targets.unsqueeze(0)

                    optimizer.zero_grad()

                    predictions = brain(x)

                    loss = loss_function(
                        predictions.reshape(-1, 128),
                        y.reshape(-1)
                    )

                    loss.backward()

                    torch.nn.utils.clip_grad_norm_(
                        brain.parameters(),
                        max_norm=1.0
                    )

                    optimizer.step()

                    epoch_loss += loss.item()
                    batches += 1

            if batches == 0:
                raise ValueError("Not enough text to train.")

            final_loss = epoch_loss / batches
            total_batches += batches

            print(
                f"Epoch {epoch + 1}/{EPOCHS} "
                f"| Loss: {final_loss:.4f}"
            )

        model_file.parent.mkdir(parents=True, exist_ok=True)

        temporary_file = model_file.with_name(
            model_file.name + ".tmp"
        )

        torch.save(brain.state_dict(), temporary_file)
        temporary_file.replace(model_file)

        print("\nNOVA FINISHED HIS LESSON!")
        print("Updated brain saved:", model_file)

        return {
            "lessons": [name for name, _ in documents],
            "characters": total_characters,
            "epochs": EPOCHS,
            "batches": total_batches,
            "loss": round(final_loss, 4)
        }

    except Exception:
        brain.load_state_dict(original_weights)
        raise

    finally:
        brain.eval()


def test_library(brain, test_file):
    test_file = Path(test_file)

    if not test_file.exists():
        raise FileNotFoundError(
            f"Test document not found: {test_file}"
        )

    return test_text(brain, test_file.read_text(encoding="utf-8"), test_file.name)


def test_text(brain, raw_text, document, *, include_samples=False):
    text = clean_text(raw_text)

    if len(text) < 2:
        raise ValueError(
            "The test document needs at least two characters."
        )

    tokens = torch.tensor(
        [ord(char) for char in text],
        dtype=torch.long
    )

    correct = 0
    total = 0
    samples = []
    indices = sorted({min(len(text) - 2, len(text) * i // 4) for i in (1, 2, 3)}) if include_samples else []

    was_training = brain.training
    brain.eval()

    try:
        print("\nNOVA ACADEMY: TEST STARTED")
        print("Test document:", document)

        with torch.no_grad():

            for start in range(
                0,
                len(tokens) - 1,
                SEQUENCE_LENGTH
            ):
                end = min(
                    start + SEQUENCE_LENGTH,
                    len(tokens) - 1
                )

                if end - start < 1:
                    continue

                inputs = tokens[start:end]
                targets = tokens[start + 1:end + 1]

                x = inputs.unsqueeze(0)

                predictions = brain(x)

                predicted_characters = predictions.argmax(
                    dim=-1
                ).squeeze(0)

                correct += (
                    predicted_characters == targets
                ).sum().item()

                for index in indices:
                    if start <= index < end:
                        samples.append({
                            "context": text[max(start, index - 15):index + 1],
                            "expected": text[index + 1],
                            "prediction": chr(predicted_characters[index - start].item()),
                        })

                total += len(targets)

        incorrect = total - correct

        accuracy = (
            (correct / total) * 100
            if total > 0 else 0
        )

        print("\nNOVA TEST FINISHED")
        print("Correct:", correct)
        print("Incorrect:", incorrect)
        print(f"Accuracy: {accuracy:.2f}%")

        return {
            "document": document,
            **({"samples": samples} if include_samples else {}),
            "correct": correct,
            "incorrect": incorrect,
            "total": total,
            "accuracy": round(accuracy, 2)
        }

    finally:
        brain.train(was_training)
