import torch
import torch.nn as nn


class NOVABrain(nn.Module):
    def __init__(self):
        super().__init__()

        self.embedding = nn.Embedding(128, 32)
        self.gru = nn.GRU(
            input_size=32,
            hidden_size=64,
            batch_first=True
        )
        self.output = nn.Linear(64, 128)

    def forward(self, x):
        x = self.embedding(x)
        x, _ = self.gru(x)
        return self.output(x)


if __name__ == "__main__":
    brain = NOVABrain()

    test_input = torch.randint(0, 128, (1, 10))
    prediction = brain(test_input)

    parameters = sum(p.numel() for p in brain.parameters())

    print("NOVA's upgraded brain is ready!")
    print("Output shape:", prediction.shape)
    print("Parameters:", parameters)
    print("Pretrained weights: None")
