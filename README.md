# Akshanksh Vaksh | Project demos

Four portfolio reconstructions based on the résumé and available project descriptions. The browser demos run without API keys. The Python scripts are companion workflows for running local data preparation or training your own models.

| Demo | What it runs |
| --- | --- |
| Retail sales and profitability | Generates 10,000 deterministic synthetic orders. Filters by year, region and product, calculates profitability, and exports the filtered data. |
| LLM fine-tuning evaluation | Uses normalized token exact match and ROUGE-L F1 to compare baseline and adapter predictions, either from a CSV or with illustrative examples. |
| Pothole detection and segmentation | Runs connected-component segmentation on thresholded pixels from an uploaded or sample road image. YOLOv8 and U-Net model training are separate workflows. |
| Digital You | Speaks English or Hindi text with a compatible local voice and animates a fictional character. It plays silently when no voice is available. |

The original BI workbooks, model weights, training datasets and benchmark logs were unavailable for this reconstruction. The demo figures are derived from the included sample data or user-supplied inputs. The browser processes uploads and uses local voices for speech.

The team report describes Digital You as a Hinglish talking-avatar pipeline. This demo uses an illustrated character and browser text-to-speech. It omits chatbot generation, voice cloning and video rendering.

## Run

Run from the repository root.

```sh
python3 -m http.server 8000 --directory dist
```

Open <http://127.0.0.1:8000>. This site has no build step.

## Retail analytics

Export orders from the site, then run the standard-library Python loader. It validates required columns, normalizes types and dates, skips exact duplicates, and rejects conflicting records. SQLite exposes `category_kpis` and `discount_kpis`. Margin is weighted by net sales. Compare discount tiers as an association, since the sample is synthetic.

```sh
python3 retail/build.py retail-orders.csv retail.db
```

## TinyLlama QLoRA

Use Python 3.11 or 3.12 and a compatible NVIDIA CUDA environment. Create separate training and held-out CSVs with `prompt,answer` columns. The script uses a 4-bit NF4 base, trains the LoRA adapter on answer tokens, and saves predictions from both models on the same evaluation inputs. Upload `outputs/qlora/predictions.csv` to the web evaluator.

```sh
python -m pip install -r finetuning/requirements.txt
python finetuning/qlora.py --train training.csv --evaluate held-out.csv
```

## Trained pothole models

YOLO expects an Ultralytics dataset YAML and labeled detection images. For U-Net, create `train/images`, `train/masks`, `val/images` and `val/masks` under the dataset directory. Binary masks use the corresponding image stem and a PNG extension. The segmentation script logs foreground IoU and saves the weights with the lowest validation loss.

```sh
python -m pip install -r vision/requirements.txt
python vision/potholes.py detect dataset.yaml --device cuda:0
python vision/potholes.py segment dataset --device cuda:0
```

The live road preview uses pixel intensity, so any sufficiently dark region can be highlighted.
