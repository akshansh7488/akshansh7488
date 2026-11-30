"""Train TinyLlama with QLoRA and export held-out baseline/adapter responses."""
import argparse
import csv
from pathlib import Path

MODEL = "TinyLlama/TinyLlama-1.1B-Chat-v1.0"


def load_rows(path):
    with path.open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        if not {"prompt", "answer"}.issubset(reader.fieldnames or []):
            raise ValueError(f"{path} must contain prompt and answer columns")
        rows = [(row["prompt"], row["answer"]) for row in reader]
    if not rows or any(not prompt or not answer or not prompt.strip() or not answer.strip() for prompt, answer in rows):
        raise ValueError(f"{path} must contain a prompt and answer on each row")
    return [(prompt.strip(), answer.strip()) for prompt, answer in rows]


def run(args):
    import torch
    from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
    from transformers import (
        AutoModelForCausalLM,
        AutoTokenizer,
        BitsAndBytesConfig,
        Trainer,
        TrainingArguments,
        set_seed,
    )

    if not torch.cuda.is_available():
        raise RuntimeError("This training recipe requires an NVIDIA CUDA GPU")
    training = load_rows(args.train)
    held_out = load_rows(args.evaluate)
    train_prompts = {" ".join(prompt.casefold().split()) for prompt, _ in training}
    eval_prompts = {" ".join(prompt.casefold().split()) for prompt, _ in held_out}
    if train_prompts & eval_prompts:
        raise ValueError("Training and evaluation contain matching prompts")
    set_seed(42)

    tokenizer = AutoTokenizer.from_pretrained(MODEL)
    tokenizer.pad_token = tokenizer.eos_token
    bfloat = torch.cuda.is_bf16_supported()
    dtype = torch.bfloat16 if bfloat else torch.float16
    quantization = BitsAndBytesConfig(
        load_in_4bit=True, bnb_4bit_quant_type="nf4",
        bnb_4bit_use_double_quant=True, bnb_4bit_compute_dtype=dtype,
    )
    model = AutoModelForCausalLM.from_pretrained(MODEL, quantization_config=quantization, device_map={"": 0})

    def prompt_tokens(prompt):
        return tokenizer.apply_chat_template(
            [{"role": "user", "content": prompt}], tokenize=True, add_generation_prompt=True
        )

    def model_responses(predictor):
        predictor.eval()
        responses = []
        with torch.inference_mode():
            for prompt, _ in held_out:
                tokens = prompt_tokens(prompt)
                if len(tokens) + args.new_tokens > predictor.config.max_position_embeddings:
                    raise ValueError("An evaluation prompt exceeds the model context window")
                input_ids = torch.tensor([tokens], device=predictor.device)
                predicted = predictor.generate(
                    input_ids=input_ids, attention_mask=torch.ones_like(input_ids),
                    max_new_tokens=args.new_tokens, do_sample=False,
                    pad_token_id=tokenizer.pad_token_id,
                )
                responses.append(tokenizer.decode(predicted[0, len(tokens):], skip_special_tokens=True).strip())
        return responses

    baseline = model_responses(model)
    model = prepare_model_for_kbit_training(model)
    model = get_peft_model(model, LoraConfig(
        r=64, lora_alpha=16, lora_dropout=0.05, target_modules=["q_proj", "k_proj", "v_proj", "o_proj"],
        task_type="CAUSAL_LM", bias="none",
    ))
    model.print_trainable_parameters()
    examples = []
    for prompt, answer in training:
        prefix = prompt_tokens(prompt)
        suffix = tokenizer.encode(answer, add_special_tokens=False) + [tokenizer.eos_token_id]
        tokens = prefix + suffix
        if len(tokens) > args.max_length:
            raise ValueError("A training row exceeds --max-length")
        examples.append({"input_ids": tokens, "labels": [-100] * len(prefix) + suffix})

    def collate(batch):
        width = max(len(row["input_ids"]) for row in batch)
        sizes = [len(row["input_ids"]) for row in batch]
        return {
            "input_ids": torch.tensor([row["input_ids"] + [tokenizer.pad_token_id] * (width - size) for row, size in zip(batch, sizes)]),
            "attention_mask": torch.tensor([[1] * size + [0] * (width - size) for size in sizes]),
            "labels": torch.tensor([row["labels"] + [-100] * (width - size) for row, size in zip(batch, sizes)]),
        }

    model.config.use_cache = False
    Trainer(
        model=model, train_dataset=examples, data_collator=collate,
        args=TrainingArguments(
            output_dir=str(args.output), num_train_epochs=args.epochs,
            per_device_train_batch_size=args.batch_size, learning_rate=2e-4,
            bf16=bfloat, fp16=not bfloat, report_to="none", save_strategy="no", seed=42,
        ),
    ).train()
    model.config.use_cache = True
    model.save_pretrained(args.output / "adapter")
    tokenizer.save_pretrained(args.output / "adapter")
    tuned = model_responses(model)
    with (args.output / "predictions.csv").open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["reference", "baseline", "tuned"])
        writer.writerows((reference, before, after) for (_, reference), before, after in zip(held_out, baseline, tuned))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--train", type=Path, required=True)
    parser.add_argument("--evaluate", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=Path("outputs/qlora"))
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument("--batch-size", type=int, default=4)
    parser.add_argument("--max-length", type=int, default=512)
    parser.add_argument("--new-tokens", type=int, default=96)
    args = parser.parse_args()
    if min(args.epochs, args.batch_size, args.max_length, args.new_tokens) < 1:
        parser.error("Epochs, batch size, max length and new tokens must be positive")
    run(args)


if __name__ == "__main__":
    main()
