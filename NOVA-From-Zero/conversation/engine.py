
from pathlib import Path
import copy
import re
from random import Random
import torch
import torch.nn as nn


def clean_text(text):
    """Prepare text for NOVA's ASCII character vocabulary."""
    text = text.lower()

    return "".join(
        char if ord(char) < 128 else "?"
        for char in text
    )

def dialogue_prompt(text):
    """Use the same short input at training and reply time."""
    prompt = clean_text(text).strip()[:100]
    return (prompt.rstrip(" .!?") or prompt) if len(prompt) <= 36 else prompt


PAIR = re.compile(
    r"^[ \t]*user:[ \t]*([^\n]+)\n[ \t]*nova:[ \t]*([^\n]+)",
    re.IGNORECASE | re.MULTILINE,
)

def dialogue_examples(text):
    for match in PAIR.finditer(text):
        prompt = dialogue_prompt(match[1])
        # Preserve proper reply capitalization when teaching an answer.
        answer = match[2].strip()[:120]
        if prompt and answer and answer.isascii():
            yield prompt, answer


def train_conversations(
    brain,
    dialogue_file,
    learning_dir,
    model_file,
    selected_file=None
):
    dialogue_file = Path(dialogue_file)
    conversation_dir = dialogue_file.parent.resolve()
    learning_dir = Path(learning_dir)
    model_file = Path(model_file)

    original_weights = copy.deepcopy(brain.state_dict())
    was_training = brain.training

    try:
        torch.set_num_threads(2)

        documents = []

        # Collect general language lessons.
        for file in sorted(learning_dir.glob("*.txt")):
            if file.stem.endswith("_test"):
                continue

            text = clean_text(
                file.read_text(encoding="utf-8")
            )

            if len(text) > 1:
                documents.append((file.name, text))

        # Select one conversation or all conversations.
        if selected_file:
            filename = Path(selected_file)

            if (
                filename.name != selected_file
                or filename.suffix.lower() != ".txt"
            ):
                raise ValueError("Invalid conversation filename.")

            selected_path = (
                conversation_dir / filename.name
            ).resolve()

            if selected_path.parent != conversation_dir:
                raise ValueError("Invalid conversation filename.")

            if not selected_path.is_file():
                raise FileNotFoundError(
                    "Conversation file not found."
                )

            conversation_files = [selected_path]

        else:
            conversation_files = sorted(
                conversation_dir.glob("*.txt")
            )

        if not conversation_files:
            raise FileNotFoundError(
                "No conversation lessons found."
            )

        conversation_count = 0
        pairs = []

        for file in conversation_files:
            raw = file.read_text(encoding="utf-8")
            text = clean_text(raw)

            if len(text) > 1:
                documents.append((file.name, text))
                pairs.extend(dialogue_examples(raw))
                conversation_count += 1

        if conversation_count == 0:
            raise ValueError(
                "Your conversation files are empty."
            )

        # Check total training size.
        total_characters = sum(
            len(text) for _, text in documents
        )

        if total_characters > 20000:
            raise ValueError(
                "Training material exceeds the 20,000 character limit."
            )

        # Convert characters into numerical IDs.
        training_documents = []

        for name, text in documents:
            ids = [
                ord(char) if ord(char) < 128 else 63
                for char in text
            ]

            if len(ids) > 1:
                training_documents.append((name, ids))

        # Prepare training.
        optimizer = torch.optim.Adam(
            brain.parameters(),
            lr=0.001
        )

        loss_function = nn.CrossEntropyLoss()

        brain.train()

        epochs = 30 if pairs else 10
        lesson_order = Random(19)
        sequence_length = 64
        batches = 0
        final_loss = 0.0

        # Train NOVA.
        for epoch in range(epochs):
            total_loss = 0.0
            epoch_batches = 0

            for name, ids in (training_documents if epoch < 10 else []):

                for start in range(
                    0, len(ids) - 1, sequence_length
                ):
                    x_ids = ids[
                        start:min(start + sequence_length, len(ids) - 1)
                    ]

                    y_ids = ids[
                        start + 1:min(
                            start + sequence_length + 1,
                            len(ids)
                        )
                    ]

                    if not x_ids:
                        continue

                    x = torch.tensor(
                        [x_ids],
                        dtype=torch.long
                    )

                    y = torch.tensor(
                        [y_ids],
                        dtype=torch.long
                    )

                    optimizer.zero_grad()

                    output = brain(x)

                    loss = loss_function(
                        output.reshape(-1, 128),
                        y.reshape(-1)
                    )

                    loss.backward()

                    torch.nn.utils.clip_grad_norm_(
                        brain.parameters(), 1.0
                    )

                    optimizer.step()

                    total_loss += loss.item()
                    epoch_batches += 1
                    batches += 1

# Practise the reply, not predicting the user's message or a role label.
            # No response is copied into inference; only the weights learn from it.
            lesson_order.shuffle(pairs)
            for prompt, answer in pairs:
                inputs = prompt + answer
                targets = [-100] * (len(prompt) - 1) + [ord(c) for c in answer + "\n"]
                x = torch.tensor([[ord(c) for c in inputs]], dtype=torch.long)
                y = torch.tensor([targets], dtype=torch.long)
                optimizer.zero_grad()
                output = brain(x)
                loss = loss_function(output.reshape(-1, 128), y.reshape(-1))
                loss.backward()
                torch.nn.utils.clip_grad_norm_(brain.parameters(), 1.0)
                optimizer.step()
                total_loss += loss.item()
                epoch_batches += 1
                batches += 1

            if epoch_batches == 0:
                raise ValueError(
                    "No training batches were created."
                )

            final_loss = total_loss / epoch_batches

            print(
                f"Conversation training "
                f"{epoch + 1}/{epochs} | Loss: {final_loss:.4f}"
            )

        # Save trained brain safely.
        model_file.parent.mkdir(
            parents=True,
            exist_ok=True
        )

        temporary_file = model_file.with_suffix(".tmp")

        torch.save(
            brain.state_dict(),
            temporary_file
        )

        temporary_file.replace(model_file)

        return {
            "documents": len(training_documents),
            "conversation_files": conversation_count,
            "characters": total_characters,
            "epochs": epochs,
            "batches": batches,
            "loss": round(final_loss, 4)
        }

    except Exception:
        brain.load_state_dict(original_weights)
        raise

    finally:
        brain.train(was_training)
