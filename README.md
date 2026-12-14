# AI Content Authenticity Detector (Metadata Analysis)

Identify whether an image is **Real** or **AI-Generated** by analyzing EXIF metadata anomalies with a trained **Random Forest** classifier.

## Live Demo (GitHub Pages)

Once GitHub Pages is enabled for this repository (**Settings → Pages → Deploy from branch `main` / `/docs`**), the interactive demo is available at:

`https://ram-nishal.github.io/ai-content-authenticity-detector-using-metadata/`

The GitHub Pages demo runs **100% client-side** in the browser:
- Extracts EXIF/PNG metadata directly from dropped or selected images (no files leave your device).
- Runs inference using the exported 100-tree Random Forest (`docs/model.json`).
- Includes one-click sample metadata profiles for instant testing.

## Architecture

1. **Metadata Extraction** (`metadata_extraction/extract_metadata.py`): Extracts 8 EXIF fields (`Make`, `Model`, `Software`, `DateTime`, `ExifImageWidth`, `ExifImageHeight`, `Orientation`, `ColorSpace`).
2. **Feature Engineering** (`metadata_extraction/feature_engineering.py`): Converts extracted metadata into 8 numeric features (`has_make`, `has_model`, `has_software`, `has_datetime`, `has_orientation`, `has_colorspace`, `width`, `height`).
3. **Classification** (`model/train_model.py`): Trains a 100-tree `RandomForestClassifier` (`scikit-learn`) and saves `results/model.pkl`.
4. **Browser Export** (`model/export_model_json.py`): Serializes `results/model.pkl` into `docs/model.json` (91.5 KB) for zero-backend GitHub Pages hosting.
5. **Web App** (`web_app/app.py`): Flask app with HTML UI (`/`) and JSON API (`POST /api/analyze`, `GET /health`).

## Tech Stack

- **ML & Data:** Python, Scikit-learn, Pandas, Joblib, Pillow
- **Backend Web App:** Flask, Gunicorn
- **GitHub Pages Demo:** Vanilla HTML/CSS/JS (pure-JS EXIF/PNG parser + Random Forest evaluator)

## Project Structure

```text
├── docs/                       # Static GitHub Pages demo
│   ├── index.html
│   ├── style.css
│   ├── app.js
│   └── model.json              # Exported 100-tree Random Forest
├── metadata_extraction/
│   ├── extract_metadata.py
│   ├── feature_engineering.py
│   └── build_dataset.py
├── model/
│   ├── train_model.py
│   └── export_model_json.py
├── results/
│   └── model.pkl               # Pre-trained Random Forest model
├── web_app/
│   ├── app.py                  # Flask server & /api/analyze endpoint
│   └── templates/index.html
└── requirements.txt
```

## Run Locally (Flask App)

```bash
pip install -r requirements.txt
python web_app/app.py
```

Open `http://127.0.0.1:5000` in your browser.

### JSON API

```bash
curl -X POST -F "image=@path/to/image.jpg" http://127.0.0.1:5000/api/analyze
```

## Model Notes & Limitations

- Trained on 972 images (537 AI-generated, 435 real) with a 70/30 train-test split (`56.16%` test accuracy; `0.94` recall on AI-generated images).
- Because social media platforms and messaging apps strip EXIF metadata on upload, metadata-only classification is most effective on original, unstripped camera or generator exports.
