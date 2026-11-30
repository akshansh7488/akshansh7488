"""Train a YOLOv8 detector or a U-Net for binary road-mask segmentation."""
import argparse
from pathlib import Path


def detection(args):
    from ultralytics import YOLO

    YOLO("yolov8n.pt").train(
        data=str(args.data.resolve()), imgsz=512, epochs=args.epochs,
        batch=args.batch_size, device=args.device, project=str(args.output),
    )


def segmentation(args):
    import torch
    from PIL import Image
    from torch import nn
    from torch.utils.data import DataLoader, Dataset
    from torchvision.transforms.functional import pil_to_tensor

    class PairedImages(Dataset):
        def __init__(self, folder):
            self.examples = []
            for image in sorted((folder / "images").iterdir()):
                if image.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
                    continue
                mask = folder / "masks" / (image.stem + ".png")
                if not mask.is_file():
                    raise ValueError(f"Missing mask for {image.name}")
                self.examples.append((image, mask))
            if not self.examples:
                raise ValueError(f"No image and mask pairs in {folder}")

        def __len__(self):
            return len(self.examples)

        def __getitem__(self, index):
            image, mask = self.examples[index]
            with Image.open(image) as source:
                pixels = pil_to_tensor(source.convert("RGB").resize((256, 256), Image.Resampling.BILINEAR))
            with Image.open(mask) as source:
                target = pil_to_tensor(source.convert("L").resize((256, 256), Image.Resampling.NEAREST))
            return pixels.float() / 255, (target > 0).float()

    def block(source, target):
        return nn.Sequential(
            nn.Conv2d(source, target, 3, padding=1), nn.ReLU(inplace=True),
            nn.Conv2d(target, target, 3, padding=1), nn.ReLU(inplace=True),
        )

    class UNet(nn.Module):
        def __init__(self):
            super().__init__()
            self.encode1, self.encode2 = block(3, 24), block(24, 48)
            self.middle = block(48, 96)
            self.pool = nn.MaxPool2d(2)
            self.up2, self.up1 = nn.ConvTranspose2d(96, 48, 2, 2), nn.ConvTranspose2d(48, 24, 2, 2)
            self.decode2, self.decode1 = block(96, 48), block(48, 24)
            self.out = nn.Conv2d(24, 1, 1)

        def forward(self, x):
            first = self.encode1(x)
            second = self.encode2(self.pool(first))
            middle = self.middle(self.pool(second))
            upper = self.decode2(torch.cat((self.up2(middle), second), dim=1))
            return self.out(self.decode1(torch.cat((self.up1(upper), first), dim=1)))

    device = torch.device(args.device)
    fit = DataLoader(PairedImages(args.data / "train"), batch_size=args.batch_size, shuffle=True)
    validate = DataLoader(PairedImages(args.data / "val"), batch_size=args.batch_size)
    model = UNet().to(device)
    optimizer = torch.optim.Adam(model.parameters(), lr=1e-3)
    criterion = nn.BCEWithLogitsLoss()
    args.output.mkdir(parents=True, exist_ok=True)
    best = float("inf")
    for epoch in range(args.epochs):
        model.train()
        for inputs, masks in fit:
            optimizer.zero_grad(set_to_none=True)
            criterion(model(inputs.to(device)), masks.to(device)).backward()
            optimizer.step()
        model.eval()
        loss_sum = 0.0
        intersection = union = 0
        with torch.inference_mode():
            for inputs, masks in validate:
                masks = masks.to(device)
                logits = model(inputs.to(device))
                loss_sum += criterion(logits, masks).item() * inputs.size(0)
                predicted, actual = logits >= 0, masks.bool()
                intersection += (predicted & actual).sum().item()
                union += (predicted | actual).sum().item()
        loss = loss_sum / len(validate.dataset)
        iou = f"{intersection / union:.4f}" if union else "undefined"
        print(f"Epoch {epoch + 1}: validation loss {loss:.4f}, foreground IoU {iou}")
        if loss < best:
            best = loss
            torch.save(model.state_dict(), args.output / "unet.pt")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("detect", "segment"))
    parser.add_argument("data", type=Path, help="YOLO dataset YAML or U-Net dataset directory")
    parser.add_argument("--output", type=Path, default=Path("outputs/vision"))
    parser.add_argument("--device", default="cpu", help="PyTorch device, such as cpu or cuda:0")
    parser.add_argument("--epochs", type=int, default=50)
    parser.add_argument("--batch-size", type=int, default=4)
    args = parser.parse_args()
    if min(args.epochs, args.batch_size) < 1:
        parser.error("Epochs and batch size must be positive")
    (detection if args.mode == "detect" else segmentation)(args)


if __name__ == "__main__":
    main()
